import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Download,
  ExternalLink,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import {
  getMonthlyDataPath,
  getSessionYearMonth,
  isLikelyClassicPat,
  PAT_STORAGE_KEY,
  sanitizeBackupForExport,
  syncMonthWithGitHub,
  testGitHubConnection,
} from '../lib/ghSync';
import { toKstDate, toKstYearMonth, triggerJsonDownload } from '../lib/pidasBridge';
import type { FastSession, GhSyncConfig, GhSyncResult } from '../lib/types';
import { PWAInstallCard } from './PWAInstallUI';

interface SyncGuideViewProps {
  sessions: FastSession[];
  config: GhSyncConfig;
  storedPat: string;
  onSaveConfig: (config: GhSyncConfig) => void;
  onSavePat: (pat: string) => void;
  onClearPat: () => void;
  onMergeSyncedMonth: (yearMonth: string, mergedSessions: FastSession[]) => void;
  onImportBackup: (sessions: FastSession[]) => void;
  onResetDemoData: () => void;
}

const DANGAL_GUIDE_ITEMS = [
  {
    title: '01. 물단식 전해질 기준 (저나트륨혈증 예방)',
    body: '3일(72시간) 이상 단식 시 인슐린 저하로 신장이 나트륨과 수분을 빠르게 배출합니다. 맹물만 과도하게 마시면 두통·어지러움·무기력증이 오므로 하루 천일염·핑크솔트 3~5g, 저염소금(칼륨) 1~3g, 마그네슘 글리시네이트 300~400mg을 여러 번 나누어 보충합니다.',
  },
  {
    title: '02. 기립성 저혈압 & 아세톤 입냄새 대처',
    body: '48시간 이후 혈압·혈당 하강으로 일어설 때 눈앞이 핑 도는 기립성 저혈압이 흔합니다. 샤워·기상 시 천천히 움직이고 벽을 짚으세요. 호흡에서 나는 과일·매니큐어(아세톤) 냄새는 케토시스 진입의 자연스러운 신호입니다.',
  },
  {
    title: '03. 제로콜라 · 아메리카노 · 애사비 허용 기준',
    body: '엄격한 물단식은 물과 무당 전해질만 허용합니다. 완화형에서는 블랙커피·무가당 차·희석한 애사비를 허용하지만, 제로 탄산음료의 감미료는 가짜 배고픔(입터짐)을 자극할 수 있어 장기 단식에서는 가급적 피합니다.',
  },
  {
    title: '04. 보식 기간 공식 & 리피딩 증후군 예방',
    body: '최소 단식 기간의 절반 이상(72시간 단식 = 최소 1.5~3일) 보식을 지킵니다. 1단계 유동식(사골국·미음·야채수) → 2단계 연식(반숙 계란·순두부·삶은 양배추) → 3단계 자연식 순서로 복귀하며 밀가루·당류·폭식을 피합니다.',
  },
  {
    title: '05. 단식 금기 대상자 및 즉시 중단 신호',
    body: '당뇨병 약물 복용자, 임산부·수유부, 성장기 청소년, 섭식장애 병력자, 저체중자는 장기 단식을 금지합니다. 가슴 통증·부정맥·실신 직전 어지러움·지속 구토가 나타나면 즉시 단식을 중단하고 진료를 받으세요.',
  },
];

