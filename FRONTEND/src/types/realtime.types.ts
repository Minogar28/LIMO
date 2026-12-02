import type { ConnectionStatus } from './connection.types';
import type { ScriptTelemetry } from './script.types';
import type { ProcessName, ProcessStatus } from './process.types';

export type LogSource = ProcessName | 'system';

export interface LogEntry {
  id: number;
  source: LogSource;
  line: string;
  timestamp: string;
}

export interface RealtimeSnapshot {
  connection: ConnectionStatus;
  processes: ProcessStatus[];
  logs: LogEntry[];
  scriptTelemetry: ScriptTelemetry | null;
}

export type ServerMessage =
  | { type: 'snapshot'; payload: RealtimeSnapshot }
  | { type: 'connection'; payload: ConnectionStatus }
  | { type: 'processes'; payload: ProcessStatus[] }
  | { type: 'log'; payload: LogEntry }
  | { type: 'scriptTelemetry'; payload: ScriptTelemetry }
  | { type: 'pong'; payload: { serverTime: string } };

export type SocketState = 'connecting' | 'open' | 'closed';
