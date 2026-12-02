import type { ConnectionStatus } from '../models/connection.types';
import type { ProcessChangeEvent, ProcessStatus } from '../models/process.types';
import type { LogEntry, LogSource, RealtimeSnapshot, ServerMessage } from '../models/realtime.types';
import type { RemoteStreamHandle } from '../models/remoteShell';
import type { ConnectionService } from './ConnectionService';
import type { RemoteProcessService } from './RemoteProcessService';
import type { ScriptRunnerService } from './ScriptRunnerService';

const LOG_BUFFER_SIZE = 600;
const LOG_RECONNECT_DELAY_MS = 3000;

/**
 * Orquesta el estado en vivo: sondea procesos, mantiene el `tail -F` de logs
 * y emite mensajes de dominio. No sabe nada de WebSockets (eso es el Gateway).
 */
export class RealtimeService {
  private readonly listeners = new Set<(message: ServerMessage) => void>();
  private logs: LogEntry[] = [];
  private nextLogId = 1;
  private processes: ProcessStatus[];
  private pollTimer: NodeJS.Timeout | null = null;
  private logHandle: RemoteStreamHandle | null = null;
  private logRetryTimer: NodeJS.Timeout | null = null;
  private polling = false;
  private monitoring = false;
  private readonly unsubscribers: Array<() => void> = [];

  constructor(
    private readonly connection: ConnectionService,
    private readonly processService: RemoteProcessService,
    private readonly scripts: ScriptRunnerService,
    private readonly pollIntervalMs: number,
  ) {
    this.processes = processService.unknownStatuses();
  }

  start(): void {
    this.unsubscribers.push(
      this.connection.onStatusChange((status) => this.handleConnectionChange(status)),
      this.processService.onChange((event) => this.handleProcessChange(event)),
    );
  }

  stop(): void {
    this.stopMonitoring();
    for (const unsubscribe of this.unsubscribers.splice(0)) unsubscribe();
    this.listeners.clear();
  }

  subscribe(listener: (message: ServerMessage) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): RealtimeSnapshot {
    return {
      connection: this.connection.getStatus(),
      processes: this.processes,
      logs: this.logs,
      scriptTelemetry: this.scripts.getLastTelemetry(),
    };
  }

  private handleConnectionChange(status: ConnectionStatus): void {
    this.broadcast({ type: 'connection', payload: status });
    if (status.state === 'connected') {
      this.pushLog('system', `Conectado a ${status.username}@${status.host}`);
      this.startMonitoring();
    } else if (this.monitoring) {
      if (status.lastError) this.pushLog('system', status.lastError);
      this.stopMonitoring();
      this.processes = this.processService.unknownStatuses();
      this.broadcast({ type: 'processes', payload: this.processes });
    }
  }

  private handleProcessChange(event: ProcessChangeEvent): void {
    const label = this.processes.find((item) => item.name === event.name)?.label ?? event.name;
    this.pushLog(
      'system',
      event.action === 'started' ? `▶ ${label} iniciado (PID ${event.pid ?? '?'})` : `■ ${label} detenido`,
    );
    void this.refreshProcesses();
  }

  private startMonitoring(): void {
    if (this.monitoring) return;
    this.monitoring = true;
    void this.refreshProcesses();
    this.pollTimer = setInterval(() => void this.refreshProcesses(), this.pollIntervalMs);
    void this.openLogStream();
  }

  private stopMonitoring(): void {
    this.monitoring = false;
    if (this.pollTimer) clearInterval(this.pollTimer);
    if (this.logRetryTimer) clearTimeout(this.logRetryTimer);
    this.pollTimer = null;
    this.logRetryTimer = null;
    this.logHandle?.close();
    this.logHandle = null;
  }

  private async refreshProcesses(): Promise<void> {
    if (this.polling || !this.monitoring) return;
    this.polling = true;
    try {
      const next = await this.processService.statusAll();
      const changed = next.some((item, index) => {
        const previous = this.processes[index];
        return !previous || previous.state !== item.state || previous.pid !== item.pid;
      });
      this.processes = next;
      if (changed) this.broadcast({ type: 'processes', payload: next });
    } catch {
      // Un fallo puntual de sondeo no es crítico; la pérdida real de SSH llega por ConnectionService.
    } finally {
      this.polling = false;
    }
  }

  private async openLogStream(): Promise<void> {
    if (!this.monitoring || this.logHandle) return;
    try {
      this.logHandle = await this.processService.streamLogs(
        (source, line) => this.handleLogLine(source, line),
        () => {
          this.logHandle = null;
          this.scheduleLogReconnect();
        },
      );
    } catch {
      this.scheduleLogReconnect();
    }
  }

  private scheduleLogReconnect(): void {
    if (!this.monitoring || this.logRetryTimer) return;
    this.logRetryTimer = setTimeout(() => {
      this.logRetryTimer = null;
      void this.openLogStream();
    }, LOG_RECONNECT_DELAY_MS);
  }

  private handleLogLine(source: LogSource, line: string): void {
    this.pushLog(source, line);
    if (source === 'userScript') {
      const telemetry = this.scripts.parseTelemetry(line);
      if (telemetry) this.broadcast({ type: 'scriptTelemetry', payload: telemetry });
    }
  }

  private pushLog(source: LogSource, line: string): void {
    const entry: LogEntry = { id: this.nextLogId++, source, line, timestamp: new Date().toISOString() };
    this.logs = [...this.logs.slice(-(LOG_BUFFER_SIZE - 1)), entry];
    this.broadcast({ type: 'log', payload: entry });
  }

  private broadcast(message: ServerMessage): void {
    for (const listener of this.listeners) listener(message);
  }
}
