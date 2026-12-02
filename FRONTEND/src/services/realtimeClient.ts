import type { ServerMessage, SocketState } from '@/types';

type MessageListener = (message: ServerMessage) => void;
type StateListener = (state: SocketState) => void;

const MAX_BACKOFF_MS = 10000;

const isServerMessage = (value: unknown): value is ServerMessage =>
  typeof value === 'object' && value !== null && 'type' in value && 'payload' in value;

/** Cliente WebSocket con reconexión exponencial. Singleton compartido por la app. */
class RealtimeClient {
  private socket: WebSocket | null = null;
  private state: SocketState = 'closed';
  private attempts = 0;
  private reconnectTimer: number | null = null;
  private manualClose = false;
  private readonly messageListeners = new Set<MessageListener>();
  private readonly stateListeners = new Set<StateListener>();

  connect(): void {
    if (this.socket && this.state !== 'closed') return;
    this.manualClose = false;
    const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${protocol}://${window.location.host}/ws`);
    this.socket = socket;
    this.setState('connecting');

    socket.onopen = () => {
      this.attempts = 0;
      this.setState('open');
    };
    socket.onmessage = (event: MessageEvent<string>) => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(event.data);
      } catch {
        return;
      }
      if (!isServerMessage(parsed)) return;
      for (const listener of this.messageListeners) listener(parsed);
    };
    socket.onclose = () => {
      this.socket = null;
      this.setState('closed');
      if (!this.manualClose) this.scheduleReconnect();
    };
    socket.onerror = () => {
      socket.close();
    };
  }

  disconnect(): void {
    this.manualClose = true;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    this.socket?.close();
    this.socket = null;
  }

  onMessage(listener: MessageListener): () => void {
    this.messageListeners.add(listener);
    return () => {
      this.messageListeners.delete(listener);
    };
  }

  onStateChange(listener: StateListener): () => void {
    this.stateListeners.add(listener);
    listener(this.state);
    return () => {
      this.stateListeners.delete(listener);
    };
  }

  private scheduleReconnect(): void {
    if (this.reconnectTimer !== null) return;
    const delay = Math.min(MAX_BACKOFF_MS, 500 * 2 ** this.attempts);
    this.attempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  private setState(state: SocketState): void {
    this.state = state;
    for (const listener of this.stateListeners) listener(state);
  }
}

export const realtimeClient = new RealtimeClient();
