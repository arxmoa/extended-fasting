import React, { useEffect, useMemo, useState } from 'react';
import { BookOpen, Clock, FileJson, Utensils } from 'lucide-react';
import { LedgerBridgeView } from './components/LedgerBridgeView';
import { OfflineIndicator, PWAInstallBanner } from './components/PWAInstallUI';
import { RefeedElectrolyteView } from './components/RefeedElectrolyteView';
import { SyncGuideView } from './components/SyncGuideView';
import { TimerView } from './components/TimerView';
import { createSeedSessions } from './lib/fastingLogic';
import { getSessionYearMonth, mergeRecordsLww } from './lib/ghSync';
import {
  clearGhPat,
  loadGhConfig,
  loadGhPat,
  loadSessions,
  saveGhConfig,
  saveGhPat,
  saveSessions,
} from './lib/storage';
import type {
  CheckInEntry,
  ElectrolyteEntry,
  FastSession,
  FastingMode,
  GhSyncConfig,
  RefeedMealEntry,
} from './lib/types';

type TabId = 'timer' | 'refeed' | 'ledger' | 'sync';

const NAV_TABS: Array<{ id: TabId; label: string; shortLabel: string; icon: typeof Clock }> = [
  { id: 'timer', label: '타이머', shortLabel: '타이머', icon: Clock },
  { id: 'refeed', label: '보식·전해질', shortLabel: '보식', icon: Utensils },
  { id: 'ledger', label: '기록·전송', shortLabel: '기록·전송', icon: FileJson },
  { id: 'sync', label: '동기화·가이드', shortLabel: '동기화', icon: BookOpen },
];

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('timer');
  const [sessions, setSessions] = useState<FastSession[]>(() => loadSessions());
  const [ghConfig, setGhConfig] = useState<GhSyncConfig>(() => loadGhConfig());
  const [storedPat, setStoredPat] = useState<string>(() => loadGhPat());
  const [selectedLedgerId, setSelectedLedgerId] = useState<string | null>(null);
  const [showEndModal, setShowEndModal] = useState(false);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const activeSession = useMemo(
    () => sessions.find((s) => !s.deleted_at && s.status === 'active') ?? null,
    [sessions],
  );

  const pendingRefeedSession = useMemo(
    () =>
      sessions
        .filter((s) => !s.deleted_at && s.status === 'fast_ended' && !s.refeed_completed)
        .sort((a, b) => b.started_at - a.started_at)[0] ?? null,
    [sessions],
  );

  // Persist sessions to localStorage whenever changed
  useEffect(() => {
    saveSessions(sessions);
  }, [sessions]);

  // Live 1-second timer tick only while a fast is active
  useEffect(() => {
    if (!activeSession) return;
    setNowMs(Date.now());
    const id = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSession]);

  const handleStartFast = (params: {
    targetHours: number;
    mode: FastingMode;
    startedAt: number;
    startWeightKg?: number;
  }) => {
    const now = Date.now();
    const newSession: FastSession = {
      id: makeId('fast'),
      started_at: params.startedAt,
      ended_at: null,
      target_hours: params.targetHours,
      mode: params.mode,
      status: 'active',
      start_weight_kg: params.startWeightKg,
      electrolytes: [],
      check_ins: [],
      refeed_completed: false,
      refeed_completed_at: null,
      refeed_meals: [],
      note: '',
      updated_at: now,
      deleted_at: null,
    };
    setSessions((prev) => [newSession, ...prev]);
    setNowMs(now);
    setActiveTab('timer');
  };

  const handleEndFast = (params: { endWeightKg?: number; note: string }) => {
    if (!activeSession) return;
    const now = Date.now();
    const endedId = activeSession.id;
    setSessions((prev) =>
      prev.map((s) =>
        s.id === endedId
          ? {
              ...s,
              ended_at: now,
              status: 'fast_ended',
              end_weight_kg: params.endWeightKg ?? s.end_weight_kg,
              note: params.note,
              updated_at: now,
            }
          : s,
      ),
    );
    setSelectedLedgerId(endedId);
    setActiveTab('ledger');
  };

  const handleAddElectrolyte = (entry: Omit<ElectrolyteEntry, 'id' | 'at'>) => {
    if (!activeSession) return;
    const now = Date.now();
    const fullEntry: ElectrolyteEntry = {
      ...entry,
      id: makeId('el'),
      at: now,
    };
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? { ...s, electrolytes: [...s.electrolytes, fullEntry], updated_at: now }
          : s,
      ),
    );
  };

  const handleRemoveElectrolyte = (entryId: string) => {
    if (!activeSession) return;
    const now = Date.now();
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? {
              ...s,
              electrolytes: s.electrolytes.filter((e) => e.id !== entryId),
              updated_at: now,
            }
          : s,
      ),
    );
  };

  const handleAddCheckIn = (entry: Omit<CheckInEntry, 'id' | 'at'>) => {
    if (!activeSession) return;
    const now = Date.now();
    const fullEntry: CheckInEntry = {
      ...entry,
      id: makeId('ci'),
      at: now,
    };
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? {
              ...s,
              check_ins: [...s.check_ins, fullEntry],
              end_weight_kg: entry.weight_kg ?? s.end_weight_kg,
              updated_at: now,
            }
          : s,
      ),
    );
  };

  const handleAddRefeedMeal = (sessionId: string, meal: Omit<RefeedMealEntry, 'id' | 'at'>) => {
    const now = Date.now();
    const fullMeal: RefeedMealEntry = {
      ...meal,
      id: makeId('rf'),
      at: now,
    };
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? { ...s, refeed_meals: [...s.refeed_meals, fullMeal], updated_at: now }
          : s,
      ),
    );
  };

  const handleRemoveRefeedMeal = (sessionId: string, mealId: string) => {
    const now = Date.now();
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              refeed_meals: s.refeed_meals.filter((m) => m.id !== mealId),
              updated_at: now,
            }
          : s,
      ),
    );
  };

  const handleCompleteRefeed = (sessionId: string) => {
    const now = Date.now();
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              status: 'completed',
              refeed_completed: true,
              refeed_completed_at: now,
              updated_at: now,
            }
          : s,
      ),
    );
  };

  const handleMarkPidasSent = (sessionId: string, stage: 'fast_ended' | 'completed') => {
    const now = Date.now();
    setSessions((prev) =>
      prev.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              pidas_last_sent_stage: stage,
              pidas_last_sent_at: now,
              updated_at: now,
            }
          : s,
      ),
    );
  };

  const handleSoftDeleteSession = (sessionId: string) => {
    const now = Date.now();
    setSessions((prev) =>
      prev.map((s) => (s.id === sessionId ? { ...s, deleted_at: now, updated_at: now } : s)),
    );
  };

  const handleSaveConfig = (next: GhSyncConfig) => {
    setGhConfig(next);
    saveGhConfig(next);
  };

  const handleSavePat = (pat: string) => {
    saveGhPat(pat);
    setStoredPat(pat.trim());
  };

  const handleClearPat = () => {
    clearGhPat();
    setStoredPat('');
  };

  const handleMergeSyncedMonth = (yearMonth: string, mergedMonthSessions: FastSession[]) => {
    setSessions((prev) => {
      const otherMonths = prev.filter((s) => getSessionYearMonth(s) !== yearMonth);
      return mergeRecordsLww(otherMonths, mergedMonthSessions);
    });
  };

  const handleImportBackup = (importedSessions: FastSession[]) => {
    setSessions((prev) => mergeRecordsLww(prev, importedSessions));
  };

  const handleResetDemoData = () => {
    const fresh = createSeedSessions();
    setSessions(fresh);
    setSelectedLedgerId(fresh[0]?.id ?? null);
  };

  const handleHeaderPrimaryCta = () => {
    if (activeSession) {
      setActiveTab('timer');
      setShowEndModal(true);
    } else if (pendingRefeedSession && activeTab !== 'refeed') {
      setActiveTab('refeed');
    } else {
      setActiveTab('timer');
    }
  };

  const headerCtaLabel = activeSession
    ? '단식 종료'
    : pendingRefeedSession && activeTab !== 'refeed'
      ? '보식 기록'
      : '새 단식';

  return (
    <div className="min-h-screen bg-[#F6F7F5] text-[#171B18] pb-20 md:pb-10">
      {/* Top Bar: Strict 3-Zone Contract, compact 52px on mobile (<=15% aggregate with 56px bottom nav) */}
      <header className="sticky top-0 z-30 border-b border-[#E2E6E2] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex h-[52px] max-w-6xl items-center justify-between gap-8 px-4 sm:px-6 md:h-16">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveTab('timer')}
            className="shrink-0 whitespace-nowrap font-[family-name:var(--font-display)] text-lg font-semibold tracking-tight text-[#141A16]"
          >
            장기 단식 트래커
          </button>

          {/* Zone 2: 4 clean single-line text nav links (Desktop) */}
          <nav
            aria-label="주요 메뉴"
            className="hidden items-center gap-6 md:flex"
          >
            {NAV_TABS.map((tab) => {
              const isCurrent = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  aria-current={isCurrent ? 'page' : undefined}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[40px] shrink-0 whitespace-nowrap border-b-2 px-1 text-sm ${
                    isCurrent
                      ? 'border-[#1E4D3B] font-semibold text-[#141A16]'
                      : 'border-transparent font-medium text-[#556159] hover:text-[#141A16]'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary contextual action */}
          <div className="shrink-0">
            <button
              type="button"
              onClick={handleHeaderPrimaryCta}
              className="min-h-[40px] shrink-0 whitespace-nowrap rounded-lg bg-[#1E4D3B] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#173D2F] sm:text-sm"
            >
              {headerCtaLabel}
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 md:py-8">
        <PWAInstallBanner />
        {activeTab === 'timer' && (
          <TimerView
            activeSession={activeSession}
            pendingRefeedSession={pendingRefeedSession}
            nowMs={nowMs}
            showEndModal={showEndModal}
            onSetShowEndModal={setShowEndModal}
            onStartFast={handleStartFast}
            onEndFast={handleEndFast}
            onAddElectrolyte={handleAddElectrolyte}
            onRemoveElectrolyte={handleRemoveElectrolyte}
            onAddCheckIn={handleAddCheckIn}
            onOpenRefeedTab={() => setActiveTab('refeed')}
            onOpenBridgeTab={(id) => {
              if (id) setSelectedLedgerId(id);
              setActiveTab('ledger');
            }}
          />
        )}

        {activeTab === 'refeed' && (
          <RefeedElectrolyteView
            sessions={sessions}
            onAddRefeedMeal={handleAddRefeedMeal}
            onRemoveRefeedMeal={handleRemoveRefeedMeal}
            onCompleteRefeed={handleCompleteRefeed}
            onOpenBridgeForSession={(id) => {
              setSelectedLedgerId(id);
              setActiveTab('ledger');
            }}
          />
        )}

        {activeTab === 'ledger' && (
          <LedgerBridgeView
            sessions={sessions}
            selectedSessionId={selectedLedgerId}
            pidasOrigin={ghConfig.pidasOrigin}
            onSelectSession={setSelectedLedgerId}
            onMarkPidasSent={handleMarkPidasSent}
            onSoftDeleteSession={handleSoftDeleteSession}
            onOpenRefeedTab={() => setActiveTab('refeed')}
          />
        )}

        {activeTab === 'sync' && (
          <SyncGuideView
            sessions={sessions}
            config={ghConfig}
            storedPat={storedPat}
            onSaveConfig={handleSaveConfig}
            onSavePat={handleSavePat}
            onClearPat={handleClearPat}
            onMergeSyncedMonth={handleMergeSyncedMonth}
            onImportBackup={handleImportBackup}
            onResetDemoData={handleResetDemoData}
          />
        )}
      </main>

      <OfflineIndicator />

      {/* Mobile Bottom Tab Bar (56px height; 52px + 56px = 108px <= 15% of 844px) */}
      <nav
        aria-label="모바일 하단 메뉴"
        className="fixed bottom-0 left-0 right-0 z-30 border-t border-[#E2E6E2] bg-white/95 backdrop-blur-sm md:hidden"
      >
        <div className="grid h-14 grid-cols-4 items-center">
          {NAV_TABS.map((tab) => {
            const Icon = tab.icon;
            const isCurrent = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                aria-current={isCurrent ? 'page' : undefined}
                onClick={() => setActiveTab(tab.id)}
                className={`flex h-full min-h-[44px] flex-col items-center justify-center gap-0.5 text-[11px] ${
                  isCurrent ? 'font-semibold text-[#1E4D3B]' : 'font-medium text-[#5C6860]'
                }`}
              >
                <Icon className="h-5 w-5" aria-hidden="true" />
                <span className="whitespace-nowrap">{tab.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