export function SyncGuideView({
  sessions,
  config,
  storedPat,
  onSaveConfig,
  onSavePat,
  onClearPat,
  onMergeSyncedMonth,
  onImportBackup,
  onResetDemoData,
}: SyncGuideViewProps) {
  const [owner, setOwner] = useState(config.owner);
  const [repo, setRepo] = useState(config.repo);
  const [branch, setBranch] = useState(config.branch || 'main');
  const [pidasOrigin, setPidasOrigin] = useState(config.pidasOrigin);
  const [patInput, setPatInput] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [syncResult, setSyncResult] = useState<GhSyncResult | null>(null);
  const [backupMessage, setBackupMessage] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const currentYearMonth = toKstYearMonth(Date.now());
  const currentMonthPath = getMonthlyDataPath(currentYearMonth);

  const effectivePat = patInput.trim() || storedPat;

  const persistCurrentConfig = (): GhSyncConfig => {
    const nextConfig: GhSyncConfig = {
      owner: owner.trim(),
      repo: repo.trim(),
      branch: branch.trim() || 'main',
      pidasOrigin: pidasOrigin.trim() || 'https://pidas-app.anjaeyn.workers.dev',
    };
    onSaveConfig(nextConfig);
    return nextConfig;
  };

  const handleSaveTokenAndConfig = (e: React.FormEvent) => {
    e.preventDefault();
    persistCurrentConfig();
    if (patInput.trim()) {
      if (isLikelyClassicPat(patInput)) {
        setSyncResult({
          status: 'auth_error',
          message:
            'Classic PAT(ghp_...)는 보안 규약상 저장할 수 없습니다. 단일 Private 저장소 전용 Fine-grained PAT(github_pat_...)를 입력해 주세요.',
        });
        return;
      }
      onSavePat(patInput.trim());
      setPatInput('');
      setSyncResult({
        status: 'ok',
        message: `설정이 저장되었습니다. PAT는 브라우저 전용 키(${PAT_STORAGE_KEY})에만 격리 보관됩니다.`,
      });
    } else {
      setSyncResult({
        status: 'ok',
        message: '저장소 및 P-IDAS 오리진 설정이 저장되었습니다.',
      });
    }
  };

  const handleClearToken = () => {
    onClearPat();
    setPatInput('');
    setSyncResult({
      status: 'idle',
      message: '브라우저에 보관된 GitHub PAT가 즉시 삭제(초기화)되었습니다.',
    });
  };

  const handleTestConnection = async () => {
    const nextConfig = persistCurrentConfig();
    if (patInput.trim() && !isLikelyClassicPat(patInput)) {
      onSavePat(patInput.trim());
      setPatInput('');
    }
    setIsBusy(true);
    const result = await testGitHubConnection(nextConfig, effectivePat);
    setSyncResult(result);
    setIsBusy(false);
  };

  const handleSyncNow = async () => {
    const nextConfig = persistCurrentConfig();
    if (patInput.trim() && !isLikelyClassicPat(patInput)) {
      onSavePat(patInput.trim());
      setPatInput('');
    }
    setIsBusy(true);
    const monthSessions = sessions.filter((s) => getSessionYearMonth(s) === currentYearMonth);
    const result = await syncMonthWithGitHub(
      nextConfig,
      effectivePat,
      currentYearMonth,
      monthSessions,
    );
    if (result.status === 'ok' && result.mergedSessions) {
      onMergeSyncedMonth(currentYearMonth, result.mergedSessions);
    }
    setSyncResult(result);
    setIsBusy(false);
  };

  const handleExportLocalBackup = () => {
    const safeBackup = sanitizeBackupForExport(sessions);
    const json = JSON.stringify(safeBackup, null, 2);
    const fileName = `extended-fasting-backup-${toKstDate()}.json`;
    triggerJsonDownload(json, fileName);
    setBackupMessage(`${fileName} 백업 완료 (PAT 시크릿은 절대 포함되지 않습니다).`);
  };

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as { sessions?: FastSession[] } | FastSession[];
        const imported = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed.sessions)
            ? parsed.sessions
            : null;
        if (!imported) {
          setBackupMessage('유효한 단식 백업 JSON 형식이 아닙니다.');
          return;
        }
        onImportBackup(imported);
        setBackupMessage(`로컬 백업 ${imported.length}건을 LWW 규칙으로 병합 복원했습니다.`);
      } catch {
        setBackupMessage('JSON 파일을 읽는 중 오류가 발생했습니다.');
      } finally {
        if (fileInputRef.current) fileInputRef.current.value = '';
      }
    };
    reader.readAsText(file);
  };

  const activeMonthlyCount = useMemo(
    () => sessions.filter((s) => !s.deleted_at && getSessionYearMonth(s) === currentYearMonth).length,
    [sessions, currentYearMonth],
  );

  return (
    <div className="space-y-6">
      {/* 401/403 Expiry Banner */}
      {syncResult?.status === 'auth_error' && (
        <section
          role="alert"
          className="rounded-xl border border-red-300 bg-red-50 px-5 py-4 text-sm text-red-900"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertTriangle className="h-4 w-4 shrink-0 text-red-700" aria-hidden="true" />
            <span>GitHub 토큰 만료 또는 권한 오류 (401/403)</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-red-900/90">{syncResult.message}</p>
        </section>
      )}

      {/* 409 Conflict Banner — 100% Local Data Preserved */}
      {syncResult?.status === 'conflict' && (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-amber-950">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
              <span>409 충돌 감지 — 로컬 데이터 100% 보존됨</span>
            </div>
            <p className="text-xs leading-relaxed text-amber-950/85">{syncResult.message}</p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isBusy}
              onClick={handleSyncNow}
              className="min-h-[40px] whitespace-nowrap rounded-lg bg-amber-800 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-900"
            >
              수동 재시도
            </button>
            <button
              type="button"
              onClick={handleExportLocalBackup}
              className="min-h-[40px] whitespace-nowrap rounded-lg border border-amber-400 bg-white px-3.5 py-2 text-xs font-semibold text-amber-950 hover:bg-amber-100/60"
            >
              로컬 백업 JSON 다운로드
            </button>
          </div>
        </section>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left: 1-B gh-sync.js GitHub Private Repo Sync */}
        <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-7">
          <div className="space-y-1 border-b border-[#ECEFED] pb-4">
            <p className="text-xs font-medium text-[#59655D]">
              트랙 1-B 멀티기기 자체 동기화 · gh-sync.js 규약 · 월별 분할 {currentMonthPath}
            </p>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-[#141A16]">
              GitHub Private 저장소 동기화
            </h1>
            <p className="text-xs leading-relaxed text-[#525D56]">
              PC↔모바일 간 진행 중 타이머·전해질·체크인 로그를 단일 전용 Private GitHub 저장소로
              동기화합니다. 완료 결과는 <span className="font-mono">1-A</span>로 P-IDAS 원장에 반입하세요.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <a
                href="https://github.com/new?name=extended-fasting-sync&visibility=private&auto_init=true"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#1E4D3B] bg-[#EEF4F0] px-3 py-1.5 text-xs font-semibold text-[#14372A] transition-colors hover:bg-[#E1ECE5]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>전용 Private 저장소 만들기</span>
              </a>
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex min-h-[38px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4DBD6] bg-white px-3 py-1.5 text-xs font-medium text-[#1C241F] transition-colors hover:bg-[#F5F7F5]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Fine-grained PAT 발급하기</span>
              </a>
            </div>
          </div>

          <form onSubmit={handleSaveTokenAndConfig} className="mt-5 space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="gh-owner" className="block text-xs font-medium text-[#2C3530]">
                  GitHub Owner (사용자/조직명)
                </label>
                <input
                  id="gh-owner"
                  type="text"
                  placeholder="예: anjaeyn"
                  value={owner}
                  onChange={(e) => setOwner(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 text-sm focus:border-[#1E4D3B] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="gh-repo" className="block text-xs font-medium text-[#2C3530]">
                  전용 Private 저장소 이름
                </label>
                <input
                  id="gh-repo"
                  type="text"
                  placeholder="예: extended-fasting-sync"
                  value={repo}
                  onChange={(e) => setRepo(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 text-sm focus:border-[#1E4D3B] focus:outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="gh-branch" className="block text-xs font-medium text-[#2C3530]">
                  브랜치
                </label>
                <input
                  id="gh-branch"
                  type="text"
                  value={branch}
                  onChange={(e) => setBranch(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 font-mono text-sm focus:border-[#1E4D3B] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="pidas-origin" className="block text-xs font-medium text-[#2C3530]">
                  P-IDAS 수신 Origin (1-A)
                </label>
                <input
                  id="pidas-origin"
                  type="url"
                  value={pidasOrigin}
                  onChange={(e) => setPidasOrigin(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 font-mono text-xs focus:border-[#1E4D3B] focus:outline-none"
                />
              </div>
            </div>

            {/* Fine-grained PAT Input */}
            <div className="space-y-1.5 border-t border-[#ECEFED] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label htmlFor="gh-pat" className="flex items-center gap-1.5 text-xs font-semibold text-[#141A16]">
                  <KeyRound className="h-3.5 w-3.5 text-[#1E4D3B]" aria-hidden="true" />
                  Fine-grained PAT 입력 / 교체 (Classic PAT 금지)
                </label>
                <span className="font-mono text-[11px] text-[#59655D]">
                  {storedPat ? '저장됨 (마스킹 보관 중)' : '미설정'}
                </span>
              </div>
              <input
                id="gh-pat"
                type="password"
                autoComplete="off"
                placeholder={
                  storedPat
                    ? '새 Fine-grained PAT(github_pat_...)를 입력하면 교체됩니다'
                    : 'github_pat_... (Only select repositories · Contents: Read & write)'
                }
                value={patInput}
                onChange={(e) => setPatInput(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 font-mono text-sm focus:border-[#1E4D3B] focus:outline-none"
              />
              <p className="font-mono text-[11px] text-[#6B776F]">
                격리 저장 키: localStorage.getItem(&apos;{PAT_STORAGE_KEY}&apos;)
              </p>
            </div>

            {/* Mandatory Control Buttons */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="submit"
                className="min-h-[44px] whitespace-nowrap rounded-xl bg-[#1E4D3B] px-4 py-2 text-sm font-semibold text-white hover:bg-[#173D2F]"
              >
                설정 · 토큰 저장(교체)
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleTestConnection}
                className="min-h-[44px] whitespace-nowrap rounded-xl border border-[#D4DBD6] bg-white px-4 py-2 text-sm font-medium text-[#1C241F] hover:bg-[#F5F7F5] disabled:opacity-50"
              >
                연결 테스트
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={handleSyncNow}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-[#1E4D3B] bg-[#EEF4F0] px-4 py-2 text-sm font-semibold text-[#14372A] hover:bg-[#E1ECE5] disabled:opacity-50"
              >
                <RefreshCw className={`h-4 w-4 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                <span>지금 동기화 ({currentYearMonth})</span>
              </button>
              <button
                type="button"
                onClick={handleClearToken}
                className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl border border-red-200 bg-white px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>토큰 즉시 삭제</span>
              </button>
            </div>

            {syncResult && syncResult.status !== 'auth_error' && syncResult.status !== 'conflict' && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-xl border px-4 py-3 text-xs ${
                  syncResult.status === 'ok'
                    ? 'border-[#C9DBD0] bg-[#EEF4F0] text-[#14372A]'
                    : 'border-[#DCE2DD] bg-[#F8FAF8] text-[#3F4A43]'
                }`}
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{syncResult.message}</span>
              </div>
            )}
          </form>

          {/* Security & Capacity Guardrails */}
          <div className="mt-6 space-y-2.5 border-t border-[#ECEFED] pt-5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#141A16]">
              <ShieldCheck className="h-4 w-4 text-[#1E4D3B]" aria-hidden="true" />
              <span>1-B 보안 · 충돌 · 용량 규약 준수 항목</span>
            </div>
            <ul className="space-y-1.5 text-xs text-[#525D56]">
              <li>• Repository access는 단일 전용 Private 저장소 1개(Only select repositories) + Contents: Read and write만 허용합니다.</li>
              <li>• PAT는 소스·URL·백업 JSON에 절대 포함되지 않으며, 브라우저 전용 키로만 격리됩니다.</li>
              <li>• PUT 409 충돌 시 원격 GET → updated_at 기준 LWW 병합(소프트 삭제 포함) 후 최대 2회 자동 재시도합니다.</li>
              <li>
                • 1MB Contents API 제한 회피를 위해 KST 월별 경로(
                <span className="font-mono">{currentMonthPath}</span>, 현재 {activeMonthlyCount}건) 및
                512 KB 가드를 적용합니다.
              </li>
            </ul>
          </div>

          {/* Local Backup & Restore (PAT Excluded) */}
          <div className="mt-6 flex flex-col gap-3 border-t border-[#ECEFED] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-semibold text-[#141A16]">
                로컬 JSON 백업 · 복원 (PAT 제외)
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleExportLocalBackup}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4DBD6] bg-white px-3.5 py-2 text-xs font-medium text-[#1C241F] hover:bg-[#F5F7F5]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>백업 JSON 다운로드</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg border border-[#D4DBD6] bg-white px-3.5 py-2 text-xs font-medium text-[#1C241F] hover:bg-[#F5F7F5]"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>백업 복원</span>
                </button>
                <button
                  type="button"
                  onClick={onResetDemoData}
                  className="min-h-[40px] whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium text-[#6B776F] hover:bg-[#F1F4F2] hover:text-[#141A16]"
                >
                  샘플 초기화
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportFileChange}
                  className="hidden"
                />
              </div>
            </div>
            {backupMessage && (
              <p role="status" className="text-xs text-[#1E4D3B]">
                {backupMessage}
              </p>
            )}
          </div>

          {/* Persistent In-App PWA Install Card */}
          <PWAInstallCard />
        </section>

        {/* Right: Dan-gal Fasting Community Safety Guide */}
        <aside className="rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2 border-b border-[#ECEFED] pb-4">
            <BookOpen className="h-4 w-4 text-[#1E4D3B]" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-[#141A16]">
                단식 마이너 갤러리 안전 가이드 요약
              </h2>
              <p className="text-xs text-[#59655D]">
                물단식·전해질·보식 핵심 실전 원칙
              </p>
            </div>
          </div>

          <div className="mt-4 divide-y divide-[#EDF0ED]">
            {DANGAL_GUIDE_ITEMS.map((item) => (
              <article key={item.title} className="py-3.5 first:pt-0 last:pb-0">
                <h3 className="text-sm font-semibold text-[#19211C]">{item.title}</h3>
                <p className="mt-1 text-xs leading-relaxed text-[#525D56]">{item.body}</p>
              </article>
            ))}
          </div>
        </aside>
      </div>
    </div>
  );
}
