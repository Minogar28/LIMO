import { useCallback, useEffect, useMemo, useReducer, type ReactNode } from 'react';
import { realtimeClient } from '@/services/realtimeClient';
import type { ConnectionStatus, ProcessStatus, ServerMessage, SocketState } from '@/types';
import {
  INITIAL_CONNECTION,
  RealtimeContext,
  type RealtimeContextValue,
  type RealtimeState,
} from './realtimeContext';

const MAX_LOGS = 1000;

type Action =
  | { type: 'socket'; state: SocketState }
  | { type: 'message'; message: ServerMessage }
  | { type: 'clearLogs' }
  | { type: 'connection'; status: ConnectionStatus }
  | { type: 'process'; status: ProcessStatus };

const initialState: RealtimeState = {
  socketState: 'closed',
  connection: INITIAL_CONNECTION,
  processes: [],
  logs: [],
  scriptTelemetry: null,
};

const reducer = (state: RealtimeState, action: Action): RealtimeState => {
  switch (action.type) {
    case 'socket':
      return { ...state, socketState: action.state };
    case 'clearLogs':
      return { ...state, logs: [] };
    case 'connection':
      return { ...state, connection: action.status };
    case 'process':
      return {
        ...state,
        processes: state.processes.map((item) => (item.name === action.status.name ? action.status : item)),
      };
    case 'message': {
      const { message } = action;
      switch (message.type) {
        case 'snapshot':
          return {
            ...state,
            connection: message.payload.connection,
            processes: message.payload.processes,
            logs: message.payload.logs.slice(-MAX_LOGS),
            scriptTelemetry: message.payload.scriptTelemetry,
          };
        case 'connection':
          return { ...state, connection: message.payload };
        case 'processes':
          return { ...state, processes: message.payload };
        case 'log':
          return { ...state, logs: [...state.logs.slice(-(MAX_LOGS - 1)), message.payload] };
        case 'scriptTelemetry':
          return { ...state, scriptTelemetry: message.payload };
        case 'pong':
          return state;
        default:
          return state;
      }
    }
    default:
      return state;
  }
};

/** Mantiene el estado en vivo (WebSocket) disponible para todos los hooks de módulo. */
export const RealtimeProvider = ({ children }: { children: ReactNode }) => {
  const [state, dispatch] = useReducer(reducer, initialState);

  useEffect(() => {
    const offState = realtimeClient.onStateChange((socketState) => dispatch({ type: 'socket', state: socketState }));
    const offMessage = realtimeClient.onMessage((message) => dispatch({ type: 'message', message }));
    // El cliente es un singleton que vive toda la sesión de la página: no se cierra
    // en el cleanup (StrictMode monta dos veces y cortaría el handshake del WS).
    realtimeClient.connect();
    return () => {
      offState();
      offMessage();
    };
  }, []);

  const clearLogs = useCallback(() => dispatch({ type: 'clearLogs' }), []);
  const applyConnection = useCallback((status: ConnectionStatus) => dispatch({ type: 'connection', status }), []);
  const applyProcess = useCallback((status: ProcessStatus) => dispatch({ type: 'process', status }), []);

  const value = useMemo<RealtimeContextValue>(
    () => ({ ...state, clearLogs, applyConnection, applyProcess }),
    [state, clearLogs, applyConnection, applyProcess],
  );

  return <RealtimeContext.Provider value={value}>{children}</RealtimeContext.Provider>;
};
