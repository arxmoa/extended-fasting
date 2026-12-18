import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Clock,
  Droplets,
  Flame,
  Plus,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  calculateElectrolyteTotals,
  DAILY_ELECTROLYTE_TARGETS,
  detectRedFlagSymptoms,
  FASTING_MODE_META,
  FASTING_PRESETS,
  formatDurationHms,
  formatKstDisplayDateTime,
  formatKstShortTime,
  getElapsedHours,
  getMetabolicStage,
  getNextMetabolicStage,
  METABOLIC_STAGES,
  roundHours1,
  SYMPTOM_META,
} from '../lib/fastingLogic';
import type {
  CheckInEntry,
  ElectrolyteEntry,
  ElectrolyteKind,
  FastSession,
  FastingMode,
  SymptomCode,
} from '../lib/types';

interface TimerViewProps {
  activeSession: FastSession | null;
  pendingRefeedSession: FastSession | null;
  nowMs: number;
  showEndModal: boolean;
  onSetShowEndModal: (open: boolean) => void;
  onStartFast: (params: {
    targetHours: number;
    mode: FastingMode;
    startedAt: number;
    startWeightKg?: number;
  }) => void;
  onEndFast: (params: { endWeightKg?: number; note: string }) => void;
  onAddElectrolyte: (entry: Omit<ElectrolyteEntry, 'id' | 'at'>) => void;
  onRemoveElectrolyte: (entryId: string) => void;
  onAddCheckIn: (entry: Omit<CheckInEntry, 'id' | 'at'>) => void;
  onOpenRefeedTab: () => void;
  onOpenBridgeTab: (sessionId?: string) => void;
}

const ELECTROLYTE_QUICK_ACTIONS: Array<{
  kind: ElectrolyteKind;
  buttonLabel: string;
  subLabel: string;
  entry: Omit<ElectrolyteEntry, 'id' | 'at'>;
}> = [
  {
    kind: 'water',
    buttonLabel: '물 +250ml',
    subLabel: '한 컵 수분 보충',
    entry: {
      kind: 'water',
      label: '물 250ml',
      sodium_g: 0,
      potassium_g: 0,
      magnesium_mg: 0,
      water_ml: 250,
    },
  },
  {
    kind: 'water',
    buttonLabel: '물 +500ml',
    subLabel: '텀블러 1병',
    entry: {
      kind: 'water',
      label: '물 500ml',
      sodium_g: 0,
      potassium_g: 0,
      magnesium_mg: 0,
      water_ml: 500,
    },
  },
  {
    kind: 'sodium',
    buttonLabel: '소금 +1g',
    subLabel: '천일염·핑크솔트',
    entry: {
      kind: 'sodium',
      label: '천일염·핑크솔트 1g',
      sodium_g: 1,
      potassium_g: 0,
      magnesium_mg: 0,
      water_ml: 250,
    },
  },
  {
    kind: 'potassium',
    buttonLabel: '칼륨 +0.5g',
    subLabel: '저염소금(뉴솔트)',
    entry: {
      kind: 'potassium',
      label: '저염소금(칼륨) 0.5g',
      sodium_g: 0,
      potassium_g: 0.5,
      magnesium_mg: 0,
      water_ml: 250,
    },
  },
  {
    kind: 'magnesium',
    buttonLabel: '마그네슘 +100mg',
    subLabel: '글리시네이트',
    entry: {
      kind: 'magnesium',
      label: '마그네슘 글리시네이트 100mg',
      sodium_g: 0,
      potassium_g: 0,
      magnesium_mg: 100,
      water_ml: 150,
    },
  },
  {
    kind: 'snake_juice',
    buttonLabel: '스네이크 주스',
    subLabel: '500ml · Na 1g · K 0.5g',
    entry: {
      kind: 'snake_juice',
      label: '스네이크 주스 500ml',
      sodium_g: 1,
      potassium_g: 0.5,
      magnesium_mg: 0,
      water_ml: 500,
    },
  },
];

function toDatetimeLocalKstValue(epochMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(epochMs));
  const map: Record<string, string> = {};
  for (const p of parts) map[p.type] = p.value;
  const hh = map.hour === '24' ? '00' : map.hour;
  return `${map.year}-${map.month}-${map.day}T${hh}:${map.minute}`;
}

