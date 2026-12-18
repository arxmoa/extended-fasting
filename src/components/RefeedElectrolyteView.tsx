import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, Plus, ShieldAlert, Trash2, Utensils } from 'lucide-react';
import {
  calculateRecommendedRefeedHours,
  calculateSnakeJuiceRecipe,
  formatKstShortTime,
  getElapsedHours,
  REFEED_FORBIDDEN_FOODS,
  REFEED_QUICK_MEALS,
  roundHours1,
} from '../lib/fastingLogic';
import { toKstDate } from '../lib/pidasBridge';
import type { FastSession, RefeedMealEntry } from '../lib/types';

interface RefeedElectrolyteViewProps {
  sessions: FastSession[];
  onAddRefeedMeal: (sessionId: string, meal: Omit<RefeedMealEntry, 'id' | 'at'>) => void;
  onRemoveRefeedMeal: (sessionId: string, mealId: string) => void;
  onCompleteRefeed: (sessionId: string) => void;
  onOpenBridgeForSession: (sessionId: string) => void;
}

const STAGE_DESCRIPTIONS: Record<1 | 2 | 3, { title: string; timing: string; guide: string }> = {
  1: {
    title: '1단계 · 유동식 (위장 깨우기)',
    timing: '첫 0 ~ 12시간',
    guide: '건더기 없는 묽은 사골국, 쌀미음, 야채수 200~250ml를 20분 이상 천천히 섭취합니다.',
  },
  2: {
    title: '2단계 · 연식 & 저탄수 단백질',
    timing: '12 ~ 36시간',
    guide: '반숙 계란, 순두부, 푹 삶은 양배추, 아보카도 등 부드러운 식재료로 소화 효소를 적응시킵니다.',
  },
  3: {
    title: '3단계 · 자연식 단계 복귀',
    timing: '36시간 이후',
    guide: '흰살생선, 찐 채소, 소량의 클린 탄수화물 순으로 늘리며 폭식과 단순당을 피합니다.',
  },
};

