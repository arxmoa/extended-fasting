import React, { useState } from 'react';
import { CheckCircle2, Download, Smartphone, WifiOff, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallBanner: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [dismissed, setDismissed] = useState(false);
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || dismissed) {
    return null;
  }

  if (!isInstallable && !isIOS) {
    return null;
  }

  return (
    <>
      <section
        aria-label="웹앱 설치 안내"
        className="mb-5 flex flex-col gap-3 rounded-xl border border-[#C9DBD0] bg-[#EEF4F0] px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
      >
        <div className="flex items-start gap-2.5">
          <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#1E4D3B]" aria-hidden="true" />
          <div className="text-xs leading-relaxed text-[#14372A]">
            <span className="font-semibold">홈 화면에 웹앱으로 설치</span>하면 오프라인에서도
            타이머와 보식 기록을 바로 열 수 있습니다.
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {isInstallable ? (
            <button
              type="button"
              onClick={install}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E4D3B] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#173D2F]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>앱 설치</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setShowIOSGuide(true)}
              className="inline-flex min-h-[40px] items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1E4D3B] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#173D2F]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>iPhone 홈 화면 추가 방법</span>
            </button>
          )}
          <button
            type="button"
            aria-label="설치 안내 닫기"
            onClick={() => setDismissed(true)}
            className="flex h-10 w-10 items-center justify-center rounded-lg text-[#4B5E53] hover:bg-[#DDE9E1]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </section>

      {showIOSGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl border border-[#E2E6E2] bg-white p-6 shadow-xl">
            <h3 id="ios-install-title" className="text-base font-semibold text-[#141A16]">
              iPhone / iPad 홈 화면에 추가
            </h3>
            <ol className="mt-3 space-y-2 text-sm leading-relaxed text-[#4B564F]">
              <li>1. Safari 하단 툴바의 <strong>공유(↑)</strong> 버튼을 누릅니다.</li>
              <li>2. 메뉴를 아래로 내려 <strong>홈 화면에 추가</strong>를 선택합니다.</li>
              <li>3. 우측 상단 <strong>추가</strong>를 누르면 일반 앱처럼 독립 창으로 실행됩니다.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 min-h-[44px] w-full rounded-xl bg-[#1E4D3B] py-2.5 text-sm font-semibold text-white hover:bg-[#173D2F]"
            >
              확인
            </button>
          </div>
        </div>
      )}
    </>
  );
};

export const PWAInstallCard: React.FC = () => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  return (
    <div className="mt-6 space-y-3 border-t border-[#ECEFED] pt-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-sm font-semibold text-[#141A16]">
          <Smartphone className="h-4 w-4 text-[#1E4D3B]" aria-hidden="true" />
          <span>웹앱(PWA) 설치 및 오프라인 실행</span>
        </div>
        <span className="text-xs font-medium text-[#1E4D3B]">
          {isInstalled ? '설치된 앱 모드로 실행 중' : '오프라인 캐시 지원'}
        </span>
      </div>

      {isInstalled ? (
        <div className="flex items-center gap-2 text-xs text-[#4B564F]">
          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1E4D3B]" aria-hidden="true" />
          <span>이미 독립 웹앱(Standalone)으로 설치되어 실행 중입니다.</span>
        </div>
      ) : isInstallable ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs leading-relaxed text-[#525D56]">
            기기 홈 화면이나 바탕화면에 설치하면 브라우저 주소창 없이 오프라인에서도 실행됩니다.
          </p>
          <button
            type="button"
            onClick={install}
            className="inline-flex min-h-[44px] items-center gap-1.5 whitespace-nowrap rounded-xl bg-[#1E4D3B] px-4 py-2 text-xs font-semibold text-white hover:bg-[#173D2F]"
          >
            <Download className="h-4 w-4" aria-hidden="true" />
            <span>지금 웹앱으로 설치</span>
          </button>
        </div>
      ) : (
        <div className="space-y-2 text-xs leading-relaxed text-[#525D56]">
          <p>
            {isIOS
              ? 'iOS Safari에서는 하단 공유(↑) 버튼 → "홈 화면에 추가"를 눌러 앱으로 설치할 수 있습니다.'
              : '브라우저 주소창 우측의 설치 아이콘 또는 메뉴(⋮) → "앱 설치 / 홈 화면에 추가"로 설치할 수 있습니다.'}
          </p>
          <button
            type="button"
            onClick={() => setShowGuide((v) => !v)}
            className="text-xs font-semibold text-[#1E4D3B] underline underline-offset-2"
          >
            {showGuide ? '설치 방법 접기' : '기기별 설치 방법 보기'}
          </button>
          {showGuide && (
            <ul className="space-y-1 rounded-xl border border-[#E5E9E6] bg-[#F8FAF8] p-3 text-xs text-[#3F4A43]">
              <li>• Android Chrome: 우측 상단 ⋮ 메뉴 → 홈 화면에 추가 → 설치</li>
              <li>• iPhone / iPad Safari: 하단 공유(↑) 버튼 → 홈 화면에 추가</li>
              <li>• PC Chrome / Edge: 주소창 우측 설치(모니터+화살표) 아이콘 클릭</li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      className="fixed bottom-16 left-4 z-40 flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-medium text-amber-950 shadow-sm md:bottom-4"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-700" aria-hidden="true" />
      <span>오프라인 모드 — 로컬 기록은 정상 저장됩니다</span>
    </div>
  );
};
