import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Trash2,
} from 'lucide-react';
import {
  calculateElectrolyteTotals,
  FASTING_MODE_META,
  formatKstDisplayDateTime,
  getElapsedHours,
  roundHours1,
} from '../lib/fastingLogic';
import {
  buildFastSessionBridgeRecord,
  buildReviewInboxBridgeRecord,
  DEFAULT_PIDAS_ORIGIN,
  MAX_PAYLOAD_UTF8_BYTES,
  MAX_URL_PARAM_CHARS,
  planPidasDelivery,
  toKstDate,
  triggerJsonDownload,
  validateBridgeRecord,
} from '../lib/pidasBridge';
import type { FastSession } from '../lib/types';

interface LedgerBridgeViewProps {
  sessions: FastSession[];
  selectedSessionId: string | null;
  pidasOrigin: string;
  onSelectSession: (sessionId: string) => void;
  onMarkPidasSent: (sessionId: string, stage: 'fast_ended' | 'completed') => void;
  onSoftDeleteSession: (sessionId: string) => void;
  onOpenRefeedTab: () => void;
}

export function LedgerBridgeView({
  sessions,
  selectedSessionId,
  pidasOrigin,
  onSelectSession,
  onMarkPidasSent,
  onSoftDeleteSession,
  onOpenRefeedTab,
}: LedgerBridgeViewProps) {
  const [statusFilter, setStatusFilter] = useState<'all' | 'fast_ended' | 'completed'>('all');
  const [bridgeTarget, setBridgeTarget] = useState<'module_record' | 'inbox_item'>('module_record');
  const [inboxKind, setInboxKind] = useState<'module_export' | 'capture'>('module_export');
  const [customReflection, setCustomReflection] = useState<string>('');
  const [actionStatus, setActionStatus] = useState<string>('');

  const visibleSessions = useMemo(() => {
    const activeList = sessions
      .filter((s) => !s.deleted_at)
      .sort((a, b) => b.started_at - a.started_at);
    if (statusFilter === 'all') return activeList;
    if (statusFilter === 'fast_ended') {
      return activeList.filter((s) => s.status === 'fast_ended' || (!s.refeed_completed && s.status !== 'active'));
    }
    return activeList.filter((s) => s.refeed_completed || s.status === 'completed');
  }, [sessions, statusFilter]);

  const selectedSession =
    visibleSessions.find((s) => s.id === selectedSessionId) ?? visibleSessions[0] ?? null;

  const bridgeEnvelope = useMemo(() => {
    if (!selectedSession) return null;
    if (bridgeTarget === 'module_record') {
      return buildFastSessionBridgeRecord(selectedSession);
    }
    return buildReviewInboxBridgeRecord(selectedSession, {
      kind: inboxKind,
      customNote: customReflection.trim() || undefined,
    });
  }, [selectedSession, bridgeTarget, inboxKind, customReflection]);

  const validation = useMemo(
    () => (bridgeEnvelope ? validateBridgeRecord(bridgeEnvelope) : null),
    [bridgeEnvelope],
  );

  const deliveryPlan = useMemo(() => {
    if (!bridgeEnvelope || !validation?.valid) return null;
    try {
      return planPidasDelivery(bridgeEnvelope, pidasOrigin || DEFAULT_PIDAS_ORIGIN);
    } catch {
      return null;
    }
  }, [bridgeEnvelope, validation, pidasOrigin]);

  const handleCopyJson = async () => {
    if (!deliveryPlan) return;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(deliveryPlan.json);
        setActionStatus('pidas-bridge/v1 JSON이 클립보드에 복사되었습니다. P-IDAS /import에 붙여넣기 하세요.');
      } else {
        setActionStatus('이 브라우저에서는 클립보드 자동 복사가 제한되어 .json 파일 다운로드를 이용해 주세요.');
      }
    } catch {
      setActionStatus('클립보드 복사 권한이 차단되었습니다. 아래 .json 파일 다운로드를 이용해 주세요.');
    }
  };

  const handleDownloadJson = () => {
    if (!deliveryPlan) return;
    triggerJsonDownload(deliveryPlan.json, deliveryPlan.fileName);
    setActionStatus(`${deliveryPlan.fileName} 파일이 다운로드되었습니다. P-IDAS /import에 드래그&드롭 하세요.`);
  };

  const handlePrimarySendClick = async () => {
    if (!deliveryPlan || !selectedSession) return;
    const stage: 'fast_ended' | 'completed' = selectedSession.refeed_completed
      ? 'completed'
      : 'fast_ended';

    if (deliveryPlan.mode === 'url') {
      if (bridgeTarget === 'module_record') {
        onMarkPidasSent(selectedSession.id, stage);
      }
      setActionStatus(
        `P-IDAS /import URL 전송 준비 완료 (${deliveryPlan.encodedLength}자 / 4,000자 상한 이내). 새 탭에서 반입을 확인하세요.`,
      );
      return;
    }

    // 4 KB fallback: copy to clipboard or download .json
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(deliveryPlan.json);
        if (bridgeTarget === 'module_record') {
          onMarkPidasSent(selectedSession.id, stage);
        }
        setActionStatus(
          '인코딩 길이가 4,000자를 초과해 클립보드에 자동 복사했습니다. P-IDAS /import 페이지에 붙여넣기 하세요.',
        );
        return;
      }
    } catch {
      // Fall through to file download
    }
    triggerJsonDownload(deliveryPlan.json, deliveryPlan.fileName);
    if (bridgeTarget === 'module_record') {
      onMarkPidasSent(selectedSession.id, stage);
    }
    setActionStatus(
      `인코딩 길이가 4,000자를 초과해 ${deliveryPlan.fileName} 파일로 자동 폴백 다운로드했습니다.`,
    );
  };

  const completedCount = sessions.filter((s) => !s.deleted_at && s.status !== 'active').length;
  const totalFastedHours = useMemo(() => {
    const sum = sessions
      .filter((s) => !s.deleted_at && s.ended_at !== null)
      .reduce((acc, s) => acc + getElapsedHours(s.started_at, s.ended_at ?? s.started_at), 0);
    return roundHours1(sum);
  }, [sessions]);

  return (
    <div className="space-y-6">
      {/* Header & Filter Row */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[#E2E6E2] bg-white p-6 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <p className="text-xs font-medium text-[#59655D]">
            트랙 1-A 원장 기록 반입 · pidas-bridge/v1 · module_id: extended-fasting
          </p>
          <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-[#141A16]">
            단식 기록 원장 & P-IDAS 전송
          </h1>
          <p className="font-mono text-xs tabular-nums text-[#59655D]">
            완료 세션 {completedCount}건 · 누적 단식 {totalFastedHours}시간
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg bg-[#EFF2EF] p-1" role="tablist" aria-label="기록 필터">
          {[
            { id: 'all', label: '전체' },
            { id: 'fast_ended', label: '보식 진행 중' },
            { id: 'completed', label: '보식 완료' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id as 'all' | 'fast_ended' | 'completed')}
              className={`min-h-[38px] whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${
                statusFilter === tab.id
                  ? 'bg-white text-[#141A16] shadow-xs'
                  : 'text-[#556159] hover:text-[#141A16]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      {/* 2-Column Workspace: Session List + P-IDAS Bridge Panel */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: Session Ledger List */}
        <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-5">
          <div className="flex items-baseline justify-between gap-2 pb-3">
            <h2 className="text-base font-semibold text-[#141A16]">세션 목록</h2>
            <span className="font-mono text-xs tabular-nums text-[#59655D]">
              {visibleSessions.length}건
            </span>
          </div>

          {visibleSessions.length === 0 ? (
            <div className="py-10 text-center text-sm text-[#59655D]">
              선택한 조건에 해당하는 단식 기록이 없습니다.
            </div>
          ) : (
            <ul className="divide-y divide-[#ECEFED]">
              {visibleSessions.map((session) => {
                const isSelected = selectedSession?.id === session.id;
                const endMs = session.ended_at ?? Date.now();
                const hrs = roundHours1(getElapsedHours(session.started_at, endMs));
                const totals = calculateElectrolyteTotals(session);
                const statusText =
                  session.status === 'active'
                    ? '진행 중'
                    : session.refeed_completed
                      ? '보식 완료'
                      : '보식 대기';

                return (
                  <li key={session.id} className="py-2 first:pt-0 last:pb-0">
                    <div
                      className={`flex items-start justify-between gap-2 rounded-xl p-3 transition-colors ${
                        isSelected
                          ? 'bg-[#EEF4F0] ring-1 ring-[#1E4D3B]/30'
                          : 'hover:bg-[#F7F9F7]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          onSelectSession(session.id);
                          setActionStatus('');
                        }}
                        className="flex-1 text-left"
                      >
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="font-mono text-base font-semibold tabular-nums text-[#141A16]">
                            {hrs < 1
                              ? `${Math.max(1, Math.round((endMs - session.started_at) / 60000))}분`
                              : `${hrs}시간`}
                          </span>
                          <span className="text-xs text-[#59655D]">
                            / 목표 {session.target_hours}h · {FASTING_MODE_META[session.mode].shortLabel}
                          </span>
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[#525D56]">
                          <span className="font-mono tabular-nums">{toKstDate(endMs)}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              session.refeed_completed
                                ? 'font-medium text-[#1E4D3B]'
                                : 'font-medium text-amber-800'
                            }
                          >
                            {statusText}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono tabular-nums">전해질 {totals.count}회</span>
                          {session.pidas_last_sent_stage && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>
                                P-IDAS {session.pidas_last_sent_stage === 'completed' ? '2차' : '1차'} 전송됨
                              </span>
                            </>
                          )}
                        </div>
                        {session.note && (
                          <p className="mt-1.5 line-clamp-1 text-xs text-[#5F6B63]">
                            {session.note}
                          </p>
                        )}
                      </button>

                      {session.status !== 'active' && (
                        <button
                          type="button"
                          aria-label={`${toKstDate(endMs)} ${hrs}시간 기록 삭제`}
                          onClick={() => onSoftDeleteSession(session.id)}
                          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-[#7B877F] hover:bg-white hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: pidas-bridge/v1 1-A Export & Upsert Panel */}
        <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-7">
          {!selectedSession || !bridgeEnvelope || !validation ? (
            <div className="py-12 text-center text-sm text-[#59655D]">
              왼쪽 목록에서 전송할 단식 세션을 선택해 주세요.
            </div>
          ) : (
            <div className="space-y-5">
              {/* Target Segmented Switch */}
              <div className="flex flex-col gap-3 border-b border-[#ECEFED] pb-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-[#141A16]">
                    P-IDAS 브리지 전송
                  </h2>
                  <p className="mt-0.5 font-mono text-xs tabular-nums text-[#59655D]">
                    pidas-bridge/v1 · {formatKstDisplayDateTime(selectedSession.started_at)} 시작 ·{' '}
                    {selectedSession.refeed_completed
                      ? '2차 Upsert (보식 완료)'
                      : '1차 전송 (단식 종료)'}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-1 rounded-lg bg-[#EFF2EF] p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setBridgeTarget('module_record');
                      setActionStatus('');
                    }}
                    className={`min-h-[38px] whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${
                      bridgeTarget === 'module_record'
                        ? 'bg-white text-[#141A16] shadow-xs'
                        : 'text-[#556159] hover:text-[#141A16]'
                    }`}
                  >
                    원장 기록 (module_record)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setBridgeTarget('inbox_item');
                      setActionStatus('');
                    }}
                    className={`min-h-[38px] whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${
                      bridgeTarget === 'inbox_item'
                        ? 'bg-white text-[#141A16] shadow-xs'
                        : 'text-[#556159] hover:text-[#141A16]'
                    }`}
                  >
                    볼트 회고 (inbox_item)
                  </button>
                </div>
              </div>

              {/* 2-Stage Upsert Explainer for module_record */}
              {bridgeTarget === 'module_record' ? (
                <div className="space-y-2 rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-4 text-xs text-[#4B564F]">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-[#141A16]">
                      2단계 Upsert 멱등 키 (중복 행 생성 방지)
                    </span>
                    <code className="font-mono text-[#1E4D3B]">
                      {bridgeEnvelope.idempotency_key}
                    </code>
                  </div>
                  <p className="leading-relaxed">
                    {selectedSession.refeed_completed
                      ? '보식이 완료되어 status: "completed" 및 refeed_meals가 포함됩니다. 1차 전송과 동일한 idempotency_key를 사용하므로 P-IDAS 원장의 기존 행이 최신 내용으로 덮어쓰기(Upsert)됩니다.'
                      : '현재 1차 전송 상태(status: "fast_ended", refeed_completed: false)입니다. 보식 완료 후 같은 키로 다시 전송하면 중복 없이 자동 업데이트됩니다.'}
                  </p>
                  {!selectedSession.refeed_completed && selectedSession.status !== 'active' && (
                    <button
                      type="button"
                      onClick={onOpenRefeedTab}
                      className="text-xs font-semibold text-[#1E4D3B] underline underline-offset-2 hover:text-[#14372A]"
                    >
                      보식 식단 기록하고 2차 완료로 전환하기
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-3 rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#141A16]">수집함 저장 유형</span>
                    <div className="flex items-center gap-1 rounded-lg bg-[#E9EEEA] p-1">
                      <button
                        type="button"
                        onClick={() => setInboxKind('module_export')}
                        className={`min-h-[34px] whitespace-nowrap rounded-md px-2.5 text-xs font-medium ${
                          inboxKind === 'module_export'
                            ? 'bg-white text-[#141A16]'
                            : 'text-[#556159]'
                        }`}
                      >
                        module_export (볼트 Inbox/)
                      </button>
                      <button
                        type="button"
                        onClick={() => setInboxKind('capture')}
                        className={`min-h-[34px] whitespace-nowrap rounded-md px-2.5 text-xs font-medium ${
                          inboxKind === 'capture'
                            ? 'bg-white text-[#141A16]'
                            : 'text-[#556159]'
                        }`}
                      >
                        capture (웹 수집함)
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="review-note" className="block text-xs font-medium text-[#3F4A43]">
                      회고 소감 보완 (YAML id: 자동 차단)
                    </label>
                    <textarea
                      id="review-note"
                      rows={2}
                      placeholder="예: 48시간 구간 집중력이 가장 높았고, 사골국 보식 후 속이 편안했음"
                      value={customReflection}
                      onChange={(e) => setCustomReflection(e.target.value)}
                      className="w-full rounded-lg border border-[#D4DBD6] bg-white px-3 py-2 text-sm text-[#141A16] focus:border-[#1E4D3B] focus:outline-none"
                    />
                  </div>
                </div>
              )}

              {/* Protocol Compliance & Size Metrics */}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-[#525D56]">
                <span className="font-mono tabular-nums">
                  KST 날짜 {bridgeEnvelope.local_date}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  페이로드 {validation.payloadBytes.toLocaleString()} B / {MAX_PAYLOAD_UTF8_BYTES.toLocaleString()} B
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  URL {validation.encodedUrlChars.toLocaleString()}자 / {MAX_URL_PARAM_CHARS.toLocaleString()}자
                </span>
                <span aria-hidden="true">·</span>
                <span className={validation.withinUrlLimit ? 'font-medium text-[#1E4D3B]' : 'font-medium text-amber-800'}>
                  {validation.withinUrlLimit ? 'URL 직행 가능' : '4KB 초과 → 클립보드/파일 자동 폴백'}
                </span>
              </div>

              {!validation.valid && (
                <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-xs text-red-900">
                  {validation.errors.map((err) => (
                    <p key={err}>{err}</p>
                  ))}
                </div>
              )}

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center gap-2.5">
                {deliveryPlan?.mode === 'url' ? (
                  <a
                    href={deliveryPlan.importUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={handlePrimarySendClick}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#1E4D3B] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#173D2F]"
                  >
                    <ExternalLink className="h-4 w-4" aria-hidden="true" />
                    <span>P-IDAS로 전송 (?import=)</span>
                  </a>
                ) : (
                  <button
                    type="button"
                    disabled={!deliveryPlan}
                    onClick={handlePrimarySendClick}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[#1E4D3B] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#173D2F] disabled:opacity-50"
                  >
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    <span>4KB 초과 자동 폴백 전송</span>
                  </button>
                )}

                <button
                  type="button"
                  disabled={!deliveryPlan}
                  onClick={handleCopyJson}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D4DBD6] bg-white px-4 py-2 text-sm font-medium text-[#1C241F] hover:bg-[#F5F7F5] disabled:opacity-50"
                >
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>JSON 복사</span>
                </button>

                <button
                  type="button"
                  disabled={!deliveryPlan}
                  onClick={handleDownloadJson}
                  className="inline-flex min-h-[44px] items-center justify-center gap-1.5 whitespace-nowrap rounded-xl border border-[#D4DBD6] bg-white px-4 py-2 text-sm font-medium text-[#1C241F] hover:bg-[#F5F7F5] disabled:opacity-50"
                >
                  <Download className="h-4 w-4" aria-hidden="true" />
                  <span>.json 다운로드</span>
                </button>
              </div>

              {actionStatus && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-[#C9DBD0] bg-[#EEF4F0] px-4 py-3 text-xs text-[#14372A]"
                >
                  <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{actionStatus}</span>
                </div>
              )}

              {/* Live JSON Preview */}
              <div className="space-y-2 border-t border-[#ECEFED] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#59655D]">
                  <span className="flex shrink-0 items-center gap-1.5 font-medium text-[#2C3530]">
                    <FileJson className="h-3.5 w-3.5 text-[#1E4D3B]" aria-hidden="true" />
                    전송 페이로드 미리보기
                  </span>
                  <span className="truncate font-mono text-[11px] tabular-nums">
                    {pidasOrigin || DEFAULT_PIDAS_ORIGIN}/import
                  </span>
                </div>
                <pre
                  data-testid="bridge-json-preview"
                  className="max-h-72 overflow-auto rounded-xl border border-[#E5E9E6] bg-[#161B18] p-4 font-mono text-xs leading-relaxed text-[#E4ECE6]"
                >
                  {JSON.stringify(bridgeEnvelope, null, 2)}
                </pre>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
