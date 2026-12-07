import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Monitor,
  MonitorUp,
  Pause,
  Play,
  RefreshCw,
  Square,
  Tv,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { SignalingClient, type SocketStatus } from '../lib/signaling';
import {
  QUALITY_PRESETS,
  RTC_CONFIG,
  applyBitrateToPeer,
  applyPresetToTrack,
  detectDeviceLabel,
  formatRoomCode,
  prioritizeH264Codec,
  readOutboundStats,
  requestScreenWakeLock,
  type StatsSnapshot,
} from '../lib/webrtc';
import type {
  ConnectedReceiver,
  QualityPresetId,
  ServerMessage,
  StreamStats,
} from '../types/cast';
import { QrCodeBox } from './QrCodeBox';

interface PcTransmitterProps {
  initialTvCode?: string;
  registerPrimaryAction?: (handler: (() => void) | null, isLive: boolean) => void;
}

type PairingTab = 'pc-code' | 'tv-code';

export function PcTransmitter({ initialTvCode = '', registerPrimaryAction }: PcTransmitterProps) {
  const [socketStatus, setSocketStatus] = useState<SocketStatus>('connecting');
  const [roomCode, setRoomCode] = useState<string>('');
  const [pairingTab, setPairingTab] = useState<PairingTab>(
    initialTvCode ? 'tv-code' : 'pc-code'
  );
  const [tvCodeInput, setTvCodeInput] = useState<string>(initialTvCode.replace(/\D/g, '').slice(0, 6));
  const [qualityId, setQualityId] = useState<QualityPresetId>('1080p60');
  const [shareAudio, setShareAudio] = useState<boolean>(true);
  const [compatMode, setCompatMode] = useState<boolean>(false);

  const [isStreaming, setIsStreaming] = useState<boolean>(false);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isAudioMuted, setIsAudioMuted] = useState<boolean>(false);
  const [hasAudioTrack, setHasAudioTrack] = useState<boolean>(false);
  const [receivers, setReceivers] = useState<ConnectedReceiver[]>([]);
  const [stats, setStats] = useState<StreamStats | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null);

  const signalingRef = useRef<SignalingClient | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const videoPreviewRef = useRef<HTMLVideoElement | null>(null);
  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const statsSnapshotRef = useRef<StatsSnapshot | null>(null);

  // Refs synced with latest state for WebSocket callbacks
  const roomCodeRef = useRef<string>('');
  const isStreamingRef = useRef<boolean>(false);
  const isPausedRef = useRef<boolean>(false);
  const qualityIdRef = useRef<QualityPresetId>(qualityId);
  const hasAudioTrackRef = useRef<boolean>(false);
  const compatModeRef = useRef<boolean>(false);
  const receiversRef = useRef<ConnectedReceiver[]>([]);

  qualityIdRef.current = qualityId;
  isStreamingRef.current = isStreaming;
  isPausedRef.current = isPaused;
  hasAudioTrackRef.current = hasAudioTrack;
  compatModeRef.current = compatMode;
  receiversRef.current = receivers;

  const syncStreamStateToServer = useCallback(
    (
      streaming: boolean,
      paused: boolean,
      audioAvailable: boolean,
      presetId: QualityPresetId,
      compat = compatModeRef.current
    ) => {
      signalingRef.current?.send({
        type: 'stream_state',
        isStreaming: streaming,
        isPaused: paused,
        compatMode: compat,
        hasAudio: audioAvailable,
        qualityLabel: compat
          ? 'Titan OS · Compatibilidade'
          : QUALITY_PRESETS[presetId].shortLabel,
      });
    },
    []
  );

  const closePeer = useCallback((receiverId: string) => {
    const pc = peersRef.current.get(receiverId);
    if (pc) {
      pc.onicecandidate = null;
      pc.onconnectionstatechange = null;
      try {
        pc.close();
      } catch {
        // Ignore close errors
      }
      peersRef.current.delete(receiverId);
    }
    pendingIceRef.current.delete(receiverId);
  }, []);

  const closeAllPeers = useCallback(() => {
    for (const id of Array.from(peersRef.current.keys())) {
      closePeer(id);
    }
    statsSnapshotRef.current = null;
    setStats(null);
  }, [closePeer]);

  const initiatePeerOffer = useCallback(
    async (receiverId: string) => {
      const stream = localStreamRef.current;
      if (!stream) return;

      closePeer(receiverId);

      const pc = new RTCPeerConnection(RTC_CONFIG);
      peersRef.current.set(receiverId, pc);

      for (const track of stream.getTracks()) {
        pc.addTrack(track, stream);
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          signalingRef.current?.send({
            type: 'webrtc_ice',
            targetId: receiverId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        setReceivers((prev) =>
          prev.map((r) => (r.id === receiverId ? { ...r, connectionState: state } : r))
        );
        if (state === 'failed') {
          closePeer(receiverId);
        }
      };

      try {
        prioritizeH264Codec(pc);
        await applyBitrateToPeer(pc, QUALITY_PRESETS[qualityIdRef.current]);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        signalingRef.current?.send({
          type: 'webrtc_offer',
          targetId: receiverId,
          sdp: pc.localDescription,
        });
      } catch {
        setErrorMsg('Não foi possível negociar o vídeo com a TV. Tente novamente.');
      }
    },
    [closePeer]
  );

  const stopCasting = useCallback(() => {
    if (localStreamRef.current) {
      for (const track of localStreamRef.current.getTracks()) {
        track.onended = null;
        track.stop();
      }
      localStreamRef.current = null;
    }

    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = null;
    }

    closeAllPeers();

    if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }

    setIsStreaming(false);
    setIsPaused(false);
    setIsAudioMuted(false);
    setHasAudioTrack(false);
    setReceivers((prev) => prev.map((r) => ({ ...r, connectionState: 'connecting' })));

    syncStreamStateToServer(false, false, false, qualityIdRef.current);
  }, [closeAllPeers, syncStreamStateToServer]);

  const startCasting = useCallback(
    async (explicitCode?: string) => {
      setErrorMsg(null);

      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
        setErrorMsg(
          'Seu navegador não suporta captura de tela aqui. Abra o TelaCast diretamente no Chrome, Edge ou Firefox no PC.'
        );
        return;
      }

      const targetCode = explicitCode ? explicitCode.replace(/\D/g, '') : '';
      if (targetCode && targetCode.length !== 6) {
        setErrorMsg('Digite os 6 dígitos exibidos na tela da sua TV.');
        return;
      }

      const preset = QUALITY_PRESETS[qualityIdRef.current];

      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getDisplayMedia({
          video: {
            width: { ideal: preset.width, max: preset.width },
            height: { ideal: preset.height, max: preset.height },
            frameRate: { ideal: preset.frameRate, max: preset.frameRate },
          },
          audio: shareAudio
            ? {
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
              }
            : false,
        });
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError') {
          setErrorMsg('Captura de tela cancelada. Clique novamente quando quiser escolher a tela.');
        } else {
          setErrorMsg('Não foi possível capturar a tela. Verifique as permissões do navegador.');
        }
        return;
      }

      // Stop any previous capture cleanly
      if (localStreamRef.current) {
        for (const t of localStreamRef.current.getTracks()) {
          t.onended = null;
          t.stop();
        }
      }

      const videoTrack = stream.getVideoTracks()[0];
      const audioTrack = stream.getAudioTracks()[0] ?? null;

      if (videoTrack) {
        await applyPresetToTrack(videoTrack, preset);
        videoTrack.onended = () => {
          stopCasting();
        };
      }

      localStreamRef.current = stream;
      if (videoPreviewRef.current) {
        videoPreviewRef.current.srcObject = stream;
        videoPreviewRef.current.play().catch(() => {});
      }

      const audioPresent = Boolean(audioTrack);
      setIsStreaming(true);
      setIsPaused(false);
      setIsAudioMuted(false);
      setHasAudioTrack(audioPresent);

      isStreamingRef.current = true;
      isPausedRef.current = false;
      hasAudioTrackRef.current = audioPresent;

      wakeLockRef.current = await requestScreenWakeLock();

      if (targetCode && targetCode !== roomCodeRef.current) {
        // Connect to the TV's room code first; sender_registered will initiate offers
        closeAllPeers();
        setReceivers([]);
        signalingRef.current?.send({
          type: 'register_sender',
          roomCode: targetCode,
          deviceLabel: detectDeviceLabel('pc'),
        });
      } else {
        syncStreamStateToServer(true, false, audioPresent, qualityIdRef.current);
        for (const r of receiversRef.current) {
          void initiatePeerOffer(r.id);
        }
      }
    },
    [closeAllPeers, initiatePeerOffer, shareAudio, stopCasting, syncStreamStateToServer]
  );

  const switchScreen = useCallback(async () => {
    if (!isStreamingRef.current || !localStreamRef.current) return;
    setErrorMsg(null);
    const preset = QUALITY_PRESETS[qualityIdRef.current];

    let nextStream: MediaStream;
    try {
      nextStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: preset.width, max: preset.width },
          height: { ideal: preset.height, max: preset.height },
          frameRate: { ideal: preset.frameRate, max: preset.frameRate },
        },
        audio: shareAudio
          ? {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            }
          : false,
      });
    } catch {
      return;
    }

    const oldStream = localStreamRef.current;
    const newVideoTrack = nextStream.getVideoTracks()[0];
    const newAudioTrack = nextStream.getAudioTracks()[0] ?? null;

    if (newVideoTrack) {
      await applyPresetToTrack(newVideoTrack, preset);
      newVideoTrack.enabled = !isPausedRef.current;
      newVideoTrack.onended = () => stopCasting();
    }
    if (newAudioTrack) {
      newAudioTrack.enabled = !isAudioMuted;
    }

    // Replace tracks on all existing peers seamlessly
    for (const [receiverId, pc] of peersRef.current.entries()) {
      const videoSender = pc.getSenders().find((s) => s.track?.kind === 'video');
      const audioSender = pc.getSenders().find((s) => s.track?.kind === 'audio');
      let needsRenegotiation = false;

      if (videoSender && newVideoTrack) {
        await videoSender.replaceTrack(newVideoTrack);
      } else if (newVideoTrack) {
        needsRenegotiation = true;
      }

      if (audioSender && newAudioTrack) {
        await audioSender.replaceTrack(newAudioTrack);
      } else if (Boolean(audioSender) !== Boolean(newAudioTrack)) {
        needsRenegotiation = true;
      }

      if (needsRenegotiation) {
        localStreamRef.current = nextStream;
        await initiatePeerOffer(receiverId);
      }
    }

    for (const track of oldStream.getTracks()) {
      track.onended = null;
      track.stop();
    }

    localStreamRef.current = nextStream;
    if (videoPreviewRef.current) {
      videoPreviewRef.current.srcObject = nextStream;
      videoPreviewRef.current.play().catch(() => {});
    }

    const audioAvailable = Boolean(newAudioTrack);
    setHasAudioTrack(audioAvailable);
    syncStreamStateToServer(true, isPausedRef.current, audioAvailable, qualityIdRef.current);
  }, [initiatePeerOffer, isAudioMuted, shareAudio, stopCasting, syncStreamStateToServer]);

  const togglePause = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextPaused = !isPausedRef.current;
    for (const track of stream.getVideoTracks()) {
      track.enabled = !nextPaused;
    }
    setIsPaused(nextPaused);
    syncStreamStateToServer(true, nextPaused, hasAudioTrackRef.current, qualityIdRef.current);
  }, [syncStreamStateToServer]);

  const toggleAudioMute = useCallback(() => {
    const stream = localStreamRef.current;
    if (!stream) return;
    const nextMuted = !isAudioMuted;
    for (const track of stream.getAudioTracks()) {
      track.enabled = !nextMuted;
    }
    setIsAudioMuted(nextMuted);
  }, [isAudioMuted]);

  const handleQualityChange = useCallback(
    async (nextId: QualityPresetId) => {
      setQualityId(nextId);
      qualityIdRef.current = nextId;
      const preset = QUALITY_PRESETS[nextId];

      if (localStreamRef.current) {
        const videoTrack = localStreamRef.current.getVideoTracks()[0];
        if (videoTrack) {
          await applyPresetToTrack(videoTrack, preset);
        }
        for (const pc of peersRef.current.values()) {
          await applyBitrateToPeer(pc, preset);
        }
        syncStreamStateToServer(true, isPausedRef.current, hasAudioTrackRef.current, nextId);
      }
    },
    [syncStreamStateToServer]
  );

  const handleConnectToTvCode = useCallback(
    (e: React.FormEvent) => {
      e.preventDefault();
      const digits = tvCodeInput.replace(/\D/g, '');
      if (digits.length !== 6) {
        setErrorMsg('Digite todos os 6 dígitos exibidos na tela da TV.');
        return;
      }
      setErrorMsg(null);
      if (isStreamingRef.current) {
        closeAllPeers();
        setReceivers([]);
        signalingRef.current?.send({
          type: 'register_sender',
          roomCode: digits,
          deviceLabel: detectDeviceLabel('pc'),
        });
      } else {
        void startCasting(digits);
      }
    },
    [closeAllPeers, startCasting, tvCodeInput]
  );

  const regeneratePcRoom = useCallback(() => {
    setErrorMsg(null);
    closeAllPeers();
    setReceivers([]);
    signalingRef.current?.send({
      type: 'register_sender',
      deviceLabel: detectDeviceLabel('pc'),
    });
  }, [closeAllPeers]);

  // Register primary CTA in top header
  useEffect(() => {
    if (!registerPrimaryAction) return;
    registerPrimaryAction(() => {
      if (isStreamingRef.current) {
        stopCasting();
      } else if (pairingTab === 'tv-code' && tvCodeInput.replace(/\D/g, '').length === 6) {
        void startCasting(tvCodeInput);
      } else {
        void startCasting();
      }
    }, isStreaming);

    return () => {
      registerPrimaryAction(null, false);
    };
  }, [isStreaming, pairingTab, registerPrimaryAction, startCasting, stopCasting, tvCodeInput]);

  // Signaling lifecycle
  useEffect(() => {
    const client = new SignalingClient({
      onStatusChange: (status) => {
        setSocketStatus(status);
        if (status === 'connected') {
          const desiredCode =
            roomCodeRef.current ||
            (initialTvCode && /^\d{6}$/.test(initialTvCode) ? initialTvCode : '');
          client.send({
            type: 'register_sender',
            ...(desiredCode ? { roomCode: desiredCode } : {}),
            deviceLabel: detectDeviceLabel('pc'),
          });
        }
      },
      onMessage: async (msg: ServerMessage) => {
        switch (msg.type) {
          case 'error': {
            setErrorMsg(msg.message);
            return;
          }

          case 'sender_registered': {
            roomCodeRef.current = msg.roomCode;
            setRoomCode(msg.roomCode);
            setErrorMsg(null);

            const initialReceivers: ConnectedReceiver[] = msg.receivers.map((r) => ({
              id: r.receiverId,
              label: r.deviceLabel,
              connectionState: 'connecting',
            }));
            setReceivers(initialReceivers);

            if (isStreamingRef.current && localStreamRef.current) {
              syncStreamStateToServer(
                true,
                isPausedRef.current,
                hasAudioTrackRef.current,
                qualityIdRef.current
              );
              for (const r of msg.receivers) {
                await initiatePeerOffer(r.receiverId);
              }
            }
            return;
          }

          case 'receiver_joined': {
            setReceivers((prev) => {
              if (prev.some((r) => r.id === msg.receiverId)) return prev;
              return [
                ...prev,
                {
                  id: msg.receiverId,
                  label: msg.deviceLabel,
                  connectionState: 'connecting',
                },
              ];
            });
            if (isStreamingRef.current && localStreamRef.current) {
              syncStreamStateToServer(
                true,
                isPausedRef.current,
                hasAudioTrackRef.current,
                qualityIdRef.current
              );
              await initiatePeerOffer(msg.receiverId);
            }
            return;
          }

          case 'receiver_left': {
            closePeer(msg.receiverId);
            setReceivers((prev) => prev.filter((r) => r.id !== msg.receiverId));
            return;
          }

          case 'webrtc_answer': {
            const pc = peersRef.current.get(msg.receiverId);
            if (!pc) return;
            try {
              await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
              const queued = pendingIceRef.current.get(msg.receiverId) ?? [];
              for (const candidate of queued) {
                await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
              }
              pendingIceRef.current.delete(msg.receiverId);
            } catch {
              // Ignore stale answer
            }
            return;
          }

          case 'webrtc_ice': {
            const pc = peersRef.current.get(msg.fromId);
            if (!pc) return;
            if (pc.remoteDescription) {
              await pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => {});
            } else {
              const queue = pendingIceRef.current.get(msg.fromId) ?? [];
              queue.push(msg.candidate);
              pendingIceRef.current.set(msg.fromId, queue);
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
      stopCasting();
      client.close();
      signalingRef.current = null;
    };
  }, [closePeer, initialTvCode, initiatePeerOffer, stopCasting, syncStreamStateToServer]);

  // Poll real WebRTC outbound stats only while actively streaming to at least 1 connected TV
  useEffect(() => {
    if (!isStreaming) {
      setStats(null);
      statsSnapshotRef.current = null;
      return;
    }

    const timer = window.setInterval(async () => {
      const activePeer = Array.from(peersRef.current.values()).find(
        (pc) => pc.connectionState === 'connected'
      );
      if (!activePeer) {
        setStats(null);
        return;
      }
      const { stats: nextStats, nextSnapshot } = await readOutboundStats(
        activePeer,
        statsSnapshotRef.current
      );
      statsSnapshotRef.current = nextSnapshot;
      if (nextStats) {
        setStats(nextStats);
      }
    }, 2000);

    return () => window.clearInterval(timer);
  }, [isStreaming]);

  // Philips Titan OS Compatibility Frame Engine (WebSocket JPEG relay when WebRTC is blocked)
  useEffect(() => {
    if (!isStreaming || !compatMode || isPaused) return;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const timer = window.setInterval(() => {
      if (receiversRef.current.length === 0) return;
      const video = videoPreviewRef.current;
      if (!video || video.readyState < 2 || video.videoWidth === 0) return;

      const maxWidth = 1152;
      const scale = Math.min(1, maxWidth / video.videoWidth);
      const targetW = Math.max(320, Math.round(video.videoWidth * scale));
      const targetH = Math.max(180, Math.round(video.videoHeight * scale));

      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.drawImage(video, 0, 0, targetW, targetH);
      let frame = canvas.toDataURL('image/jpeg', 0.62);
      if (frame.length > 210_000) {
        frame = canvas.toDataURL('image/jpeg', 0.45);
      }
      if (frame.length <= 215_000) {
        signalingRef.current?.send({
          type: 'compat_frame',
          data: frame,
        });
      }
    }, 66); // ~15 fps smooth fallback

    return () => window.clearInterval(timer);
  }, [compatMode, isPaused, isStreaming]);

  const handleToggleCompatMode = useCallback(
    (enabled: boolean) => {
      setCompatMode(enabled);
      compatModeRef.current = enabled;
      if (isStreamingRef.current) {
        syncStreamStateToServer(
          true,
          isPausedRef.current,
          hasAudioTrackRef.current,
          qualityIdRef.current,
          enabled
        );
      }
    },
    [syncStreamStateToServer]
  );

  const tvUrl = roomCode ? `${window.location.origin}/tv?tv=${roomCode}` : `${window.location.origin}/tv`;

  const copyText = useCallback(async (text: string, key: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  }, []);

  const connectedTvCount = receivers.filter((r) => r.connectionState === 'connected').length;

  return (
    <section className="mx-auto w-full max-w-[1320px] px-5 pt-8 pb-16 sm:px-8">
      {/* Compact studio header above workspace */}
      <div className="mb-8 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <h1 className="text-3xl font-bold tracking-tight text-slate-50 sm:text-4xl">
            Espelhe a tela do PC na sua TV
          </h1>
          <p className="mt-2 max-w-2xl text-base text-slate-400">
            Transmita vídeo em alta definição e som do computador direto para o navegador da sua Smart TV, sem cabos e sem instalar programas.
          </p>
        </div>

        {/* Clean unboxed live connection state */}
        <div className="flex items-center gap-3 text-sm text-slate-400 shrink-0">
          {isStreaming ? (
            <span className="inline-flex items-center gap-2 font-medium text-emerald-400">
              <span className="h-2 w-2 rounded-full bg-emerald-400" aria-hidden="true" />
              {isPaused ? 'Transmissão pausada' : 'Transmitindo ao vivo'}
            </span>
          ) : (
            <span>
              {socketStatus === 'connected'
                ? 'Pronto para transmitir'
                : socketStatus === 'reconnecting'
                  ? 'Reconectando ao servidor...'
                  : 'Conectando ao servidor...'}
            </span>
          )}
          {roomCode && (
            <>
              <span aria-hidden="true" className="text-slate-600">
                ·
              </span>
              <span className="font-mono tabular-nums text-slate-300">
                Sala {formatRoomCode(roomCode)}
              </span>
            </>
          )}
        </div>
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="mb-6 flex items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
        >
          <span>{errorMsg}</span>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-xs font-medium text-red-200 underline underline-offset-2 hover:text-white shrink-0"
          >
            Fechar
          </button>
        </div>
      )}

      {/* Main 2-column studio layout: Dominant Left Monitor + Right Control Panel */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        {/* Left Stage: 16:9 Live Preview Monitor */}
        <div className="lg:col-span-7 xl:col-span-8">
          <div className="overflow-hidden rounded-2xl border border-slate-800 bg-[#111622]">
            <div className="relative aspect-video w-full bg-[#07090E]">
              <video
                ref={videoPreviewRef}
                autoPlay
                muted
                playsInline
                className={`h-full w-full object-contain transition-opacity duration-200 ${
                  isStreaming && !isPaused ? 'opacity-100' : 'opacity-0'
                }`}
              />

              {/* Standby overlay when not streaming */}
              {!isStreaming && (
                <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center">
                  <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-slate-800 bg-[#141A29] text-blue-400">
                    <MonitorUp className="h-7 w-7" />
                  </div>
                  <h2 className="text-xl font-semibold text-slate-100 sm:text-2xl">
                    Nenhuma tela selecionada
                  </h2>
                  <p className="mt-2 max-w-md text-sm text-slate-400">
                    Escolha transmitir a tela inteira, uma janela específica ou uma aba com áudio para sua Smart TV.
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      pairingTab === 'tv-code' && tvCodeInput.replace(/\D/g, '').length === 6
                        ? void startCasting(tvCodeInput)
                        : void startCasting()
                    }
                    className="mt-6 inline-flex items-center gap-2.5 rounded-xl bg-blue-600 px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 active:bg-blue-700 whitespace-nowrap"
                  >
                    <Monitor className="h-4 w-4" />
                    Escolher tela e espelhar
                  </button>
                </div>
              )}

              {/* Paused overlay */}
              {isStreaming && isPaused && (
                <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B0E14]/90 p-6 text-center">
                  <Pause className="mb-3 h-10 w-10 text-amber-400" />
                  <p className="text-lg font-semibold text-slate-100">Transmissão pausada</p>
                  <p className="mt-1 text-sm text-slate-400">
                    A tela da TV está oculta até você retomar o espelhamento.
                  </p>
                  <button
                    type="button"
                    onClick={togglePause}
                    className="mt-5 inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500"
                  >
                    <Play className="h-4 w-4" />
                    Retomar tela
                  </button>
                </div>
              )}
            </div>

            {/* Monitor Control Strip */}
            <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-800/80 px-5 py-4">
              <div className="flex flex-wrap items-center gap-2.5">
                {isStreaming ? (
                  <>
                    <button
                      type="button"
                      onClick={togglePause}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#182032] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      {isPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
                      {isPaused ? 'Retomar' : 'Pausar'}
                    </button>

                    <button
                      type="button"
                      onClick={() => void switchScreen()}
                      className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#182032] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-800 whitespace-nowrap"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Trocar tela
                    </button>

                    {hasAudioTrack && (
                      <button
                        type="button"
                        onClick={toggleAudioMute}
                        className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-[#182032] px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-800 whitespace-nowrap"
                      >
                        {isAudioMuted ? (
                          <VolumeX className="h-3.5 w-3.5 text-amber-400" />
                        ) : (
                          <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                        )}
                        {isAudioMuted ? 'Som mutado' : 'Som ativo'}
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={stopCasting}
                      className="inline-flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/25 whitespace-nowrap"
                    >
                      <Square className="h-3.5 w-3.5 fill-current" />
                      Encerrar
                    </button>
                  </>
                ) : (
                  <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-slate-300 select-none">
                    <input
                      type="checkbox"
                      checked={shareAudio}
                      onChange={(e) => setShareAudio(e.target.checked)}
                      className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-blue-600"
                    />
                    <span>Incluir áudio do PC ou da aba</span>
                  </label>
                )}
              </div>

              {/* Real WebRTC stats only shown when actively connected to a TV */}
              <div className="flex items-center gap-2.5 text-xs font-mono tabular-nums text-slate-400">
                {stats && stats.width > 0 ? (
                  <>
                    <span>
                      {stats.width}×{stats.height}
                    </span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span>{stats.fps} fps</span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span>
                      {stats.bitrateKbps >= 1000
                        ? `${(stats.bitrateKbps / 1000).toFixed(1)} Mbps`
                        : `${stats.bitrateKbps} kbps`}
                    </span>
                    {stats.rttMs !== null && (
                      <>
                        <span aria-hidden="true" className="text-slate-600">
                          ·
                        </span>
                        <span>{stats.rttMs} ms</span>
                      </>
                    )}
                  </>
                ) : (
                  <span className="font-sans text-slate-500">
                    {QUALITY_PRESETS[qualityId].shortLabel}
                    {connectedTvCount > 0
                      ? ` · ${connectedTvCount} ${connectedTvCount === 1 ? 'TV conectada' : 'TVs conectadas'}`
                      : ''}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Quality selector row cleanly separated below monitor */}
          <div className="mt-6 rounded-2xl border border-slate-800 bg-[#111622] p-5">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-100">Qualidade da transmissão</h2>
              <span className="text-xs text-slate-400">
                {QUALITY_PRESETS[qualityId].description}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {(Object.keys(QUALITY_PRESETS) as QualityPresetId[]).map((id) => {
                const preset = QUALITY_PRESETS[id];
                const active = qualityId === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => void handleQualityChange(id)}
                    className={`rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                      active
                        ? 'border-blue-500 bg-blue-600/15 text-slate-50'
                        : 'border-slate-800 bg-[#0D111B] text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    <div className="text-sm font-semibold whitespace-nowrap">{preset.label}</div>
                    <div className="mt-0.5 text-xs font-mono tabular-nums text-slate-400">
                      {(preset.maxBitrate / 1_000_000).toFixed(1)} Mbps
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/70 pt-4">
              <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm text-slate-200 select-none">
                <input
                  type="checkbox"
                  checked={compatMode}
                  onChange={(e) => handleToggleCompatMode(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-blue-600"
                />
                <span>Modo Compatibilidade Philips Titan OS (sem WebRTC)</span>
              </label>
              <span className="text-xs text-slate-400">
                Use se a tela ficar preta na TV Philips; por padrão já prioriza H.264.
              </span>
            </div>
          </div>
        </div>

        {/* Right Console: TV Pairing & Connected Screens */}
        <aside className="lg:col-span-5 xl:col-span-4">
          <div className="rounded-2xl border border-slate-800 bg-[#111622] divide-y divide-slate-800/80">
            {/* Pairing Method Selector */}
            <div className="p-5">
              <h2 className="text-base font-semibold text-slate-100">Conectar à Smart TV</h2>
              <p className="mt-1 text-xs text-slate-400">
                Abra este site no navegador da sua TV e escolha a forma mais prática de parear.
              </p>

              <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-[#0B0E14] p-1">
                <button
                  type="button"
                  onClick={() => setPairingTab('pc-code')}
                  className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    pairingTab === 'pc-code'
                      ? 'bg-[#1B2336] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Código do PC
                </button>
                <button
                  type="button"
                  onClick={() => setPairingTab('tv-code')}
                  className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                    pairingTab === 'tv-code'
                      ? 'bg-[#1B2336] text-white'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Código da TV
                </button>
              </div>

              {pairingTab === 'pc-code' ? (
                <div className="mt-5">
                  <div className="flex items-center justify-between gap-3">
                    <div>
                      <div className="text-xs text-slate-400">Digite este código na TV</div>
                      <div className="mt-1 font-mono text-3xl font-bold tracking-wider tabular-nums text-white">
                        {roomCode ? formatRoomCode(roomCode) : '--- ---'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!roomCode}
                        onClick={() => roomCode && void copyText(roomCode, 'code')}
                        title="Copiar código"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 bg-[#0D111B] text-slate-300 transition-colors hover:border-slate-700 hover:text-white disabled:opacity-40"
                      >
                        {copiedKey === 'code' ? (
                          <Check className="h-4 w-4 text-emerald-400" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={regeneratePcRoom}
                        title="Gerar novo código"
                        className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-800 bg-[#0D111B] text-slate-300 transition-colors hover:border-slate-700 hover:text-white"
                      >
                        <RefreshCw className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {/* QR Code + direct TV URL */}
                  <div className="mt-5 flex items-center gap-4">
                    <QrCodeBox
                      value={tvUrl}
                      size={112}
                      label="QR Code para abrir a tela receptora na TV"
                    />
                    <div className="min-w-0 flex-1 space-y-2.5">
                      <p className="text-xs leading-relaxed text-slate-400">
                        Escaneie para enviar o link para a TV ou abra o link direto no navegador da Smart TV:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => void copyText(tvUrl, 'link')}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-[#182032] px-3 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-800 whitespace-nowrap"
                        >
                          {copiedKey === 'link' ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5" />
                          )}
                          {copiedKey === 'link' ? 'Link copiado' : 'Copiar link'}
                        </button>
                        <a
                          href={tvUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[#0D111B] px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:border-slate-700 hover:text-white whitespace-nowrap"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          Testar TV
                        </a>
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleConnectToTvCode} className="mt-5 space-y-3.5">
                  <div>
                    <label htmlFor="tv-code-input" className="block text-xs text-slate-400">
                      Abra o TelaCast na Smart TV em &quot;Modo TV&quot; e digite os 6 dígitos exibidos:
                    </label>
                    <input
                      id="tv-code-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={7}
                      value={formatRoomCode(tvCodeInput)}
                      onChange={(e) =>
                        setTvCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="000 000"
                      className="mt-2 w-full rounded-xl border border-slate-700 bg-[#0B0E14] px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.2em] tabular-nums text-white placeholder:text-slate-600 focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full rounded-xl bg-blue-600 px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-blue-500 active:bg-blue-700 whitespace-nowrap"
                  >
                    {isStreaming ? 'Trocar para esta TV' : 'Conectar e escolher tela'}
                  </button>
                </form>
              )}
            </div>

            {/* Connected TVs List */}
            <div className="p-5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">TVs conectadas</h3>
                <span className="text-xs font-mono tabular-nums text-slate-400">
                  {receivers.length}/4
                </span>
              </div>

              {receivers.length === 0 ? (
                <div className="mt-4 flex items-start gap-3 text-sm text-slate-400">
                  <Tv className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
                  <p className="text-xs leading-relaxed">
                    Nenhuma TV conectada ainda. Assim que você abrir o link ou digitar o código na Smart TV, ela aparecerá aqui automaticamente.
                  </p>
                </div>
              ) : (
                <ul className="mt-3 divide-y divide-slate-800/70">
                  {receivers.map((tv) => (
                    <li
                      key={tv.id}
                      className="flex items-center justify-between gap-3 py-2.5 text-sm"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <Tv className="h-4 w-4 shrink-0 text-slate-400" />
                        <span className="truncate font-medium text-slate-200">{tv.label}</span>
                      </div>
                      <span
                        className={`text-xs whitespace-nowrap ${
                          tv.connectionState === 'connected'
                            ? 'text-emerald-400'
                            : tv.connectionState === 'failed'
                              ? 'text-red-400'
                              : 'text-amber-300'
                        }`}
                      >
                        {tv.connectionState === 'connected'
                          ? 'Recebendo vídeo'
                          : tv.connectionState === 'failed'
                            ? 'Falha na rede'
                            : isStreaming
                              ? 'Conectando...'
                              : 'Aguardando tela'}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </aside>
      </div>
    </section>
  );
}
