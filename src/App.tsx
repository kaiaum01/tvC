import { useCallback, useRef, useState } from 'react';
import { GuideSection } from './components/GuideSection';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PcTransmitter } from './components/PcTransmitter';
import { ProgramsDownload } from './components/ProgramsDownload';
import { TvReceiver } from './components/TvReceiver';
import { usePWAInstall } from './hooks/usePWAInstall';
import type { AppMode } from './types/cast';

function getInitialRouteState(): {
  mode: AppMode;
  tvCode: string;
  pcPrefillCode: string;
} {
  const pathname = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const tvParam = (params.get('tv') || '').replace(/\D/g, '').slice(0, 6);
  const pcParam = (params.get('pc') || '').replace(/\D/g, '').slice(0, 6);
  const modeParam = params.get('mode');

  if (pathname === '/tv' || tvParam || modeParam === 'tv') {
    return { mode: 'tv', tvCode: tvParam, pcPrefillCode: '' };
  }
  if (modeParam === 'apps') {
    return { mode: 'apps', tvCode: '', pcPrefillCode: '' };
  }
  return { mode: 'pc', tvCode: '', pcPrefillCode: pcParam };
}

export default function App() {
  const initial = getInitialRouteState();
  const [mode, setMode] = useState<AppMode>(initial.mode);
  const [tvInitialCode, setTvInitialCode] = useState<string>(initial.tvCode);
  const [pcPrefillCode] = useState<string>(initial.pcPrefillCode);
  const [isPcLive, setIsPcLive] = useState<boolean>(false);
  const { isInstallable, install } = usePWAInstall();

  const pcPrimaryActionRef = useRef<(() => void) | null>(null);

  const registerPrimaryAction = useCallback(
    (handler: (() => void) | null, isLive: boolean) => {
      pcPrimaryActionRef.current = handler;
      setIsPcLive(isLive);
    },
    []
  );

  const switchMode = useCallback((nextMode: AppMode) => {
    setMode(nextMode);
    if (nextMode === 'pc') {
      setTvInitialCode('');
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('tv');
    url.searchParams.delete('pc');
    url.searchParams.delete('mode');
    if (nextMode === 'tv') {
      url.pathname = '/tv';
    } else if (nextMode === 'apps') {
      url.pathname = '/';
      url.searchParams.set('mode', 'apps');
    } else {
      url.pathname = '/';
    }
    window.history.replaceState({}, '', url.toString());
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  const scrollToSection = useCallback((id: string) => {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, []);

  const handleHeaderCta = () => {
    if (mode === 'pc') {
      pcPrimaryActionRef.current?.();
    } else if (mode === 'apps' && isInstallable) {
      void install();
    } else {
      switchMode('pc');
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-[#0B0E14] text-[#F1F5F9]">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-[#0B0E14]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 w-full max-w-[1320px] items-center justify-between gap-8 px-5 sm:px-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => switchMode('pc')}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            TelaCast
          </button>

          {/* Zone 2: 4 concise single-line text links */}
          <nav className="hidden items-center gap-7 text-sm font-medium md:flex">
            <button
              type="button"
              onClick={() => switchMode('pc')}
              className={`cursor-pointer border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'pc'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Transmitir PC
            </button>
            <button
              type="button"
              onClick={() => switchMode('tv')}
              className={`cursor-pointer border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'tv'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Modo TV
            </button>
            <button
              type="button"
              onClick={() => switchMode('apps')}
              className={`cursor-pointer border-b-2 py-1 transition-colors whitespace-nowrap shrink-0 ${
                mode === 'apps'
                  ? 'border-blue-500 text-white'
                  : 'border-transparent text-slate-400 hover:text-slate-100'
              }`}
            >
              Baixar Apps
            </button>
            <button
              type="button"
              onClick={() => scrollToSection('como-conectar')}
              className="cursor-pointer border-b-2 border-transparent py-1 text-slate-400 transition-colors hover:text-slate-100 whitespace-nowrap shrink-0"
            >
              Como conectar
            </button>
          </nav>

          {/* Zone 3: 1 primary CTA */}
          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={handleHeaderCta}
              className={`rounded-xl px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                mode === 'pc' && isPcLive
                  ? 'bg-red-600 text-white hover:bg-red-500'
                  : 'bg-blue-600 text-white hover:bg-blue-500'
              }`}
            >
              {mode === 'pc'
                ? isPcLive
                  ? 'Encerrar tela'
                  : 'Espelhar agora'
                : mode === 'apps' && isInstallable
                  ? 'Instalar agora'
                  : 'Transmitir PC'}
            </button>
          </div>
        </div>
      </header>

      {/* Mobile mode switcher bar (below header, only on narrow viewports) */}
      <div className="border-b border-slate-800/80 bg-[#0D111B] px-5 py-2.5 md:hidden">
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-[#0B0E14] p-1">
          <button
            type="button"
            onClick={() => switchMode('pc')}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'pc' ? 'bg-[#1B2336] text-white' : 'text-slate-400'
            }`}
          >
            PC
          </button>
          <button
            type="button"
            onClick={() => switchMode('tv')}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'tv' ? 'bg-[#1B2336] text-white' : 'text-slate-400'
            }`}
          >
            Modo TV
          </button>
          <button
            type="button"
            onClick={() => switchMode('apps')}
            className={`rounded-lg py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              mode === 'apps' ? 'bg-[#1B2336] text-white' : 'text-slate-400'
            }`}
          >
            Baixar Apps
          </button>
        </div>
      </div>

      {/* Active Workspace */}
      <main className="flex-1">
        {mode === 'pc' && (
          <PcTransmitter
            initialTvCode={pcPrefillCode}
            registerPrimaryAction={registerPrimaryAction}
          />
        )}
        {mode === 'tv' && (
          <TvReceiver
            initialRoomCode={tvInitialCode}
            onSwitchToPc={() => switchMode('pc')}
          />
        )}
        {mode === 'apps' && <ProgramsDownload />}

        <GuideSection />
      </main>

      <OfflineIndicator />

      <footer className="border-t border-slate-800/80 py-6">
        <div className="mx-auto flex w-full max-w-[1320px] flex-wrap items-center justify-between gap-4 px-5 text-xs text-slate-500 sm:px-8">
          <span>TelaCast · Programas para PC e Smart TV</span>
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => switchMode('pc')}
              className="hover:text-slate-300 transition-colors"
            >
              Transmitir PC
            </button>
            <button
              type="button"
              onClick={() => switchMode('tv')}
              className="hover:text-slate-300 transition-colors"
            >
              Modo TV
            </button>
            <button
              type="button"
              onClick={() => switchMode('apps')}
              className="hover:text-slate-300 transition-colors"
            >
              Baixar Apps
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