export function RefeedElectrolyteView({
  sessions,
  onAddRefeedMeal,
  onRemoveRefeedMeal,
  onCompleteRefeed,
  onOpenBridgeForSession,
}: RefeedElectrolyteViewProps) {
  const endedSessions = useMemo(
    () =>
      sessions
        .filter((s) => !s.deleted_at && s.status !== 'active')
        .sort((a, b) => b.started_at - a.started_at),
    [sessions],
  );

  const defaultSelectedId = useMemo(() => {
    const waiting = endedSessions.find((s) => !s.refeed_completed);
    return waiting?.id ?? endedSessions[0]?.id ?? '';
  }, [endedSessions]);

  const [selectedSessionId, setSelectedSessionId] = useState<string>(defaultSelectedId);
  const effectiveSession =
    endedSessions.find((s) => s.id === selectedSessionId) ??
    endedSessions.find((s) => !s.refeed_completed) ??
    endedSessions[0] ??
    null;

  // Custom meal form state
  const [mealStage, setMealStage] = useState<1 | 2 | 3>(1);
  const [mealName, setMealName] = useState<string>('');
  const [mealPortion, setMealPortion] = useState<string>('');
  const [mealTolerance, setMealTolerance] = useState<'good' | 'bloated' | 'discomfort'>('good');
  const [mealError, setMealError] = useState<string>('');

  // Snake Juice water volume state
  const [snakeLiters, setSnakeLiters] = useState<number>(2);
  const snakeRecipe = useMemo(() => calculateSnakeJuiceRecipe(snakeLiters), [snakeLiters]);

  const actualHours = effectiveSession
    ? roundHours1(
        getElapsedHours(
          effectiveSession.started_at,
          effectiveSession.ended_at ?? Date.now(),
        ),
      )
    : 72;
  const refeedPlan = calculateRecommendedRefeedHours(actualHours);

  const handleCustomMealSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!effectiveSession) return;
    if (!mealName.trim()) {
      setMealError('보식 메뉴 이름을 입력해 주세요.');
      return;
    }
    setMealError('');
    onAddRefeedMeal(effectiveSession.id, {
      stage: mealStage,
      name: mealName.trim(),
      portion: mealPortion.trim() || undefined,
      tolerance: mealTolerance,
    });
    setMealName('');
    setMealPortion('');
  };

  return (
    <div className="space-y-6">
      {/* Refeed Protocol Tracker */}
      <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6">
        <div className="flex flex-col gap-3 border-b border-[#ECEFED] pb-5 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <p className="text-xs font-medium text-[#59655D]">
              단식 기간의 50~100% 보식 권장 · 리피딩 증후군 예방
            </p>
            <h1 className="font-[family-name:var(--font-display)] text-2xl font-semibold tracking-tight text-[#141A16]">
              단계별 보식 관리
            </h1>
          </div>

          {endedSessions.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="refeed-session-select" className="text-xs font-medium text-[#59655D]">
                대상 세션
              </label>
              <select
                id="refeed-session-select"
                value={effectiveSession?.id ?? ''}
                onChange={(e) => setSelectedSessionId(e.target.value)}
                className="min-h-[44px] rounded-lg border border-[#D4DBD6] bg-white px-3 py-2 text-sm text-[#141A16] focus:border-[#1E4D3B] focus:outline-none"
              >
                {endedSessions.map((s) => {
                  const hrs = roundHours1(
                    getElapsedHours(s.started_at, s.ended_at ?? Date.now()),
                  );
                  return (
                    <option key={s.id} value={s.id}>
                      {toKstDate(s.ended_at ?? s.started_at)} · {hrs}시간 ({s.refeed_completed ? '보식 완료' : '보식 진행 중'})
                    </option>
                  );
                })}
              </select>
            </div>
          )}
        </div>

        {!effectiveSession ? (
          <div className="py-10 text-center">
            <p className="text-sm text-[#525D56]">
              아직 종료된 단식 세션이 없습니다. 단식을 종료하면 보식 기록과 2차 P-IDAS Upsert가
              활성화됩니다.
            </p>
          </div>
        ) : (
          <div className="mt-5 grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Left: Recommended Duration, Quick Meal Buttons & Custom Form */}
            <div className="space-y-5 lg:col-span-7">
              <div className="rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-sm font-semibold text-[#141A16]">
                    실제 단식 {actualHours}시간 기준 권장 보식
                  </span>
                  <span className="font-mono text-sm font-semibold tabular-nums text-[#1E4D3B]">
                    최소 {refeedPlan.minHours}시간 ~ 권장 {refeedPlan.idealHours}시간
                  </span>
                </div>
                <p className="mt-1.5 text-xs leading-relaxed text-[#4F5A53]">
                  {refeedPlan.summary}
                </p>
              </div>

              {/* 3-Stage Reference Strip */}
              <div className="divide-y divide-[#EDF0ED] rounded-xl border border-[#E5E9E6] px-4">
                {([1, 2, 3] as const).map((stage) => (
                  <div key={stage} className="py-3">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-[#19211C]">
                        {STAGE_DESCRIPTIONS[stage].title}
                      </span>
                      <span className="font-mono text-xs tabular-nums text-[#59655D]">
                        {STAGE_DESCRIPTIONS[stage].timing}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[#525D56]">
                      {STAGE_DESCRIPTIONS[stage].guide}
                    </p>
                  </div>
                ))}
              </div>

              {/* Quick Refeed Meal Buttons */}
              <div className="space-y-2">
                <span className="block text-sm font-semibold text-[#141A16]">
                  단갤 정석 보식 빠른 기록
                </span>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {REFEED_QUICK_MEALS.map((meal) => (
                    <button
                      key={meal.name}
                      type="button"
                      onClick={() =>
                        onAddRefeedMeal(effectiveSession.id, {
                          stage: meal.stage,
                          name: meal.name,
                          portion: meal.portion,
                          tolerance: 'good',
                        })
                      }
                      className="flex min-h-[54px] flex-col items-start justify-center rounded-xl border border-[#DCE2DD] bg-[#F9FAF8] px-3 py-2 text-left transition-colors hover:border-[#1E4D3B] hover:bg-[#EEF4F0]"
                    >
                      <span className="flex items-center gap-1 text-xs font-semibold text-[#141A16]">
                        <Plus className="h-3.5 w-3.5 shrink-0 text-[#1E4D3B]" aria-hidden="true" />
                        <span className="truncate">{meal.name}</span>
                      </span>
                      <span className="mt-0.5 text-[11px] text-[#5F6B63]">
                        {meal.stage}단계
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Custom Refeed Meal Form */}
              <form
                onSubmit={handleCustomMealSubmit}
                className="space-y-3 border-t border-[#ECEFED] pt-4"
              >
                <span className="block text-sm font-semibold text-[#141A16]">직접 보식 식사 추가</span>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-3">
                    <label htmlFor="meal-stage" className="sr-only">
                      보식 단계
                    </label>
                    <select
                      id="meal-stage"
                      value={mealStage}
                      onChange={(e) => setMealStage(Number(e.target.value) as 1 | 2 | 3)}
                      className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] bg-white px-3 py-2 text-sm focus:border-[#1E4D3B] focus:outline-none"
                    >
                      <option value={1}>1단계 유동식</option>
                      <option value={2}>2단계 연식</option>
                      <option value={3}>3단계 자연식</option>
                    </select>
                  </div>
                  <div className="sm:col-span-5">
                    <label htmlFor="meal-name" className="sr-only">
                      보식 메뉴
                    </label>
                    <input
                      id="meal-name"
                      type="text"
                      placeholder="예: 사골국 250ml, 반숙 계란 2개"
                      value={mealName}
                      onChange={(e) => setMealName(e.target.value)}
                      className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] px-3 py-2 text-sm focus:border-[#1E4D3B] focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label htmlFor="meal-tolerance" className="sr-only">
                      소화 상태
                    </label>
                    <select
                      id="meal-tolerance"
                      value={mealTolerance}
                      onChange={(e) =>
                        setMealTolerance(e.target.value as 'good' | 'bloated' | 'discomfort')
                      }
                      className="min-h-[44px] w-full rounded-lg border border-[#D4DBD6] bg-white px-3 py-2 text-sm focus:border-[#1E4D3B] focus:outline-none"
                    >
                      <option value="good">소화 편안함</option>
                      <option value="bloated">약간 더부룩함</option>
                      <option value="discomfort">복통·설사 주의</option>
                    </select>
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {mealError ? (
                    <span role="alert" className="text-xs font-medium text-red-700">
                      {mealError}
                    </span>
                  ) : (
                    <span className="text-xs text-[#6B776F]">
                      추가된 메뉴는 P-IDAS 원장 <span className="font-mono">refeed_meals</span> 배열에 자동 반영됩니다.
                    </span>
                  )}
                  <button
                    type="submit"
                    className="min-h-[44px] whitespace-nowrap rounded-lg border border-[#1E4D3B] bg-white px-4 py-2 text-sm font-medium text-[#1E4D3B] hover:bg-[#EEF4F0]"
                  >
                    보식 추가
                  </button>
                </div>
              </form>
            </div>

            {/* Right: Recorded Refeed Meals & Complete Refeed Action */}
            <div className="flex flex-col justify-between rounded-xl border border-[#E5E9E6] bg-[#FAFBF9] p-5 lg:col-span-5">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Utensils className="h-4 w-4 text-[#1E4D3B]" aria-hidden="true" />
                    <h2 className="text-sm font-semibold text-[#141A16]">기록된 보식 식단</h2>
                  </div>
                  <span
                    data-testid="refeed-meal-count"
                    className="font-mono text-xs tabular-nums text-[#59655D]"
                  >
                    총 {effectiveSession.refeed_meals.length}건
                  </span>
                </div>

                {effectiveSession.refeed_meals.length === 0 ? (
                  <p className="py-6 text-center text-xs text-[#6B776F]">
                    아직 기록된 보식 식사가 없습니다. 왼쪽 빠른 기록 버튼으로 첫 보식을 추가해 보세요.
                  </p>
                ) : (
                  <ul className="divide-y divide-[#E9EEEA] text-sm">
                    {effectiveSession.refeed_meals.map((meal) => (
                      <li key={meal.id} className="flex items-start justify-between gap-2 py-2.5">
                        <div>
                          <div className="font-medium text-[#19211C]">{meal.name}</div>
                          <div className="mt-0.5 text-xs text-[#5F6B63]">
                            {meal.stage}단계 ·{' '}
                            {meal.tolerance === 'good'
                              ? '소화 편안함'
                              : meal.tolerance === 'bloated'
                                ? '약간 더부룩함'
                                : '복통·불편 주의'}{' '}
                            · <span className="font-mono tabular-nums">{formatKstShortTime(meal.at)}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`${meal.name} 보식 삭제`}
                          onClick={() => onRemoveRefeedMeal(effectiveSession.id, meal.id)}
                          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-[#7B877F] hover:bg-[#ECEFED] hover:text-red-700"
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Complete Refeed & Trigger 2nd Upsert */}
              <div className="mt-6 space-y-3 border-t border-[#E5E9E6] pt-4">
                {effectiveSession.refeed_completed ? (
                  <div className="space-y-3">
                    <div className="flex items-center gap-2 text-sm font-semibold text-[#1E4D3B]">
                      <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>보식 완료 처리됨 (status: completed)</span>
                    </div>
                    <p className="text-xs leading-relaxed text-[#525D56]">
                      이제 동일한 <span className="font-mono">idempotency_key</span>로 P-IDAS에 2차
                      재전송하면 기존 원장 행이 보식 내역과 함께 자동 Upsert 됩니다.
                    </p>
                    <button
                      type="button"
                      onClick={() => onOpenBridgeForSession(effectiveSession.id)}
                      className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#1E4D3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173D2F]"
                    >
                      <span>P-IDAS 2차 Upsert 전송하러 가기</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-[#525D56]">
                      초기 보식을 무사히 마쳤다면 완료 처리 후 P-IDAS 원장을 최종 업데이트하세요.
                    </p>
                    <button
                      type="button"
                      onClick={() => onCompleteRefeed(effectiveSession.id)}
                      className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl bg-[#1E4D3B] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#173D2F]"
                    >
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                      <span>보식 완료 처리</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Bottom 2-Column Reference: Forbidden Foods & Snake Juice Calculator */}
      <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
        {/* Forbidden Refeed Foods */}
        <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-5">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-amber-700" aria-hidden="true" />
            <h2 className="text-base font-semibold text-[#141A16]">보식 초기 금지 식품</h2>
          </div>
          <p className="mt-1 text-xs text-[#59655D]">
            장기 단식 직후 아래 음식을 섭취하면 급격한 부종과 복통, 리피딩 증후군 위험이 높아집니다.
          </p>
          <ul className="mt-4 divide-y divide-[#EDF0ED]">
            {REFEED_FORBIDDEN_FOODS.map((item) => (
              <li key={item.name} className="py-3 first:pt-0 last:pb-0">
                <div className="text-sm font-semibold text-[#19211C]">{item.name}</div>
                <p className="mt-0.5 text-xs text-[#525D56]">{item.reason}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Snake Juice & Electrolyte Calculator */}
        <section className="rounded-2xl border border-[#E2E6E2] bg-white p-6 lg:col-span-7">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-[#141A16]">
                스네이크 주스 & 전해질 배합 계산기
              </h2>
              <p className="mt-0.5 text-xs text-[#59655D]">
                물만 과다 섭취 시 저나트륨혈증이 옵니다. 하루 동안 여러 번 나누어 마시세요.
              </p>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-[#EFF2EF] p-1">
              {[0.5, 1, 2, 3].map((vol) => (
                <button
                  key={vol}
                  type="button"
                  onClick={() => setSnakeLiters(vol)}
                  className={`min-h-[36px] whitespace-nowrap rounded-md px-3 font-mono text-xs font-medium tabular-nums transition-colors ${
                    snakeLiters === vol
                      ? 'bg-white text-[#141A16] shadow-xs'
                      : 'text-[#556159] hover:text-[#141A16]'
                  }`}
                >
                  {vol}L
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-3.5">
              <div className="text-xs text-[#59655D]">천일염·핑크솔트</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#141A16]">
                {snakeRecipe.pinkSalt_g}g
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B776F]">나트륨 기본 보충</div>
            </div>
            <div className="rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-3.5">
              <div className="text-xs text-[#59655D]">저염소금 (염화칼륨)</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#141A16]">
                {snakeRecipe.potassiumChloride_g}g
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B776F]">뉴솔트·로스솔트</div>
            </div>
            <div className="rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-3.5">
              <div className="text-xs text-[#59655D]">식용 베이킹소다</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#141A16]">
                {snakeRecipe.bakingSoda_g}g
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B776F]">산도·나트륨 보조</div>
            </div>
            <div className="rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-3.5">
              <div className="text-xs text-[#59655D]">마그네슘 글리시네이트</div>
              <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-[#141A16]">
                {snakeRecipe.magnesiumGlycinate_mg}mg
              </div>
              <div className="mt-0.5 text-[11px] text-[#6B776F]">별도 캡슐 복용 권장</div>
            </div>
          </div>

          <div className="mt-5 border-t border-[#ECEFED] pt-4 text-xs leading-relaxed text-[#525D56]">
            <p className="font-semibold text-[#19211C]">단갤 음료 허용 기준 요약</p>
            <p className="mt-1">
              순수 물단식은 <strong>물 + 무당 전해질</strong>만 허용합니다. 완화 단식에서는 블랙커피·무가당
              차·물 희석 애사비(사과초모식초)를 활용하며, <strong>제로콜라</strong>는 인공감미료가 가짜
              배고픔을 유발할 수 있어 초보자 장기 단식에서는 가급적 피하는 편을 권장합니다.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
