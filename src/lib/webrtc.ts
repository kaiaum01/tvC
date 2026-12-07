import type { QualityPreset, QualityPresetId, StreamStats } from '../types/cast';

export const QUALITY_PRESETS: Record<QualityPresetId, QualityPreset> = {
  '1080p60': {
    id: '1080p60',
    label: 'Full HD 60 fps',
    shortLabel: '1080p · 60 fps',
    width: 1920,
    height: 1080,
    frameRate: 60,
    maxBitrate: 6_000_000,
    contentHint: 'motion',
    description: 'Fluidez máxima para vídeos, filmes e jogos.',
  },
  '1080p30': {
    id: '1080p30',
    label: 'Full HD 30 fps',
    shortLabel: '1080p · 30 fps',
    width: 1920,
    height: 1080,
    frameRate: 30,
    maxBitrate: 3_500_000,
    contentHint: 'detail',
    description: 'Texto nítido para trabalho, aulas e apresentações.',
  },
  '720p60': {
    id: '720p60',
    label: 'HD 60 fps',
    shortLabel: '720p · 60 fps',
    width: 1280,
    height: 720,
    frameRate: 60,
    maxBitrate: 3_000_000,
    contentHint: 'motion',
    description: 'Latência reduzida em redes Wi-Fi comuns.',
  },
  '720p30': {
    id: '720p30',
    label: 'Economia 720p',
    shortLabel: '720p · 30 fps',
    width: 1280,
    height: 720,
    frameRate: 30,
    maxBitrate: 1_500_000,
    contentHint: 'detail',
    description: 'Estabilidade máxima em conexões mais lentas.',
  },
};

export const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

export function formatRoomCode(code: string): string {
  const digits = code.replace(/\D/g, '').slice(0, 6);
  if (digits.length <= 3) return digits;
  return `${digits.slice(0, 3)} ${digits.slice(3)}`;
}

export async function applyPresetToTrack(
  videoTrack: MediaStreamTrack,
  preset: QualityPreset
): Promise<void> {
  try {
    if ('contentHint' in videoTrack) {
      videoTrack.contentHint = preset.contentHint;
    }
    await videoTrack.applyConstraints({
      width: { ideal: preset.width, max: preset.width },
      height: { ideal: preset.height, max: preset.height },
      frameRate: { ideal: preset.frameRate, max: preset.frameRate },
    });
  } catch {
    // Some browsers restrict live constraint changes on display tracks; bitrate cap still applies
  }
}

export async function applyBitrateToPeer(
  pc: RTCPeerConnection,
  preset: QualityPreset
): Promise<void> {
  const senders = pc.getSenders();
  for (const sender of senders) {
    if (sender.track?.kind !== 'video') continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      params.encodings[0].maxBitrate = preset.maxBitrate;
      params.encodings[0].maxFramerate = preset.frameRate;
      params.degradationPreference =
        preset.contentHint === 'motion' ? 'maintain-framerate' : 'maintain-resolution';
      await sender.setParameters(params);
    } catch {
      // Ignore unsupported RTCRtpEncodingParameters on older browsers
    }
  }
}

export interface StatsSnapshot {
  bytes: number;
  timestamp: number;
}

export async function readOutboundStats(
  pc: RTCPeerConnection,
  previous: StatsSnapshot | null
): Promise<{ stats: StreamStats | null; nextSnapshot: StatsSnapshot | null }> {
  try {
    const report = await pc.getStats();
    let width = 0;
    let height = 0;
    let fps = 0;
    let bytesSent = 0;
    let timestamp = 0;
    let rttMs: number | null = null;

    report.forEach((stat) => {
      if (stat.type === 'outbound-rtp' && stat.kind === 'video') {
        width = Number(stat.frameWidth) || width;
        height = Number(stat.frameHeight) || height;
        fps = Math.round(Number(stat.framesPerSecond) || 0);
        bytesSent = Number(stat.bytesSent) || 0;
        timestamp = Number(stat.timestamp) || 0;
      }
      if (stat.type === 'candidate-pair' && stat.state === 'succeeded' && stat.nominated) {
        if (typeof stat.currentRoundTripTime === 'number') {
          rttMs = Math.round(stat.currentRoundTripTime * 1000);
        }
      }
    });

    if (timestamp === 0) {
      return { stats: null, nextSnapshot: previous };
    }

    let bitrateKbps = 0;
    if (previous && timestamp > previous.timestamp && bytesSent >= previous.bytes) {
      const deltaBits = (bytesSent - previous.bytes) * 8;
      const deltaSeconds = (timestamp - previous.timestamp) / 1000;
      if (deltaSeconds > 0) {
        bitrateKbps = Math.round(deltaBits / deltaSeconds / 1000);
      }
    }

    return {
      stats: { width, height, fps, bitrateKbps, rttMs },
      nextSnapshot: { bytes: bytesSent, timestamp },
    };
  } catch {
    return { stats: null, nextSnapshot: previous };
  }
}

export async function requestScreenWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    if ('wakeLock' in navigator && navigator.wakeLock) {
      return await navigator.wakeLock.request('screen');
    }
  } catch {
    // Wake Lock not available or rejected
  }
  return null;
}

export function prioritizeH264Codec(pc: RTCPeerConnection): void {
  try {
    if (typeof RTCRtpSender === 'undefined' || !RTCRtpSender.getCapabilities) return;
    const capabilities = RTCRtpSender.getCapabilities('video');
    if (!capabilities || !capabilities.codecs.length) return;

    const h264 = capabilities.codecs.filter((c) => c.mimeType.toLowerCase() === 'video/h264');
    if (h264.length === 0) return;

    const others = capabilities.codecs.filter((c) => c.mimeType.toLowerCase() !== 'video/h264');
    const ordered = [...h264, ...others];

    for (const transceiver of pc.getTransceivers()) {
      if (
        transceiver.sender.track?.kind === 'video' &&
        typeof transceiver.setCodecPreferences === 'function'
      ) {
        transceiver.setCodecPreferences(ordered);
      }
    }
  } catch {
    // Ignore on browsers that do not support setCodecPreferences
  }
}

export function isPhilipsTitanOs(): boolean {
  const ua = navigator.userAgent;
  const params = new URLSearchParams(window.location.search);
  return (
    params.get('platform') === 'titanos' ||
    /TitanOS|Titan OS|Philips|TPVision/i.test(ua)
  );
}

export function detectDeviceLabel(role: 'pc' | 'tv'): string {
  const ua = navigator.userAgent;
  if (role === 'tv') {
    if (isPhilipsTitanOs()) return 'Philips Titan OS TV';
    if (/Tizen/i.test(ua)) return 'Samsung Smart TV';
    if (/Web0S|WebOS/i.test(ua)) return 'LG Smart TV';
    if (/Android TV|BRAVIA|AFT/i.test(ua)) return 'Android / Fire TV';
    if (/PlayStation|Xbox/i.test(ua)) return 'Console na TV';
    return 'Smart TV / Navegador';
  }
  if (/Windows/i.test(ua)) return 'PC Windows';
  if (/Macintosh|Mac OS/i.test(ua)) return 'Mac';
  if (/Linux/i.test(ua)) return 'PC Linux';
  return 'Computador';
}
