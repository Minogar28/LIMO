import type { Server } from 'node:http';
import { WebSocket, WebSocketServer, type RawData } from 'ws';
import type { ServerMessage } from '../models/realtime.types';
import type { RealtimeService } from '../services/RealtimeService';
import { clientMessageSchema } from './schemas';

const HEARTBEAT_MS = 30000;

type TrackedSocket = WebSocket & { isAlive?: boolean };

/** Capa de presentación WebSocket: transporta los mensajes del RealtimeService. */
export class RealtimeGateway {
  private wss: WebSocketServer | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private unsubscribe: (() => void) | null = null;

  constructor(private readonly realtime: RealtimeService) {}

  attach(server: Server, path = '/ws'): void {
    const wss = new WebSocketServer({ server, path });
    this.wss = wss;

    this.unsubscribe = this.realtime.subscribe((message) => this.broadcast(message));

    wss.on('connection', (socket: TrackedSocket) => {
      socket.isAlive = true;
      socket.on('pong', () => {
        socket.isAlive = true;
      });
      socket.on('message', (raw: RawData) => this.handleMessage(socket, raw));
      this.send(socket, { type: 'snapshot', payload: this.realtime.getSnapshot() });
    });

    this.heartbeat = setInterval(() => {
      for (const client of wss.clients) {
        const socket = client as TrackedSocket;
        if (socket.isAlive === false) {
          socket.terminate();
          continue;
        }
        socket.isAlive = false;
        socket.ping();
      }
    }, HEARTBEAT_MS);
  }

  close(): void {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.unsubscribe?.();
    for (const client of this.wss?.clients ?? []) client.terminate();
    this.wss?.close();
    this.wss = null;
  }

  private handleMessage(socket: WebSocket, raw: RawData): void {
    let parsedJson: unknown;
    try {
      parsedJson = JSON.parse(raw.toString());
    } catch {
      return;
    }
    const result = clientMessageSchema.safeParse(parsedJson);
    if (!result.success) return;
    if (result.data.type === 'ping') {
      this.send(socket, { type: 'pong', payload: { serverTime: new Date().toISOString() } });
    }
  }

  private broadcast(message: ServerMessage): void {
    if (!this.wss) return;
    const data = JSON.stringify(message);
    for (const client of this.wss.clients) {
      if (client.readyState === WebSocket.OPEN) client.send(data);
    }
  }

  private send(socket: WebSocket, message: ServerMessage): void {
    if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }
}
