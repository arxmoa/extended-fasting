import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedSessions } from './fastingLogic';
import {
  encodeUtf8ToBase64,
  getMonthlyDataPath,
  mergeRecordsLww,
  PAT_STORAGE_KEY,
  sanitizeBackupForExport,
  syncMonthWithGitHub,
} from './ghSync';

test('PAT storage key follows pidas_spoke_<slug>_gh_pat isolation convention', () => {
  assert.equal(PAT_STORAGE_KEY, 'pidas_spoke_extended-fasting_gh_pat');
  assert.equal(getMonthlyDataPath('2026-12'), 'data/2026-12.json');
});

test('mergeRecordsLww resolves updates by latest updated_at and preserves soft deletes', () => {
  const [s1, s2] = createSeedSessions();
  const localOlder = { ...s1, note: '로컬 구버전', updated_at: 1000 };
  const remoteNewer = { ...s1, note: '원격 최신버전', updated_at: 2000 };
  const localDeleted = { ...s2, deleted_at: 3000, updated_at: 3000 };
  const remoteUndeleted = { ...s2, deleted_at: null, updated_at: 1500 };

  const merged = mergeRecordsLww([localOlder, localDeleted], [remoteNewer, remoteUndeleted]);
  const m1 = merged.find((s) => s.id === s1.id);
  const m2 = merged.find((s) => s.id === s2.id);

  assert.equal(m1?.note, '원격 최신버전');
  assert.equal(m2?.deleted_at, 3000);
});

test('sanitizeBackupForExport strips any accidental token fields', () => {
  const [s1] = createSeedSessions();
  const contaminated = { ...s1, pat: 'github_pat_secret', token: 'secret' } as unknown as typeof s1;
  const backup = sanitizeBackupForExport([contaminated]);
  const json = JSON.stringify(backup);
  assert.equal(json.includes('github_pat_secret'), false);
  assert.equal(json.includes('"token"'), false);
});

test('syncMonthWithGitHub retries up to 2 times on 409 Conflict with fresh GET + LWW merge', async () => {
  const [s1] = createSeedSessions();
  let getCount = 0;
  let putCount = 0;

  const mockFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    if (method === 'GET') {
      getCount += 1;
      const remoteBody = JSON.stringify({
        sessions: [{ ...s1, note: `원격-${getCount}`, updated_at: s1.updated_at - 1000 }],
      });
      return new Response(
        JSON.stringify({ sha: `sha-${getCount}`, content: encodeUtf8ToBase64(remoteBody) }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      );
    }
    putCount += 1;
    if (putCount <= 2) {
      return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
    }
    return new Response(JSON.stringify({ content: { sha: 'sha-final' } }), { status: 200 });
  }) as typeof fetch;

  const result = await syncMonthWithGitHub(
    { owner: 'user', repo: 'fasting-private', branch: 'main' },
    'github_pat_example_fine_grained',
    '2026-12',
    [s1],
    mockFetch,
  );

  assert.equal(result.status, 'ok');
  assert.equal(getCount, 3); // initial + 2 retries
  assert.equal(putCount, 3);
  assert.equal(result.retriesUsed, 2);
});

test('syncMonthWithGitHub returns conflict after 2 failed retries and auth_error on 401/403', async () => {
  const [s1] = createSeedSessions();

  const alwaysConflictFetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'GET') {
      return new Response(JSON.stringify({ sha: 'sha-1', content: encodeUtf8ToBase64('{"sessions":[]}') }), {
        status: 200,
      });
    }
    return new Response(JSON.stringify({ message: 'conflict' }), { status: 409 });
  }) as typeof fetch;

  const conflictRes = await syncMonthWithGitHub(
    { owner: 'user', repo: 'fasting-private', branch: 'main' },
    'github_pat_example_fine_grained',
    '2026-12',
    [s1],
    alwaysConflictFetch,
  );
  assert.equal(conflictRes.status, 'conflict');
  assert.equal(conflictRes.retriesUsed, 2);

  const authFailFetch = (async () => new Response('Unauthorized', { status: 401 })) as typeof fetch;
  const authRes = await syncMonthWithGitHub(
    { owner: 'user', repo: 'fasting-private', branch: 'main' },
    'github_pat_expired',
    '2026-12',
    [s1],
    authFailFetch,
  );
  assert.equal(authRes.status, 'auth_error');
  assert.equal(authRes.httpStatus, 401);

  // Classic PAT must be rejected upfront
  const classicRes = await syncMonthWithGitHub(
    { owner: 'user', repo: 'fasting-private', branch: 'main' },
    'ghp_classic_token_forbidden',
    '2026-12',
    [s1],
    authFailFetch,
  );
  assert.equal(classicRes.status, 'auth_error');
});
