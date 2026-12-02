import { useCallback, useEffect, useState } from 'react';
import { useAsyncAction, useRealtime } from '@/hooks';
import { limoService } from '@/services/limoService';
import type { ConnectionDefaults, ConnectionStatus, ConnectRequest, SocketState } from '@/types';

export interface ConnectionForm {
  host: string;
  port: string;
  username: string;
  password: string;
}

export interface UseLimoConnection {
  status: ConnectionStatus;
  socketState: SocketState;
  defaults: ConnectionDefaults | null;
  form: ConnectionForm;
  setField: (field: keyof ConnectionForm, value: string) => void;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
  isConnected: boolean;
  isBusy: boolean;
  pending: string | null;
  error: string | null;
  clearError: () => void;
}

export const useLimoConnection = (): UseLimoConnection => {
  const { connection, socketState, applyConnection } = useRealtime();
  const { pending, error, run, clearError } = useAsyncAction();
  const [defaults, setDefaults] = useState<ConnectionDefaults | null>(null);
  const [form, setForm] = useState<ConnectionForm>({ host: '', port: '22', username: 'agilex', password: '' });

  useEffect(() => {
    let cancelled = false;
    limoService.connection
      .getDefaults()
      .then((value) => {
        if (cancelled) return;
        setDefaults(value);
        setForm((previous) => ({
          ...previous,
          host: previous.host || value.host,
          port: String(value.port),
          username: value.username || previous.username,
        }));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const setField = useCallback((field: keyof ConnectionForm, value: string) => {
    setForm((previous) => ({ ...previous, [field]: value }));
  }, []);

  const connect = useCallback(async () => {
    const port = Number(form.port);
    const request: ConnectRequest = {
      host: form.host.trim() || undefined,
      port: Number.isInteger(port) && port > 0 ? port : undefined,
      username: form.username.trim() || undefined,
      password: form.password || undefined,
    };
    const status = await run('connect', () => limoService.connection.connect(request));
    if (status) {
      applyConnection(status);
      setForm((previous) => ({ ...previous, password: '' }));
    }
  }, [form, run, applyConnection]);

  const disconnect = useCallback(async () => {
    const status = await run('disconnect', () => limoService.connection.disconnect());
    if (status) applyConnection(status);
  }, [run, applyConnection]);

  return {
    status: connection,
    socketState,
    defaults,
    form,
    setField,
    connect,
    disconnect,
    isConnected: connection.state === 'connected',
    isBusy: pending !== null || connection.state === 'connecting',
    pending,
    error,
    clearError,
  };
};
