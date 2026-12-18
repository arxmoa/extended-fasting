import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedSessions } from './fastingLogic';
import {
  buildFastSessionBridgeRecord,
  buildReviewInboxBridgeRecord,
  formatKstIsoMinute,
  hasForbiddenYamlId,
  MAX_URL_PARAM_CHARS,
  planPidasDelivery,
  sanitizeMarkdownNoYamlId,
  toKstDate,
  validateBridgeRecord,
} from './pidasBridge';

test('toKstDate respects Asia/Seoul across UTC midnight boundary (00:00~08:59 KST)', () => {
  // 2026-12-17 15:30:00Z is 2026-12-18 00:30:00 KST!
  const epochMs = Date.parse('2026-12-17T15:30:00Z');
  assert.equal(toKstDate(epochMs), '2026-12-18');
  assert.equal(formatKstIsoMinute(epochMs), '2026-12-18T00:30+09:00');
});

test('buildFastSessionBridgeRecord keeps identical idempotency_key across 1st fast_ended and 2nd completed Upsert', () => {
  const [session] = createSeedSessions(); // 36h fast_ended session
  const firstRecord = buildFastSessionBridgeRecord(session);
  assert.equal(firstRecord.version, 'pidas-bridge/v1');
  assert.equal(firstRecord.target, 'module_record');
  assert.equal(firstRecord.module_id, 'extended-fasting');
  assert.equal(firstRecord.payload.type, 'fast_session');
  assert.equal(firstRecord.payload.status, 'fast_ended');
  assert.equal(firstRecord.payload.refeed_completed, false);
  assert.equal(firstRecord.idempotency_key, 'fast_session:2026-12-15T20:00+09:00');

  const completedSession = {
    ...session,
    status: 'completed' as const,
    refeed_completed: true,
    refeed_meals: [
      ...session.refeed_meals,
      {
        id: 'rf-2',
        at: Date.parse('2026-12-17T12:00:00+09:00'),
        stage: 2 as const,
        name: '반숙 계란 2개',
        tolerance: 'good' as const,
      },
    ],
  };

  const secondRecord = buildFastSessionBridgeRecord(completedSession);
  assert.equal(secondRecord.idempotency_key, firstRecord.idempotency_key);
  assert.equal(secondRecord.payload.status, 'completed');
  assert.equal(secondRecord.payload.refeed_completed, true);
  assert.deepEqual(secondRecord.payload.refeed_meals, ['사골국 250ml', '반숙 계란 2개']);
  assert.equal(validateBridgeRecord(secondRecord).valid, true);
});

test('buildReviewInboxBridgeRecord builds clean module_export and strips forbidden YAML id:', () => {
  const [, completedSession] = createSeedSessions();
  const inbox = buildReviewInboxBridgeRecord(completedSession, {
    kind: 'module_export',
    customNote: '48시간 구간 집중력이 가장 높았음',
  });
  assert.equal(inbox.version, 'pidas-bridge/v1');
  assert.equal(inbox.target, 'inbox_item');
  assert.equal(inbox.payload.kind, 'module_export');
  assert.equal(hasForbiddenYamlId(inbox.payload.body_md), false);
  assert.equal(validateBridgeRecord(inbox).valid, true);

  const dirtyMd = '---\nid: 12345\ntitle: test\n---\n본문 내용';
  assert.equal(hasForbiddenYamlId(dirtyMd), true);
  const cleaned = sanitizeMarkdownNoYamlId(dirtyMd);
  assert.equal(hasForbiddenYamlId(cleaned), false);
  assert.match(cleaned, /title: test/);
});

test('planPidasDelivery switches from url to clipboard_or_file when encoded param exceeds 4000 chars', () => {
  const [, completedSession] = createSeedSessions();
  const smallRecord = buildFastSessionBridgeRecord(completedSession);
  const smallPlan = planPidasDelivery(smallRecord);
  assert.equal(smallPlan.mode, 'url');
  assert.ok(smallPlan.encodedLength <= MAX_URL_PARAM_CHARS);
  assert.ok(smallPlan.importUrl.includes('?import='));

  const longNote = '단식 회고 기록 '.repeat(350); // ~4KB+ UTF-8 -> >4000 base64url chars, still < 64 KiB
  const largeSession = { ...completedSession, note: longNote };
  const largeRecord = buildFastSessionBridgeRecord(largeSession);
  const largePlan = planPidasDelivery(largeRecord);
  assert.equal(largePlan.mode, 'clipboard_or_file');
  assert.ok(largePlan.encodedLength > MAX_URL_PARAM_CHARS);
  assert.equal(largePlan.importUrl, largePlan.baseImportUrl);
});
