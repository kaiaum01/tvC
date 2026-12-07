import type { ServerMessage } from '../types/cast';

export type SocketStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected';

interface SignalingCallbacks {
  onStatusChange: (status: SocketStatus) => void;
  onMessage: (message: ServerMessage) => void;
}

export class SignalingClient {
  private ws: WebSocket | null = null;
  private callbacks: SignalingCallbacks;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private reconnectAttempts = 0;
  private intentionallyClosed = false;
  private pendingQueue: Array<Record<string, unknown>> = [];

  constructor(callbacks: SignalingCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(): void {
    this.intentionallyClosed = false;
    this.clearTimers();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    this.callbacks.onStatusChange(this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting');

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.reconnectAttempts = 0;
        this.callbacks.onStatusChange('connected');
        this.flushQueue();
        this.startHeartbeat();
      };

      ws.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as ServerMessage;
          if (parsed && typeof parsed.type === 'string') {
            this.callbacks.onMessage(parsed);
          }
        } catch {
          // Ignore malformed frame
        }
      };

      ws.onclose = () => {
        this.stopHeartbeat();
        if (this.intentionallyClosed) {
          this.callbacks.onStatusChange('disconnected');
          return;
        }
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        // onclose will handle reconnection
      };
    } catch {
      this.scheduleReconnect();
    }
  }

  public send(payload: Record<string, unknown>): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    } else if (!this.intentionallyClosed) {
      if (this.pendingQueue.length < 20) {
        this.pendingQueue.push(payload);
      }
    }
  }

  public close(): void {
    this.intentionallyClosed = true;
    this.pendingQueue = [];
    this.clearTimers();
    if (this.ws) {
      try {
        if (this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'leave' }));
        }
        this.ws.close();
      } catch {
        // Ignore close errors
      }
      this.ws = null;
    }
    this.callbacks.onStatusChange('disconnected');
  }

  private flushQueue(): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    while (this.pendingQueue.length > 0) {
      const item = this.pendingQueue.shift();
      if (item) {
        this.ws.send(JSON.stringify(item));
      }
    }
  }

  private startHeartbeat(): void {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'ping' }));
      }
    }, 20_000);
  }

  private stopHeartbeat(): void {
    if (this.heartbeatTimer !== null) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  private scheduleReconnect(): void {
    this.reconnectAttempts += 1;
    this.callbacks.onStatusChange('reconnecting');
    const delay = Math.min(1000 * Math.pow(1.6, this.reconnectAttempts - 1), 8000);
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.intentionallyClosed) {
        this.connect();
      }
    }, delay);
  }

  private clearTimers(): void {
    this.stopHeartbeat();
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
