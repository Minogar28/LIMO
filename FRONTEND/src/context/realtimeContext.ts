import { createContext } from 'react';
import type {
  ConnectionStatus,
  ScriptTelemetry,
  LogEntry,
  ProcessStatus,
  SocketState,
} from '@/types';

export interface RealtimeState {
  socketState: SocketState;
  connection: ConnectionStatus;
  processes: ProcessStatus[];
  logs: LogEntry[];
  scriptTelemetry: ScriptTelemetry | null;
}

export interface RealtimeContextValue extends RealtimeState {
  clearLogs: () => void;
  /** Permite a un hook reflejar al instante la respuesta HTTP sin esperar al WS. */
  applyConnection: (status: ConnectionStatus) => void;
  applyProcess: (status: ProcessStatus) => void;
}

export const INITIAL_CONNECTION: ConnectionStatus = {
  state: 'disconnected',
  host: null,
  port: null,
  username: null,
  connectedAt: null,
  lastError: null,
  robot: null,
};

export const RealtimeContext = createContext<RealtimeContextValue | null>(null);
