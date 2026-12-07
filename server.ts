import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildGitHubActionsKitZip,
  buildPcProgramZip,
  buildTitanOsProgramZip,
  buildTvProgramZip,
  resolveSafeServerOrigin,
} from './server/packages.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const ROOM_CODE_REGEX = /^\d{6}$/;
const MAX_ROOMS = 500;
const MAX_RECEIVERS_PER_ROOM = 4;
const ROOM_IDLE_TTL_MS = 30 * 60 * 1000; // 30 minutes
const MAX_WS_SIGNALING_PER_WINDOW = 150;
const MAX_COMPAT_FRAMES_PER_WINDOW = 320; // up to ~30 fps
const RATE_WINDOW_MS = 10_000;
const MAX_COMPAT_FRAME_LEN = 220_000; // ~165KB JPEG base64 cap
const RECEIVER_BACKPRESSURE_BYTES = 256 * 1024;

interface ClientMeta {
  id: string;
  role: 'sender' | 'receiver' | null;
  roomCode: string | null;
  deviceLabel: string;
  msgCount: number;
  frameCount: number;
  windowStart: number;
}

interface RoomState {
  code: string;
  createdAt: number;
  lastActivity: number;
  senderId: string | null;
  senderSocket: WebSocket | null;
  receivers: Map<string, { socket: WebSocket; label: string }>;
  isStreaming: boolean;
  isPaused: boolean;
  compatMode: boolean;
  qualityLabel: string;
  hasAudio: boolean;
}

const rooms = new Map<string, RoomState>();
const clientMeta = new WeakMap<WebSocket, ClientMeta>();

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 25; attempt++) {
    const num = crypto.randomInt(100000, 1000000);
    const code = String(num);
    if (!rooms.has(code)) {
      return code;
    }
  }
  throw new Error('Sem códigos de sala disponíveis no momento.');
}

function sanitizeLabel(input: unknown, fallback: string): string {
  if (typeof input !== 'string') return fallback;
  const cleaned = input.replace(/[^\p{L}\p{N}\s\-_.()·]/gu, '').trim().slice(0, 36);
  return cleaned || fallback;
}

function sendJson(ws: WebSocket | null | undefined, payload: Record<string, unknown>): void {
  if (!ws || ws.readyState !== WebSocket.OPEN) return;
  ws.send(JSON.stringify(payload));
}

function createRoomRecord(code: string): RoomState {
  if (rooms.size >= MAX_ROOMS) {
    let oldestKey: string | null = null;
    let oldestTime = Infinity;
    for (const [k, r] of rooms.entries()) {
      if (r.lastActivity < oldestTime) {
        oldestTime = r.lastActivity;
        oldestKey = k;
      }
    }
    if (oldestKey) {
      rooms.delete(oldestKey);
    }
  }
  const now = Date.now();
  const room: RoomState = {
    code,
    createdAt: now,
    lastActivity: now,
    senderId: null,
    senderSocket: null,
    receivers: new Map(),
    isStreaming: false,
    isPaused: false,
    compatMode: false,
    qualityLabel: '1080p · 60 fps',
    hasAudio: false,
  };
  rooms.set(code, room);
  return room;
}

function detachClientFromRoom(ws: WebSocket): void {
  const meta = clientMeta.get(ws);
  if (!meta || !meta.roomCode) return;

  const room = rooms.get(meta.roomCode);
  const previousRole = meta.role;
  const clientId = meta.id;

  meta.roomCode = null;
  meta.role = null;

  if (!room) return;
  room.lastActivity = Date.now();

  if (previousRole === 'sender' && room.senderSocket === ws) {
    room.senderSocket = null;
    room.senderId = null;
    room.isStreaming = false;
    room.isPaused = false;
    room.compatMode = false;

    for (const { socket } of room.receivers.values()) {
      sendJson(socket, {
        type: 'sender_disconnected',
        roomCode: room.code,
      });
    }
  } else if (previousRole === 'receiver') {
    room.receivers.delete(clientId);
    if (room.senderSocket) {
      sendJson(room.senderSocket, {
        type: 'receiver_left',
        receiverId: clientId,
        receiverCount: room.receivers.size,
      });
    }
  }

  if (!room.senderSocket && room.receivers.size === 0) {
    rooms.delete(room.code);
  }
}

