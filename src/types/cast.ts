export type AppMode = 'pc' | 'tv' | 'apps';

export type QualityPresetId = '1080p60' | '1080p30' | '720p60' | '720p30';

export interface QualityPreset {
  id: QualityPresetId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  frameRate: number;
  maxBitrate: number; // bps
  contentHint: 'motion' | 'detail';
  description: string;
}

export interface ConnectedReceiver {
  id: string;
  label: string;
  connectionState: RTCPeerConnectionState | 'connecting';
}

export interface StreamStats {
  width: number;
  height: number;
  fps: number;
  bitrateKbps: number;
  rttMs: number | null;
}

export type ServerMessage =
  | { type: 'welcome'; clientId: string }
  | { type: 'pong'; ts: number }
  | { type: 'error'; message: string }
  | {
      type: 'tv_registered';
      roomCode: string;
      receiverId: string;
      hasSender: boolean;
      isStreaming: boolean;
      isPaused: boolean;
      compatMode?: boolean;
      qualityLabel: string;
      hasAudio: boolean;
    }
  | {
      type: 'sender_registered';
      roomCode: string;
      senderId: string;
      receivers: Array<{ receiverId: string; deviceLabel: string }>;
    }
  | {
      type: 'receiver_joined';
      receiverId: string;
      deviceLabel: string;
      receiverCount: number;
    }
  | {
      type: 'receiver_left';
      receiverId: string;
      receiverCount: number;
    }
  | {
      type: 'sender_joined';
      roomCode: string;
      deviceLabel: string;
    }
  | {
      type: 'sender_disconnected';
      roomCode: string;
    }
  | {
      type: 'stream_state';
      isStreaming: boolean;
      isPaused: boolean;
      compatMode?: boolean;
      hasAudio: boolean;
      qualityLabel: string;
    }
  | {
      type: 'compat_frame';
      data: string;
    }
  | {
      type: 'webrtc_offer';
      senderId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'webrtc_answer';
      receiverId: string;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      type: 'webrtc_ice';
      fromId: string;
      candidate: RTCIceCandidateInit;
    };
