import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Maximize,
  Minimize,
  Pause,
  RefreshCw,
  Scaling,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SignalingClient, type SocketStatus } from '../lib/signaling';
import {
  RTC_CONFIG,
  detectDeviceLabel,
  formatRoomCode,
  isPhilipsTitanOs,
  requestScreenWakeLock,
} from '../lib/webrtc';
import type { ServerMessage } from '../types/cast';
import { QrCodeBox } from './QrCodeBox';

interface TvReceiverProps {
  initialRoomCode?: string;
  onSwitchToPc: () => void;
}

type FitMode = 'contain' | 'cover';

export function TvReceiver({ initialRoomCode = '', onSwitchToPc }: TvReceiverProps) {
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('connecting');
  const [roomCode, setRoomCode] = useState<string>(initialRoomCode.replace(/\D/g, '').slice(0, 6));
  const [manualCode, setManualCode] = useState<string>('');
  const [hasSender, setHasSender] = useState<boolean>(false);
  const [isReceivingVideo, setIsReceivingVideo] = useState<boolean>(false);
  const [compatModeActive, setCompatModeActive] = useState<boolean>(false);
  const [compatFrameUrl, setCompatFrameUrl] = useState<string>('');
  const [isPausedByPc, setIsPausedByPc] = useState<boolean>(false);
  const [qualityLabel, setQualityLabel] = useState<string>('');
  const [hasRemoteAudio, setHasRemoteAudio] = useState<boolean>(false);

  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [needsSoundClick, setNeedsSoundClick] = useState<boolean>(false);
  const [fitMode, setFitMode] = useState<FitMode>('contain');
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);
  const [hudVisible, setHudVisible] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const titanOsDetected = isPhilipsTitanOs();

  const signalingRef = useRef<SignalingClient | null>(null);
  const peerRef = useRef<RTCPeerConnection | null>(null);
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const hudTimerRef = useRef<number | null>(null);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const activeCodeRef = useRef<string>(initialRoomCode.replace(/\D/g, '').slice(0, 6));

  const isCinemaOpen = isReceivingVideo || (compatModeActive && Boolean(compatFrameUrl));

  const revealHud = useCallback(() => {
    setHudVisible(true);
    if (hudTimerRef.current !== null) {
      window.clearTimeout(hudTimerRef.current);
    }
    hudTimerRef.current = window.setTimeout(() => {
      setHudVisible(false);
    }, 3400);
  }, []);

  const resetReceiverMedia = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.ontrack = null;
      peerRef.current.onicecandidate = null;
      peerRef.current.onconnectionstatechange = null;
      try {
        peerRef.current.close();
      } catch {
        // Ignore close errors
      }
      peerRef.current = null;
    }
    pendingIceRef.current = [];
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsReceivingVideo(false);
    setCompatFrameUrl('');
    setNeedsSoundClick(false);
  }, []);

  const attachRemoteStream = useCallback(
    async (stream: MediaStream) => {
      const videoEl = videoRef.current;
      if (!videoEl) return;

      const audioTracks = stream.getAudioTracks();
      setHasRemoteAudio(audioTracks.length > 0);

      videoEl.srcObject = stream;
      videoEl.muted = false;
      setIsMuted(false);

      try {
        await videoEl.play();
        setNeedsSoundClick(false);
      } catch {
        videoEl.muted = true;
        setIsMuted(true);
        setNeedsSoundClick(audioTracks.length > 0);
        await videoEl.play().catch(() => {});
      }

      setIsReceivingVideo(true);
      wakeLockRef.current = await requestScreenWakeLock();
      revealHud();
    },
    [revealHud]
  );

  const handleOffer = useCallback(
    async (sdp: RTCSessionDescriptionInit) => {
      if (peerRef.current) {
        try {
          peerRef.current.close();
        } catch {
          // Ignore close errors
        }
        peerRef.current = null;
      }
      pendingIceRef.current = [];

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peerRef.current = pc;

      const remoteStream = new MediaStream();

      pc.ontrack = (event) => {
        if (event.streams && event.streams[0]) {
          void attachRemoteStream(event.streams[0]);
        } else {
          remoteStream.addTrack(event.track);
          void attachRemoteStream(remoteStream);
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          signalingRef.current?.send({
            type: 'webrtc_ice',
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'disconnected' || pc.connectionState === 'failed') {
          setIsReceivingVideo(false);
        }
      };

      try {
        await pc.setRemoteDescription(new RTCSessionDescription(sdp));
        for (const candidate of pendingIceRef.current) {
          await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
        }
        pendingIceRef.current = [];

        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        signalingRef.current?.send({
          type: 'webrtc_answer',
          sdp: pc.localDescription,
        });
      } catch {
        setErrorMsg('Falha ao iniciar o vídeo WebRTC. Você pode ativar o Modo Compatibilidade Titan OS no PC.');
      }
    },
    [attachRemoteStream]
  );

  // Signaling lifecycle
  useEffect(() => {
    const client = new SignalingClient({
      onStatusChange: (status) => {
        setSocketStatus(status);
        if (status === 'connected') {
          client.send({
            type: 'register_tv',
            ...(activeCodeRef.current ? { roomCode: activeCodeRef.current } : {}),
            deviceLabel: detectDeviceLabel('tv'),
          });
        }
      },
      onMessage: async (msg: ServerMessage) => {
        switch (msg.type) {
          case 'error': {
            setErrorMsg(msg.message);
            return;
          }

          case 'tv_registered': {
            activeCodeRef.current = msg.roomCode;
            setRoomCode(msg.roomCode);
            setHasSender(msg.hasSender);
            setIsPausedByPc(msg.isPaused);
            setCompatModeActive(Boolean(msg.compatMode));
            setQualityLabel(msg.qualityLabel);
            setHasRemoteAudio(msg.hasAudio);
            setErrorMsg(null);
            return;
          }

          case 'sender_joined': {
            setHasSender(true);
            setErrorMsg(null);
            return;
          }

          case 'sender_disconnected': {
            setHasSender(false);
            setIsPausedByPc(false);
            setCompatModeActive(false);
            resetReceiverMedia();
            return;
          }

          case 'stream_state': {
            setIsPausedByPc(msg.isPaused);
            setCompatModeActive(Boolean(msg.compatMode));
            setQualityLabel(msg.qualityLabel);
            setHasRemoteAudio(msg.hasAudio);
            if (!msg.isStreaming) {
              resetReceiverMedia();
            }
            return;
          }

          case 'compat_frame': {
            setCompatModeActive(true);
            setCompatFrameUrl(msg.data);
            if (!wakeLockRef.current) {
              wakeLockRef.current = await requestScreenWakeLock();
            }
            return;
          }

          case 'webrtc_offer': {
            await handleOffer(msg.sdp);
            return;
          }

          case 'webrtc_ice': {
            const pc = peerRef.current;
            if (!pc || !pc.remoteDescription) {
              pendingIceRef.current.push(msg.candidate);
            } else {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
            }
            return;
          }

          default:
            return;
        }
      },
    });

    signalingRef.current = client;
    client.connect();

    return () => {
      if (hudTimerRef.current !== null) {
        window.clearTimeout(hudTimerRef.current);
      }
      if (wakeLockRef.current) {
        wakeLockRef.current.release().catch(() => {});
        wakeLockRef.current = null;
      }
      resetReceiverMedia();
      client.close();
      signalingRef.current = null;
    };
  }, [handleOffer, resetReceiverMedia]);

  const toggleMute = useCallback(() => {
    const videoEl = videoRef.current;
    if (!videoEl) return;
    const nextMuted = !isMuted;
    videoEl.muted = nextMuted;
    setIsMuted(nextMuted);
    if (!nextMuted) {
      setNeedsSoundClick(false);
      videoEl.play().catch(() => {});
    }
    revealHud();
  }, [isMuted, revealHud]);

  const toggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        const target = stageRef.current ?? document.documentElement;
        await target.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Fullscreen unsupported on some embedded TV browsers
    }
    revealHud();
  }, [revealHud]);

  const toggleFitMode = useCallback(() => {
    setFitMode((prev) => (prev === 'contain' ? 'cover' : 'contain'));
    revealHud();
  }, [revealHud]);

  useEffect(() => {
    const onFsChange = () => {
      setIsFullscreen(Boolean(document.fullscreenElement));
    };
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Philips Titan OS & Smart TV Remote Control (D-Pad, Back, Color keys & keyboard shortcuts)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (isCinemaOpen) {
        revealHud();
      }

      // Philips / LG / Samsung TV Back button keycodes (461, 10009, XF86Back, Escape)
      const isTvBack =
        e.key === 'Escape' ||
        e.key === 'XF86Back' ||
        e.keyCode === 461 ||
        e.keyCode === 10009 ||
        (!isTyping && e.key === 'Backspace');

      if (isTvBack && isCinemaOpen) {
        e.preventDefault();
        if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => {});
        } else {
          resetReceiverMedia();
        }
        return;
      }

      // TV Color button shortcuts (Red=403, Green=404, Yellow=405, Blue=406)
      if (!isTyping && isCinemaOpen) {
        if (e.key === 'f' || e.key === 'F' || e.keyCode === 403) {
          e.preventDefault();
          void toggleFullscreen();
          return;
        }
        if (e.key === 'm' || e.key === 'M' || e.keyCode === 404) {
          e.preventDefault();
          toggleMute();
          return;
        }
        if (e.key === 'a' || e.key === 'A' || e.keyCode === 405) {
          e.preventDefault();
          toggleFitMode();
          return;
        }
      }

      // D-Pad Arrow spatial focus cycling for Philips Titan OS remote control
      if (
        !isTyping &&
        (e.key === 'ArrowRight' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowUp')
      ) {
        const container = stageRef.current;
        if (!container) return;
        const focusables = Array.from(
          container.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input:not([disabled]), a[href]'
          )
        ).filter((el) => el.offsetParent !== null);

        if (focusables.length === 0) return;
        const currentIndex = focusables.indexOf(document.activeElement as HTMLElement);
        const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1;
        const nextIndex =
          currentIndex === -1
            ? 0
            : (currentIndex + step + focusables.length) % focusables.length;

        e.preventDefault();
        focusables[nextIndex].focus();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isCinemaOpen, resetReceiverMedia, revealHud, toggleFitMode, toggleFullscreen, toggleMute]);

  const handleJoinManualCode = (e: React.FormEvent) => {
    e.preventDefault();
    const digits = manualCode.replace(/\D/g, '');
    if (digits.length !== 6) {
      setErrorMsg('Digite o código de 6 dígitos exibido no PC.');
      return;
    }
    setErrorMsg(null);
    resetReceiverMedia();
    activeCodeRef.current = digits;
    signalingRef.current?.send({
      type: 'register_tv',
      roomCode: digits,
      deviceLabel: detectDeviceLabel('tv'),
    });
    setManualCode('');
  };

  const generateNewTvCode = () => {
    setErrorMsg(null);
    resetReceiverMedia();
    activeCodeRef.current = '';
    signalingRef.current?.send({
      type: 'register_tv',
      deviceLabel: detectDeviceLabel('tv'),
    });
  };

  const pcConnectUrl = roomCode
    ? `${window.location.origin}/?pc=${roomCode}`
    : window.location.origin;

  const useCompatDisplay = compatModeActive && Boolean(compatFrameUrl);

  return (
    <div ref={stageRef} className="w-full">
      {/* Full-bleed Cinema Mode when receiving video (WebRTC or Philips Titan OS Compatibility Stream) */}
      <div
        onMouseMove={isCinemaOpen ? revealHud : undefined}
        onClick={isCinemaOpen ? revealHud : undefined}
        className={
          isCinemaOpen
            ? 'fixed inset-0 z-50 flex items-center justify-center bg-black'
            : 'hidden'
        }
      >
        {/* WebRTC Video Element */}
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className={`h-full w-full ${fitMode === 'cover' ? 'object-cover' : 'object-contain'} ${
            useCompatDisplay ? 'hidden' : 'block'
          }`}
        />

        {/* Philips Titan OS Compatibility Fallback Frame Surface */}
        {useCompatDisplay && (
          <img
            src={compatFrameUrl}
            alt="Tela espelhada do PC"
            referrerPolicy="no-referrer"
            className={`h-full w-full select-none ${
              fitMode === 'cover' ? 'object-cover' : 'object-contain'
            }`}
          />
        )}

        {/* Paused notice from PC */}
        {isCinemaOpen && isPausedByPc && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/85 p-6 text-center">
            <Pause className="mb-4 h-12 w-12 text-amber-400" />
            <h2 className="text-2xl font-semibold text-white">Transmissão pausada pelo PC</h2>
            <p className="mt-2 text-sm text-slate-300">
              Aguardando o computador retomar o espelhamento da tela.
            </p>
          </div>
        )}

        {/* Prominent Unmute Button when autoplay policy muted audio */}
        {isCinemaOpen && !useCompatDisplay && needsSoundClick && !isPausedByPc && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              toggleMute();
            }}
            className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 inline-flex items-center gap-3 rounded-2xl bg-blue-600 px-7 py-4 text-base font-semibold text-white shadow-2xl transition-colors hover:bg-blue-500 focus-visible:ring-4 focus-visible:ring-white"
          >
            <Volume2 className="h-5 w-5" />
            OK / Clique para ativar o som da TV
          </button>
        )}

        {/* Auto-hiding TV HUD */}
        <div
          className={`pointer-events-none absolute inset-0 flex flex-col justify-between transition-opacity duration-200 ${
            hudVisible ? 'opacity-100' : 'opacity-0'
          }`}
        >
          {/* Top Scrim */}
          <div className="pointer-events-auto flex items-center justify-between gap-4 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-6 py-5">
            <div className="flex flex-wrap items-center gap-3 text-sm text-slate-200">
              <span className="font-display font-bold text-white">TelaCast</span>
              <span aria-hidden="true" className="text-slate-500">
                ·
              </span>
              <span className="font-mono tabular-nums">Sala {formatRoomCode(roomCode)}</span>
              {qualityLabel && (
                <>
                  <span aria-hidden="true" className="text-slate-500">
                    ·
                  </span>
                  <span className="text-slate-300">{qualityLabel}</span>
                </>
              )}
            </div>

            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                resetReceiverMedia();
              }}
              className="inline-flex items-center gap-2 rounded-lg border border-white/20 bg-black/60 px-4 py-2 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/15 focus-visible:ring-4 focus-visible:ring-blue-500 whitespace-nowrap"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Sair da tela
            </button>
          </div>

          {/* Bottom Control Scrim */}
          <div className="pointer-events-auto flex flex-wrap items-center justify-between gap-4 bg-gradient-to-t from-black/85 via-black/45 to-transparent px-6 py-5">
            <div className="flex items-center gap-2.5">
              {!useCompatDisplay && hasRemoteAudio && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleMute();
                  }}
                  className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-black/65 px-4 py-2.5 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/15 focus-visible:ring-4 focus-visible:ring-blue-500 whitespace-nowrap"
                >
                  {isMuted ? (
                    <VolumeX className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Volume2 className="h-4 w-4 text-emerald-400" />
                  )}
                  {isMuted ? 'Ativar som' : 'Som ligado'}
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  toggleFitMode();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-white/20 bg-black/65 px-4 py-2.5 text-sm font-medium text-white backdrop-blur-sm transition-colors hover:bg-white/15 focus-visible:ring-4 focus-visible:ring-blue-500 whitespace-nowrap"
              >
                <Scaling className="h-4 w-4" />
                {fitMode === 'contain' ? 'Ajustar tela' : 'Preencher tela'}
              </button>
            </div>

            <div className="flex items-center gap-3">
              <span className="hidden text-xs text-slate-300 sm:inline">
                Controle TV: Setas + OK · Voltar para sair
              </span>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void toggleFullscreen();
                }}
                className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:ring-4 focus-visible:ring-white whitespace-nowrap"
              >
                {isFullscreen ? (
                  <Minimize className="h-4 w-4" />
                ) : (
                  <Maximize className="h-4 w-4" />
                )}
                {isFullscreen ? 'Sair de tela cheia' : 'Tela cheia'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* TV Waiting / Pairing Screen (10-foot legible + Philips Titan OS remote ready) */}
      {!isCinemaOpen && (
        <section className="mx-auto w-full max-w-[1320px] px-5 pt-10 pb-16 sm:px-8">
          <div className="rounded-2xl border border-slate-800 bg-[#111622] p-6 sm:p-10">
            <div className="grid grid-cols-1 gap-10 lg:grid-cols-12 lg:items-center">
              {/* Primary 10-foot TV Pairing Code */}
              <div className="lg:col-span-7">
                <div className="flex flex-wrap items-center gap-2.5 text-sm text-slate-400">
                  <Tv className="h-4 w-4 text-blue-400" />
                  <span>{titanOsDetected ? 'Philips Titan OS' : 'Modo Receptor TV'}</span>
                  <span aria-hidden="true" className="text-slate-600">
                    ·
                  </span>
                  <span className={hasSender ? 'text-emerald-400' : 'text-slate-300'}>
                    {hasSender
                      ? 'PC conectado · aguardando iniciar tela'
                      : socketStatus === 'connected'
                        ? 'Aguardando PC conectar'
                        : 'Conectando ao servidor...'}
                  </span>
                </div>

                <h1 className="mt-4 text-3xl font-bold tracking-tight text-white sm:text-4xl">
                  Digite este código no seu PC
                </h1>
                <p className="mt-2.5 max-w-xl text-base text-slate-400">
                  Não precisa digitar nada no controle da TV. No computador, abra o TelaCast em{' '}
                  <strong className="font-medium text-slate-200">Transmitir PC</strong>, selecione{' '}
                  <strong className="font-medium text-slate-200">Código da TV</strong> e digite os 6 números abaixo.
                </p>

                {/* Giant couch-readable 6-digit code */}
                <div className="mt-7 flex flex-wrap items-center gap-5">
                  <div className="rounded-2xl border border-slate-700/80 bg-[#0B0E14] px-7 py-5 font-mono text-5xl font-bold tracking-[0.18em] tabular-nums text-white sm:text-6xl">
                    {roomCode ? formatRoomCode(roomCode) : '--- ---'}
                  </div>

                  <div className="flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={() => void toggleFullscreen()}
                      className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:ring-4 focus-visible:ring-white whitespace-nowrap"
                    >
                      <Maximize className="h-4 w-4" />
                      Deixar TV em tela cheia
                    </button>
                    <button
                      type="button"
                      onClick={generateNewTvCode}
                      className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-[#182032] px-4 py-2.5 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800 focus-visible:ring-4 focus-visible:ring-blue-500 whitespace-nowrap"
                    >
                      <RefreshCw className="h-4 w-4" />
                      Gerar outro código
                    </button>
                  </div>
                </div>

                <p className="mt-5 text-xs text-slate-500">
                  Endereço curto para favoritos da TV Philips / Smart TV:{' '}
                  <span className="font-mono text-slate-300">{window.location.host}/tv</span>
                </p>

                {errorMsg && (
                  <p role="alert" className="mt-4 text-sm text-red-300">
                    {errorMsg}
                  </p>
                )}
              </div>

              {/* Right Column: QR Code + Optional Manual PC Code Entry */}
              <div className="space-y-6 border-t border-slate-800/80 pt-8 lg:col-span-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-10">
                <div className="flex items-center gap-5">
                  <QrCodeBox
                    value={pcConnectUrl}
                    size={128}
                    label="QR Code para abrir o transmissor no PC"
                  />
                  <div>
                    <h2 className="text-base font-semibold text-slate-100">
                      Link rápido para o PC
                    </h2>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                      Escaneie ou abra o endereço abaixo no computador para entrar com o código desta TV já preenchido.
                    </p>
                    <p className="mt-2 break-all font-mono text-xs text-slate-300">
                      {window.location.host}/?pc={roomCode || '......'}
                    </p>
                  </div>
                </div>

                <div className="border-t border-slate-800/80 pt-6">
                  <h3 className="text-sm font-semibold text-slate-200">
                    Já tem um código criado no PC?
                  </h3>
                  <form onSubmit={handleJoinManualCode} className="mt-3 flex gap-2.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={7}
                      value={formatRoomCode(manualCode)}
                      onChange={(e) =>
                        setManualCode(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="000 000"
                      className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-[#0B0E14] px-4 py-2.5 text-center font-mono text-lg font-semibold tracking-widest tabular-nums text-white placeholder:text-slate-600 focus:border-blue-500"
                    />
                    <button
                      type="submit"
                      className="rounded-xl border border-slate-700 bg-[#182032] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-slate-800 focus-visible:ring-4 focus-visible:ring-blue-500 whitespace-nowrap shrink-0"
                    >
                      Conectar
                    </button>
                  </form>
                </div>

                <div className="pt-1">
                  <button
                    type="button"
                    onClick={onSwitchToPc}
                    className="text-xs font-medium text-slate-400 underline underline-offset-4 hover:text-slate-200"
                  >
                    Estou no computador — ir para Transmitir PC
                  </button>
                </div>
              </div>
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