function isValidSdp(sdp: unknown): sdp is { type: 'offer' | 'answer'; sdp: string } {
  if (!sdp || typeof sdp !== 'object') return false;
  const candidate = sdp as Record<string, unknown>;
  return (
    (candidate.type === 'offer' || candidate.type === 'answer') &&
    typeof candidate.sdp === 'string' &&
    candidate.sdp.length > 0 &&
    candidate.sdp.length < 32_000
  );
}

function isValidIceCandidate(ice: unknown): boolean {
  if (!ice || typeof ice !== 'object') return false;
  const candidate = ice as Record<string, unknown>;
  return typeof candidate.candidate === 'string' && candidate.candidate.length < 2048;
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      activeRooms: rooms.size,
    });
  });

  app.get('/api/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').trim();
    if (!ROOM_CODE_REGEX.test(code)) {
      res.status(400).json({ error: 'Código inválido. Use 6 dígitos.' });
      return;
    }
    const room = rooms.get(code);
    if (!room) {
      res.json({
        exists: false,
        hasSender: false,
        receiverCount: 0,
        isStreaming: false,
      });
      return;
    }
    res.json({
      exists: true,
      hasSender: Boolean(room.senderSocket),
      receiverCount: room.receivers.size,
      isStreaming: room.isStreaming,
    });
  });

  app.get('/api/downloads/pc-app', async (req, res) => {
    try {
      const origin = resolveSafeServerOrigin(
        req.get('x-forwarded-proto'),
        req.get('x-forwarded-host') || req.get('host')
      );
      const buffer = await buildPcProgramZip(origin);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="TelaCast-PC-Programa.zip"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Não foi possível gerar o pacote do PC.' });
    }
  });

  app.get('/api/downloads/tv-app', async (req, res) => {
    try {
      const origin = resolveSafeServerOrigin(
        req.get('x-forwarded-proto'),
        req.get('x-forwarded-host') || req.get('host')
      );
      const buffer = await buildTvProgramZip(origin);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="TelaCast-TV-Programa.zip"');
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Não foi possível gerar o pacote da TV.' });
    }
  });

  app.get('/api/downloads/titanos-app', async (req, res) => {
    try {
      const origin = resolveSafeServerOrigin(
        req.get('x-forwarded-proto'),
        req.get('x-forwarded-host') || req.get('host')
      );
      const buffer = await buildTitanOsProgramZip(origin);
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="TelaCast-Philips-TitanOS.zip"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Não foi possível gerar o pacote para Philips Titan OS.' });
    }
  });

  app.get('/api/downloads/github-actions-kit', async (_req, res) => {
    try {
      const buffer = await buildGitHubActionsKitZip();
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="TelaCast-GitHub-Actions.zip"'
      );
      res.setHeader('Cache-Control', 'no-store');
      res.send(buffer);
    } catch {
      res.status(500).json({ error: 'Não foi possível gerar o kit do GitHub Actions.' });
    }
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    server,
    path: '/ws',
    maxPayload: 256 * 1024,
  });

  wss.on('connection', (ws) => {
    const id = crypto.randomUUID();
    const meta: ClientMeta = {
      id,
      role: null,
      roomCode: null,
      deviceLabel: 'Dispositivo',
      msgCount: 0,
      frameCount: 0,
      windowStart: Date.now(),
    };
    clientMeta.set(ws, meta);

    sendJson(ws, { type: 'welcome', clientId: id });

    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - meta.windowStart > RATE_WINDOW_MS) {
        meta.windowStart = now;
        meta.msgCount = 0;
        meta.frameCount = 0;
      }

      let data: Record<string, unknown>;
      try {
        const parsed = JSON.parse(raw.toString('utf8'));
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
        data = parsed as Record<string, unknown>;
      } catch {
        return;
      }

      const type = typeof data.type === 'string' ? data.type : '';

      if (type === 'compat_frame') {
        meta.frameCount += 1;
        if (meta.frameCount > MAX_COMPAT_FRAMES_PER_WINDOW) return;
        if (meta.role !== 'sender' || !meta.roomCode) return;

        const room = rooms.get(meta.roomCode);
        if (!room || room.senderSocket !== ws || room.receivers.size === 0) return;

        const frameData = typeof data.data === 'string' ? data.data : '';
        if (
          !frameData.startsWith('data:image/jpeg;base64,') ||
          frameData.length > MAX_COMPAT_FRAME_LEN
        ) {
          return;
        }

        room.lastActivity = now;
        const payload = JSON.stringify({
          type: 'compat_frame',
          data: frameData,
        });

        for (const { socket } of room.receivers.values()) {
          // Drop frame if TV buffer is congested to keep latency low
          if (
            socket.readyState === WebSocket.OPEN &&
            socket.bufferedAmount < RECEIVER_BACKPRESSURE_BYTES
          ) {
            socket.send(payload);
          }
        }
        return;
      }

      meta.msgCount += 1;
      if (meta.msgCount > MAX_WS_SIGNALING_PER_WINDOW) {
        sendJson(ws, {
          type: 'error',
          message: 'Muitas mensagens em sequência. Aguarde um momento.',
        });
        return;
      }

      switch (type) {
        case 'ping': {
          sendJson(ws, { type: 'pong', ts: now });
          return;
        }

        case 'register_tv': {
          detachClientFromRoom(ws);
          const requestedCode = typeof data.roomCode === 'string' ? data.roomCode.trim() : '';
          let room: RoomState;

          if (requestedCode && ROOM_CODE_REGEX.test(requestedCode)) {
            room = rooms.get(requestedCode) ?? createRoomRecord(requestedCode);
          } else {
            try {
              room = createRoomRecord(generateRoomCode());
            } catch {
              sendJson(ws, { type: 'error', message: 'Servidor ocupado. Tente novamente.' });
              return;
            }
          }

          if (room.receivers.size >= MAX_RECEIVERS_PER_ROOM) {
            sendJson(ws, {
              type: 'error',
              message: 'Esta sala já atingiu o limite de 4 TVs conectadas.',
            });
            return;
          }

          const label = sanitizeLabel(data.deviceLabel, 'Smart TV');
          meta.role = 'receiver';
          meta.roomCode = room.code;
          meta.deviceLabel = label;
          room.lastActivity = now;
          room.receivers.set(meta.id, { socket: ws, label });

          sendJson(ws, {
            type: 'tv_registered',
            roomCode: room.code,
            receiverId: meta.id,
            hasSender: Boolean(room.senderSocket),
            isStreaming: room.isStreaming,
            isPaused: room.isPaused,
            compatMode: room.compatMode,
            qualityLabel: room.qualityLabel,
            hasAudio: room.hasAudio,
          });

          if (room.senderSocket) {
            sendJson(room.senderSocket, {
              type: 'receiver_joined',
              receiverId: meta.id,
              deviceLabel: label,
              receiverCount: room.receivers.size,
            });
          }
          return;
        }

        case 'register_sender': {
          detachClientFromRoom(ws);
          const requestedCode = typeof data.roomCode === 'string' ? data.roomCode.trim() : '';
          let room: RoomState;

          if (requestedCode) {
            if (!ROOM_CODE_REGEX.test(requestedCode)) {
              sendJson(ws, {
                type: 'error',
                message: 'Código inválido. Digite os 6 dígitos exibidos na TV.',
              });
              return;
            }
            const existing = rooms.get(requestedCode);
            if (!existing) {
              room = createRoomRecord(requestedCode);
            } else if (existing.senderSocket && existing.senderSocket !== ws) {
              sendJson(ws, {
                type: 'error',
                message: 'Já existe um PC transmitindo para este código.',
              });
              return;
            } else {
              room = existing;
            }
          } else {
            try {
              room = createRoomRecord(generateRoomCode());
            } catch {
              sendJson(ws, { type: 'error', message: 'Servidor ocupado. Tente novamente.' });
              return;
            }
          }

          const label = sanitizeLabel(data.deviceLabel, 'PC');
          meta.role = 'sender';
          meta.roomCode = room.code;
          meta.deviceLabel = label;
          room.lastActivity = now;
          room.senderId = meta.id;
          room.senderSocket = ws;

          const receiversList = Array.from(room.receivers.entries()).map(([receiverId, info]) => ({
            receiverId,
            deviceLabel: info.label,
          }));

          sendJson(ws, {
            type: 'sender_registered',
            roomCode: room.code,
            senderId: meta.id,
            receivers: receiversList,
          });

          for (const { socket } of room.receivers.values()) {
            sendJson(socket, {
              type: 'sender_joined',
              roomCode: room.code,
              deviceLabel: label,
            });
          }
          return;
        }

        case 'stream_state': {
          if (meta.role !== 'sender' || !meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.senderSocket !== ws) return;

          room.lastActivity = now;
          room.isStreaming = Boolean(data.isStreaming);
          room.isPaused = Boolean(data.isPaused);
          room.compatMode = Boolean(data.compatMode);
          room.hasAudio = Boolean(data.hasAudio);
          if (typeof data.qualityLabel === 'string') {
            room.qualityLabel = sanitizeLabel(data.qualityLabel, room.qualityLabel);
          }

          for (const { socket } of room.receivers.values()) {
            sendJson(socket, {
              type: 'stream_state',
              isStreaming: room.isStreaming,
              isPaused: room.isPaused,
              compatMode: room.compatMode,
              hasAudio: room.hasAudio,
              qualityLabel: room.qualityLabel,
            });
          }
          return;
        }

        case 'webrtc_offer': {
          if (meta.role !== 'sender' || !meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || room.senderSocket !== ws) return;

          const targetId = typeof data.targetId === 'string' ? data.targetId : '';
          const receiver = room.receivers.get(targetId);
          if (!receiver || !isValidSdp(data.sdp)) return;

          room.lastActivity = now;
          sendJson(receiver.socket, {
            type: 'webrtc_offer',
            senderId: meta.id,
            sdp: data.sdp,
          });
          return;
        }

        case 'webrtc_answer': {
          if (meta.role !== 'receiver' || !meta.roomCode) return;
          const room = rooms.get(meta.roomCode);
          if (!room || !room.senderSocket || !isValidSdp(data.sdp)) return;

          room.lastActivity = now;
          sendJson(room.senderSocket, {
            type: 'webrtc_answer',
            receiverId: meta.id,
            sdp: data.sdp,
          });
          return;
        }

        case 'webrtc_ice': {
          if (!meta.roomCode || !isValidIceCandidate(data.candidate)) return;
          const room = rooms.get(meta.roomCode);
          if (!room) return;
          room.lastActivity = now;

          if (meta.role === 'sender') {
            const targetId = typeof data.targetId === 'string' ? data.targetId : '';
            const receiver = room.receivers.get(targetId);
            if (!receiver) return;
            sendJson(receiver.socket, {
              type: 'webrtc_ice',
              fromId: meta.id,
              candidate: data.candidate,
            });
          } else if (meta.role === 'receiver' && room.senderSocket) {
            sendJson(room.senderSocket, {
              type: 'webrtc_ice',
              fromId: meta.id,
              candidate: data.candidate,
            });
          }
          return;
        }

        case 'leave': {
          detachClientFromRoom(ws);
          return;
        }

        default:
          return;
      }
    });

    ws.on('close', () => {
      detachClientFromRoom(ws);
    });

    ws.on('error', () => {
      detachClientFromRoom(ws);
    });
  });

  const cleanupInterval = setInterval(() => {
    const cutoff = Date.now() - ROOM_IDLE_TTL_MS;
    for (const [code, room] of rooms.entries()) {
      if (room.lastActivity < cutoff) {
        rooms.delete(code);
      }
    }
  }, 5 * 60 * 1000);
  cleanupInterval.unref();

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexPath = path.join(distDir, 'index.html');
      if (fs.existsSync(indexPath)) {
        res.sendFile(indexPath);
      } else {
        res.status(404).send('Build não encontrado.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`TelaCast server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