export function TimerView({
  activeSession,
  pendingRefeedSession,
  nowMs,
  showEndModal,
  onSetShowEndModal,
  onStartFast,
  onEndFast,
  onAddElectrolyte,
  onRemoveElectrolyte,
  onAddCheckIn,
  onOpenRefeedTab,
  onOpenBridgeTab,
}: TimerViewProps) {
  // Start fast form state
  const [targetHours, setTargetHours] = useState<number>(72);
  const [customHoursInput, setCustomHoursInput] = useState<string>('72');
  const [mode, setMode] = useState<FastingMode>('water_only');
  const [startOffsetMode, setStartOffsetMode] = useState<'now' | 'custom'>('now');
  const [customStartLocal, setCustomStartLocal] = useState<string>(() =>
    toDatetimeLocalKstValue(Date.now()),
  );
  const [startWeight, setStartWeight] = useState<string>('');
  const [startError, setStartError] = useState<string>('');

  // Check-in form state
  const [checkWeight, setCheckWeight] = useState<string>('');
  const [checkKetone, setCheckKetone] = useState<string>('');
  const [selectedSymptoms, setSelectedSymptoms] = useState<SymptomCode[]>([]);
  const [checkNote, setCheckNote] = useState<string>('');
  const [checkFeedback, setCheckFeedback] = useState<string>('');

  // End fast form state
  const [endWeight, setEndWeight] = useState<string>('');
  const [endNote, setEndNote] = useState<string>('');

  const elapsedMs = activeSession ? Math.max(0, nowMs - activeSession.started_at) : 0;
  const elapsedHours = activeSession ? getElapsedHours(activeSession.started_at, nowMs) : 0;
  const progressPct = activeSession
    ? Math.min(100, Math.round((elapsedHours / Math.max(1, activeSession.target_hours)) * 1000) / 10)
    : 0;
  const currentStage = getMetabolicStage(elapsedHours);
  const nextStage = getNextMetabolicStage(elapsedHours);

  const electrolyteTotals = useMemo(
    () =>
      activeSession
        ? calculateElectrolyteTotals(activeSession)
        : { count: 0, sodium_g: 0, potassium_g: 0, magnesium_mg: 0, water_ml: 0 },
    [activeSession],
  );

  // Detect any red-flag symptoms either currently selected or logged in the active session
  const activeRedFlags = useMemo(() => {
    const loggedCodes = activeSession
      ? activeSession.check_ins.flatMap((c) => c.symptoms)
      : [];
    return detectRedFlagSymptoms([...selectedSymptoms, ...loggedCodes]);
  }, [activeSession, selectedSymptoms]);

  const handleSelectPreset = (hours: number) => {
    setTargetHours(hours);
    setCustomHoursInput(String(hours));
    setStartError('');
  };

  const handleStartSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsedHours = Number(customHoursInput);
    if (!Number.isFinite(parsedHours) || parsedHours < 4 || parsedHours > 336) {
      setStartError('목표 시간은 4시간 이상 336시간(14일) 이하로 입력해 주세요.');
      return;
    }

    let startedAt = Date.now();
    if (startOffsetMode === 'custom') {
      const parsedMs = Date.parse(`${customStartLocal}:00+09:00`);
      if (Number.isNaN(parsedMs)) {
        setStartError('올바른 시작 시각을 선택해 주세요.');
        return;
      }
      if (parsedMs > Date.now() + 60_000) {
        setStartError('시작 시각은 현재 시각 이전이어야 합니다.');
        return;
      }
      startedAt = parsedMs;
    }

    const parsedWeight = startWeight.trim() ? Number(startWeight) : undefined;
    if (
      parsedWeight !== undefined &&
      (!Number.isFinite(parsedWeight) || parsedWeight < 25 || parsedWeight > 250)
    ) {
      setStartError('체중은 25kg ~ 250kg 범위로 입력해 주세요.');
      return;
    }

    setStartError('');
    onStartFast({
      targetHours: Math.round(parsedHours),
      mode,
      startedAt,
      startWeightKg: parsedWeight,
    });
  };

  const toggleSymptom = (code: SymptomCode) => {
    setSelectedSymptoms((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code],
    );
  };

  const handleCheckInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const weightVal = checkWeight.trim() ? Number(checkWeight) : undefined;
    const ketoneVal = checkKetone.trim() ? Number(checkKetone) : undefined;
    if (
      weightVal === undefined &&
      ketoneVal === undefined &&
      selectedSymptoms.length === 0 &&
      !checkNote.trim()
    ) {
      setCheckFeedback('체중, 케톤 수치, 증상 또는 메모 중 한 가지 이상 입력해 주세요.');
      return;
    }

    onAddCheckIn({
      weight_kg: Number.isFinite(weightVal) ? weightVal : undefined,
      ketone_mmol: Number.isFinite(ketoneVal) ? ketoneVal : undefined,
      symptoms: selectedSymptoms,
      note: checkNote.trim() || undefined,
    });

    setCheckWeight('');
    setCheckKetone('');
    setSelectedSymptoms([]);
    setCheckNote('');
    setCheckFeedback('컨디션 체크인이 저장되었습니다.');
  };

  const handleConfirmEndFast = (e: React.FormEvent) => {
    e.preventDefault();
    const weightVal = endWeight.trim() ? Number(endWeight) : undefined;
    onEndFast({
      endWeightKg: Number.isFinite(weightVal) ? weightVal : undefined,
      note:
        endNote.trim() ||
        `${roundHours1(elapsedHours)}시간 단식 종료, 보식 단계로 전환`,
    });
    setEndWeight('');
    setEndNote('');
    onSetShowEndModal(false);
  };

  // IDLE VIEW — Start a new fast
  if (!activeSession) {
    return (
      <div className="space-y-6">
        {pendingRefeedSession && (
          <section
            aria-label="보식 진행 알림"
            className="flex flex-col gap-3 rounded-xl border border-amber-300 bg-amber-50/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                <span>보식 미완료 세션이 있습니다</span>
              </div>
              <p className="text-sm text-amber-900/80">
                {roundHours1(
                  getElapsedHours(
                    pendingRefeedSession.started_at,
                    pendingRefeedSession.ended_at ?? nowMs,
                  ),
                )}
                시간 단식 종료 후 보식 {pendingRefeedSession.refeed_meals.length}건 기록됨 · 보식 완료
                시 동일 키로 P-IDAS 2차 Upsert가 가능합니다.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={onOpenRefeedTab}
                className="min-h-[44px] whitespace-nowrap rounded-lg bg-amber-800 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-amber-900"
              >
                보식 기록 이어가기
              </button>
              <button
                type="button"
                onClick={() => onOpenBridgeTab(pendingRefeedSession.id)}
                className="min-h-[44px] whitespace-nowrap rounded-lg border border-amber-300 bg-white px-4 py-2 text-sm font-medium text-amber-950 transition-colors hover:bg-amber-100/60"
              >
                1차 전송 확인
              </button>
            </div>
          </section>
        )}

        <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
          {/* Left Focal Anchor: Start Fast Configurator */}
          <section className="flex flex-col justify-between rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-7">
            <form onSubmit={handleStartSubmit} className="space-y-6">
              <div className="space-y-1.5">
                <p className="text-xs font-medium text-[#556159]">
                  단식 마이너 갤러리 안전 프로토콜 · KST 기준 기록
                </p>
                <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-[#141A16] sm:text-3xl">
                  새 단식 세션 시작
                </h1>
                <p className="text-sm leading-relaxed text-[#525D56]">
                  목표 시간과 방식을 선택하면 대사 단계, 전해질 보충량, 증상 체크인과 보식 일정을 한
                  곳에서 추적합니다.
                </p>
              </div>

              {/* Protocol Presets */}
              <div className="space-y-2.5">
                <label className="block text-sm font-semibold text-[#1B231E]">
                  단식 목표 시간 선택
                </label>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {FASTING_PRESETS.map((preset) => {
                    const selected = targetHours === preset.hours && Number(customHoursInput) === preset.hours;
                    return (
                      <button
                        key={preset.hours}
                        type="button"
                        onClick={() => handleSelectPreset(preset.hours)}
                        className={`flex min-h-[64px] flex-col items-start justify-center rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                          selected
                            ? 'border-[#1E4D3B] bg-[#1E4D3B] text-white'
                            : 'border-[#E2E6E2] bg-[#F9FAF8] text-[#1C241F] hover:border-[#B6C2BA] hover:bg-white'
                        }`}
                      >
                        <span className="font-mono text-base font-semibold tabular-nums">
                          {preset.label}
                        </span>
                        <span
                          className={`mt-0.5 text-xs ${
                            selected ? 'text-white/85' : 'text-[#5C6860]'
                          }`}
                        >
                          {preset.subtitle}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Custom Hours & Mode */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <label htmlFor="custom-hours" className="block text-sm font-medium text-[#1B231E]">
                    직접 목표 입력 (시간)
                  </label>
                  <input
                    id="custom-hours"
                    type="number"
                    min={4}
                    max={336}
                    value={customHoursInput}
                    onChange={(e) => {
                      setCustomHoursInput(e.target.value);
                      const n = Number(e.target.value);
                      if (Number.isFinite(n)) setTargetHours(n);
                    }}
                    className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] bg-white px-3.5 py-2 font-mono text-sm tabular-nums text-[#141A16] focus:border-[#1E4D3B] focus:outline-none focus:ring-2 focus:ring-[#1E4D3B]/20"
                  />
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="start-weight" className="block text-sm font-medium text-[#1B231E]">
                    시작 체중 (kg, 선택)
                  </label>
                  <input
                    id="start-weight"
                    type="number"
                    step="0.1"
                    min={25}
                    max={250}
                    placeholder="예: 74.2"
                    value={startWeight}
                    onChange={(e) => setStartWeight(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] bg-white px-3.5 py-2 font-mono text-sm tabular-nums text-[#141A16] placeholder:text-[#8A958E] focus:border-[#1E4D3B] focus:outline-none focus:ring-2 focus:ring-[#1E4D3B]/20"
                  />
                </div>
              </div>

              {/* Fasting Mode Selector */}
              <div className="space-y-2">
                <span className="block text-sm font-medium text-[#1B231E]">단식 허용 범위</span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(Object.keys(FASTING_MODE_META) as FastingMode[]).map((key) => {
                    const meta = FASTING_MODE_META[key];
                    const active = mode === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setMode(key)}
                        className={`min-h-[44px] rounded-lg border px-3 py-2.5 text-left transition-colors ${
                          active
                            ? 'border-[#1E4D3B] bg-[#EEF4F0] text-[#14372A]'
                            : 'border-[#E2E6E2] bg-white text-[#3F4A43] hover:border-[#C2CCC5]'
                        }`}
                      >
                        <div className="text-sm font-semibold">{meta.label}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="text-xs text-[#59655D]">{FASTING_MODE_META[mode].description}</p>
              </div>

              {/* Start Time Selection */}
              <div className="space-y-2 border-t border-[#ECEFED] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-medium text-[#1B231E]">시작 시각 (KST)</span>
                  <div className="flex items-center gap-1 rounded-lg bg-[#EFF2EF] p-1">
                    <button
                      type="button"
                      onClick={() => setStartOffsetMode('now')}
                      className={`min-h-[36px] whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${
                        startOffsetMode === 'now'
                          ? 'bg-white text-[#141A16] shadow-xs'
                          : 'text-[#556159] hover:text-[#141A16]'
                      }`}
                    >
                      지금 시작
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setStartOffsetMode('custom');
                        setCustomStartLocal(toDatetimeLocalKstValue(Date.now() - 3_600_000));
                      }}
                      className={`min-h-[36px] whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors ${
                        startOffsetMode === 'custom'
                          ? 'bg-white text-[#141A16] shadow-xs'
                          : 'text-[#556159] hover:text-[#141A16]'
                      }`}
                    >
                      이전 시각 지정
                    </button>
                  </div>
                </div>
                {startOffsetMode === 'custom' && (
                  <input
                    type="datetime-local"
                    aria-label="단식 시작 시각 (KST)"
                    value={customStartLocal}
                    onChange={(e) => setCustomStartLocal(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] bg-white px-3.5 py-2 font-mono text-sm tabular-nums text-[#141A16] focus:border-[#1E4D3B] focus:outline-none"
                  />
                )}
              </div>

              {startError && (
                <p role="alert" className="text-sm font-medium text-red-700">
                  {startError}
                </p>
              )}

              <button
                type="submit"
                className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#1E4D3B] px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#173D2F]"
              >
                <Flame className="h-4 w-4" aria-hidden="true" />
                <span>{Number(customHoursInput) || targetHours}시간 단식 시작하기</span>
              </button>
            </form>
          </section>

          {/* Right Column: Metabolic Roadmap & Dan-gal Essentials */}
          <aside className="flex flex-col justify-between rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-5">
            <div className="space-y-5">
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-[#141A16]">
                  시간대별 대사 변화 로드맵
                </h2>
                <p className="text-xs text-[#59655D]">
                  3일(72시간) 이상 물단식 시 전해질 보충과 단계별 보식이 핵심입니다.
                </p>
              </div>

              <ol className="divide-y divide-[#EDF0ED]">
                {METABOLIC_STAGES.map((stage, idx) => (
                  <li key={stage.id} className="py-3 first:pt-0 last:pb-0">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#19211C]">
                        0{idx + 1}. {stage.title}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[#59655D]">
                        {stage.rangeLabel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#525D56]">{stage.summary}</p>
                  </li>
                ))}
              </ol>
            </div>

            <div className="mt-6 border-t border-[#ECEFED] pt-4 text-xs leading-relaxed text-[#525D56]">
              <p className="font-semibold text-[#19211C]">단식 전 체크 원칙</p>
              <p className="mt-1">
                당뇨병 환자, 임산부, 성장기 청소년, 섭식장애 병력이 있는 경우 장기 단식을 피해야
                합니다. 가슴 통증·실신 기운·지속 구토 시 즉시 중단하세요.
              </p>
            </div>
          </aside>
        </div>
      </div>
    );
  }

  // ACTIVE FASTING VIEW
  const ringRadius = 92;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - Math.min(100, progressPct) / 100);
  const expectedEndMs = activeSession.started_at + activeSession.target_hours * 3_600_000;

  return (
    <div className="space-y-6">
      {/* Emergency Red-Flag Alert Banner */}
      {activeRedFlags.length > 0 && (
        <section
          role="alert"
          className="flex flex-col gap-3 rounded-xl border border-red-300 bg-red-50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sm font-semibold text-red-900">
              <ShieldAlert className="h-5 w-5 shrink-0 text-red-700" aria-hidden="true" />
              <span>즉시 단식 중단 권고 — 위험 증상 감지</span>
            </div>
            <p className="text-sm text-red-900/85">
              감지된 신호: {activeRedFlags.map((r) => r.label).join(', ')}. 즉시 눕고 소금물과 소량의
              미음·사골국으로 안전하게 단식을 중단한 뒤 필요 시 진료를 받으세요.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onSetShowEndModal(true)}
            className="min-h-[44px] shrink-0 whitespace-nowrap rounded-lg bg-red-700 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-red-800"
          >
            안전하게 즉시 중단
          </button>
        </section>
      )}

      {/* End Fast Confirmation Panel */}
      {showEndModal && (
        <section
          aria-label="단식 종료 확인"
          className="rounded-2xl border border-[#1E4D3B] bg-white p-6"
        >
          <form onSubmit={handleConfirmEndFast} className="space-y-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-lg font-semibold text-[#141A16]">
                단식 종료 및 1차 원장 기록 준비
              </h2>
              <span className="font-mono text-sm tabular-nums text-[#1E4D3B]">
                실제 경과 {roundHours1(elapsedHours)}시간 / 목표 {activeSession.target_hours}시간
              </span>
            </div>
            <p className="text-sm text-[#525D56]">
              종료 후 세션 상태가 <strong className="font-semibold text-[#141A16]">보식 진행 중</strong>으로
              전환됩니다. 1차로 P-IDAS 원장에 전송하고, 보식 완료 후 같은 키로 2차 Upsert 할 수 있습니다.
            </p>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="end-weight" className="block text-sm font-medium text-[#1B231E]">
                  종료 체중 (kg, 선택)
                </label>
                <input
                  id="end-weight"
                  type="number"
                  step="0.1"
                  min={25}
                  max={250}
                  placeholder="예: 71.8"
                  value={endWeight}
                  onChange={(e) => setEndWeight(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3.5 py-2 font-mono text-sm tabular-nums focus:border-[#1E4D3B] focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label htmlFor="end-note" className="block text-sm font-medium text-[#1B231E]">
                  단식 종료 메모
                </label>
                <input
                  id="end-note"
                  type="text"
                  placeholder="예: 72시간 완주, 컨디션 안정적"
                  value={endNote}
                  onChange={(e) => setEndNote(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3.5 py-2 text-sm focus:border-[#1E4D3B] focus:outline-none"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onSetShowEndModal(false)}
                className="min-h-[44px] rounded-lg border border-[#D4DBD6] bg-white px-4 py-2 text-sm font-medium text-[#3F4A43] hover:bg-[#F5F7F5]"
              >
                계속 진행하기
              </button>
              <button
                type="submit"
                className="min-h-[44px] rounded-lg bg-[#1E4D3B] px-5 py-2 text-sm font-semibold text-white hover:bg-[#173D2F]"
              >
                단식 종료 확정
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        {/* Left Dominant Focal Anchor: Timer Ring & Metabolic Progress */}
        <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-6">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#59655D]">
            <span>
              {FASTING_MODE_META[activeSession.mode].label} · 목표 {activeSession.target_hours}시간
            </span>
            <span className="font-mono tabular-nums">
              시작 {formatKstShortTime(activeSession.started_at)}
            </span>
          </div>

          {/* Circular SVG Progress Ring */}
          <div className="my-6 flex flex-col items-center">
            <div className="relative flex h-56 w-56 items-center justify-center">
              <svg className="h-full w-full -rotate-90" viewBox="0 0 220 220" aria-hidden="true">
                <circle
                  cx="110"
                  cy="110"
                  r={ringRadius}
                  fill="none"
                  stroke="#E9EEEA"
                  strokeWidth="12"
                />
                <circle
                  cx="110"
                  cy="110"
                  r={ringRadius}
                  fill="none"
                  stroke="#1E4D3B"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={ringCircumference}
                  strokeDashoffset={strokeDashoffset}
                  className="transition-[stroke-dashoffset] duration-300"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-xs font-medium text-[#59655D]">경과 시간</span>
                <span
                  data-testid="live-timer-hms"
                  className="mt-1 font-mono text-3xl font-semibold tracking-tight tabular-nums text-[#141A16]"
                >
                  {formatDurationHms(elapsedMs)}
                </span>
                <span className="mt-1.5 font-mono text-xs font-medium tabular-nums text-[#1E4D3B]">
                  {progressPct.toFixed(1)}% 달성
                </span>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-[#59655D]">
              <span className="flex items-center gap-1 font-mono tabular-nums">
                <Clock className="h-3.5 w-3.5 text-[#75837A]" aria-hidden="true" />
                목표 종료 {formatKstDisplayDateTime(expectedEndMs)}
              </span>
              {typeof activeSession.start_weight_kg === 'number' && (
                <span className="font-mono tabular-nums">
                  시작 체중 {activeSession.start_weight_kg.toFixed(1)}kg
                </span>
              )}
            </div>
          </div>

          {/* Current Metabolic Stage Explanation */}
          <div className="space-y-3 border-t border-[#ECEFED] pt-5">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-base font-semibold text-[#141A16]">
                현재 구간: {currentStage.title}
              </h2>
              <span className="font-mono text-xs tabular-nums text-[#1E4D3B]">
                {currentStage.rangeLabel}
              </span>
            </div>
            <p className="text-sm leading-relaxed text-[#4B564F]">{currentStage.summary}</p>
            <p className="text-xs leading-relaxed text-[#59655D]">
              권장 관리: {currentStage.tip}
            </p>
            {nextStage && (
              <p className="font-mono text-xs tabular-nums text-[#59655D]">
                다음 단계 ({nextStage.title})까지 약{' '}
                {Math.max(0.1, roundHours1(nextStage.minHours - elapsedHours))}시간 남음
              </p>
            )}

            {/* 5-stage horizontal progress bar */}
            <div className="grid grid-cols-5 gap-1.5 pt-2" aria-label="대사 단계 진행도">
              {METABOLIC_STAGES.map((stage) => {
                const reached = elapsedHours >= stage.minHours;
                const isCurrent = stage.id === currentStage.id;
                return (
                  <div key={stage.id} className="space-y-1">
                    <div
                      className={`h-1.5 rounded-full ${
                        isCurrent
                          ? 'bg-[#1E4D3B]'
                          : reached
                            ? 'bg-[#7DA392]'
                            : 'bg-[#E6EBE7]'
                      }`}
                    />
                    <div
                      className={`truncate text-[11px] ${
                        isCurrent ? 'font-semibold text-[#141A16]' : 'text-[#6A766E]'
                      }`}
                    >
                      {stage.minHours}h
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-[#ECEFED] pt-5">
            <span className="font-mono text-xs tabular-nums text-[#59655D]">
              전해질 보충 {electrolyteTotals.count}회 · 체크인 {activeSession.check_ins.length}건
            </span>
            <button
              type="button"
              onClick={() => onSetShowEndModal(true)}
              className="min-h-[44px] whitespace-nowrap rounded-lg border border-[#1E4D3B] bg-white px-4 py-2 text-sm font-semibold text-[#1E4D3B] transition-colors hover:bg-[#EEF4F0]"
            >
              단식 종료하기
            </button>
          </div>
        </section>

        {/* Right Column: Electrolytes & Condition Check-in */}
        <div className="space-y-6 lg:col-span-6">
          {/* Electrolytes & Hydration */}
          <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="flex items-center gap-2">
                <Droplets className="h-4 w-4 text-[#1E4D3B]" aria-hidden="true" />
                <h2 className="text-base font-semibold text-[#141A16]">전해질 & 수분 보충</h2>
              </div>
              <span
                data-testid="electrolyte-count"
                className="font-mono text-xs font-medium tabular-nums text-[#59655D]"
              >
                전해질 총 {electrolyteTotals.count}회
              </span>
            </div>

            {/* 4 Daily Metric Bars */}
            <div className="mt-4 grid grid-cols-2 gap-x-5 gap-y-3 sm:grid-cols-4">
              {[
                {
                  label: '수분',
                  val: `${electrolyteTotals.water_ml}`,
                  target: `${DAILY_ELECTROLYTE_TARGETS.water_ml}ml`,
                  pct: Math.min(100, (electrolyteTotals.water_ml / DAILY_ELECTROLYTE_TARGETS.water_ml) * 100),
                },
                {
                  label: '나트륨',
                  val: `${electrolyteTotals.sodium_g}`,
                  target: `${DAILY_ELECTROLYTE_TARGETS.sodium_g}g`,
                  pct: Math.min(100, (electrolyteTotals.sodium_g / DAILY_ELECTROLYTE_TARGETS.sodium_g) * 100),
                },
                {
                  label: '칼륨',
                  val: `${electrolyteTotals.potassium_g}`,
                  target: `${DAILY_ELECTROLYTE_TARGETS.potassium_g}g`,
                  pct: Math.min(100, (electrolyteTotals.potassium_g / DAILY_ELECTROLYTE_TARGETS.potassium_g) * 100),
                },
                {
                  label: '마그네슘',
                  val: `${electrolyteTotals.magnesium_mg}`,
                  target: `${DAILY_ELECTROLYTE_TARGETS.magnesium_mg}mg`,
                  pct: Math.min(100, (electrolyteTotals.magnesium_mg / DAILY_ELECTROLYTE_TARGETS.magnesium_mg) * 100),
                },
              ].map((m) => (
                <div key={m.label} className="space-y-1">
                  <div className="flex items-baseline justify-between text-xs">
                    <span className="text-[#59655D]">{m.label}</span>
                    <span className="font-mono font-semibold tabular-nums text-[#141A16]">
                      {m.val}
                      <span className="font-normal text-[#7B877F]">/{m.target}</span>
                    </span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-[#E9EEEA]">
                    <div
                      className="h-full rounded-full bg-[#1E4D3B] transition-[width] duration-200"
                      style={{ width: `${m.pct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>

            {/* Quick-Add Buttons */}
            <div className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3">
              {ELECTROLYTE_QUICK_ACTIONS.map((act) => (
                <button
                  key={act.buttonLabel}
                  type="button"
                  onClick={() => onAddElectrolyte(act.entry)}
                  className="flex min-h-[52px] flex-col items-start justify-center rounded-xl border border-[#DCE2DD] bg-[#F9FAF8] px-3 py-2 text-left transition-colors hover:border-[#1E4D3B] hover:bg-[#EEF4F0]"
                >
                  <span className="flex items-center gap-1 text-xs font-semibold text-[#141A16]">
                    <Plus className="h-3.5 w-3.5 text-[#1E4D3B]" aria-hidden="true" />
                    {act.buttonLabel}
                  </span>
                  <span className="mt-0.5 text-[11px] text-[#5F6B63]">{act.subLabel}</span>
                </button>
              ))}
            </div>

            {/* Recent Electrolyte Log */}
            {activeSession.electrolytes.length > 0 && (
              <div className="mt-4 border-t border-[#ECEFED] pt-3">
                <ul className="divide-y divide-[#F0F2F0] text-xs">
                  {activeSession.electrolytes
                    .slice(-4)
                    .reverse()
                    .map((item) => (
                      <li
                        key={item.id}
                        className="flex items-center justify-between gap-2 py-2"
                      >
                        <span className="text-[#2C3530]">{item.label}</span>
                        <div className="flex items-center gap-2">
                          <span className="font-mono tabular-nums text-[#6B776F]">
                            {formatKstShortTime(item.at)}
                          </span>
                          <button
                            type="button"
                            aria-label={`${item.label} 기록 삭제`}
                            onClick={() => onRemoveElectrolyte(item.id)}
                            className="flex h-7 w-7 items-center justify-center rounded-md text-[#7B877F] hover:bg-[#F1F4F2] hover:text-red-700"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </section>

          {/* Condition, Weight & Symptom Check-in */}
          <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6">
            <h2 className="text-base font-semibold text-[#141A16]">컨디션 · 증상 체크인</h2>
            <p className="mt-1 text-xs text-[#59655D]">
              두통·기립성 어지러움·아세톤 입냄새 등 변화를 기록하면 중단 시점 판단에 도움이 됩니다.
            </p>

            <form onSubmit={handleCheckInSubmit} className="mt-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label htmlFor="checkin-weight" className="block text-xs font-medium text-[#3F4A43]">
                    현재 체중 (kg)
                  </label>
                  <input
                    id="checkin-weight"
                    type="number"
                    step="0.1"
                    min={25}
                    max={250}
                    placeholder="73.1"
                    value={checkWeight}
                    onChange={(e) => setCheckWeight(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#1E4D3B] focus:outline-none"
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="checkin-ketone" className="block text-xs font-medium text-[#3F4A43]">
                    혈중/소변 케톤 (mmol/L)
                  </label>
                  <input
                    id="checkin-ketone"
                    type="number"
                    step="0.1"
                    min={0}
                    max={15}
                    placeholder="1.5"
                    value={checkKetone}
                    onChange={(e) => setCheckKetone(e.target.value)}
                    className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 font-mono text-sm tabular-nums focus:border-[#1E4D3B] focus:outline-none"
                  />
                </div>
              </div>

              {/* Normal Symptom Toggle Buttons */}
              <div className="space-y-2">
                <span className="block text-xs font-medium text-[#3F4A43]">일반 체감 증상</span>
                <div className="flex flex-wrap gap-2">
                  {SYMPTOM_META.filter((sym) => !sym.isRedFlag).map((sym) => {
                    const checked = selectedSymptoms.includes(sym.code);
                    return (
                      <button
                        key={sym.code}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleSymptom(sym.code)}
                        className={`min-h-[40px] whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          checked
                            ? 'border-[#1E4D3B] bg-[#1E4D3B] text-white'
                            : 'border-[#DCE2DD] bg-[#F9FAF8] text-[#2F3A33] hover:border-[#B6C2BA]'
                        }`}
                      >
                        {sym.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Emergency Red-Flag Symptom Buttons */}
              <div className="space-y-2 border-t border-[#ECEFED] pt-3">
                <span className="block text-xs font-medium text-red-800">
                  즉시 중단 위험 신호 (선택 시 안전 중단 경고)
                </span>
                <div className="flex flex-wrap gap-2">
                  {SYMPTOM_META.filter((sym) => sym.isRedFlag).map((sym) => {
                    const checked = selectedSymptoms.includes(sym.code);
                    return (
                      <button
                        key={sym.code}
                        type="button"
                        aria-pressed={checked}
                        onClick={() => toggleSymptom(sym.code)}
                        className={`min-h-[40px] whitespace-nowrap rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                          checked
                            ? 'border-red-700 bg-red-700 text-white'
                            : 'border-red-200 bg-red-50/60 text-red-900 hover:border-red-400'
                        }`}
                      >
                        위험: {sym.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <label htmlFor="checkin-note" className="block text-xs font-medium text-[#3F4A43]">
                  메모 (선택)
                </label>
                <input
                  id="checkin-note"
                  type="text"
                  placeholder="예: 소금물 섭취 후 두통 가라앉음"
                  value={checkNote}
                  onChange={(e) => setCheckNote(e.target.value)}
                  className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 text-sm focus:border-[#1E4D3B] focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-[#1E4D3B]" role="status">
                  {checkFeedback}
                </span>
                <button
                  type="submit"
                  className="flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E4D3B] px-4 py-2 text-sm font-medium text-white hover:bg-[#173D2F]"
                >
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>체크인 저장</span>
                </button>
              </div>
            </form>

            {/* Recent Check-ins */}
            {activeSession.check_ins.length > 0 && (
              <div className="mt-4 border-t border-[#ECEFED] pt-3">
                <ul className="divide-y divide-[#F0F2F0] text-xs">
                  {activeSession.check_ins
                    .slice(-3)
                    .reverse()
                    .map((ci) => (
                      <li key={ci.id} className="space-y-1 py-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums text-[#59655D]">
                          <span>{formatKstShortTime(ci.at)}</span>
                          <span>
                            {[
                              typeof ci.weight_kg === 'number' ? `${ci.weight_kg}kg` : null,
                              typeof ci.ketone_mmol === 'number' ? `케톤 ${ci.ketone_mmol}` : null,
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </div>
                        {ci.symptoms.length > 0 && (
                          <p className="text-[#2C3530]">
                            증상:{' '}
                            {ci.symptoms
                              .map((s) => SYMPTOM_META.find((m) => m.code === s)?.label ?? s)
                              .join(', ')}
                          </p>
                        )}
                        {ci.note && <p className="text-[#525D56]">{ci.note}</p>}
                      </li>
                    ))}
                </ul>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
