import { useCallback, useEffect, useRef, useState } from 'react';
import { useRealtime } from '@/hooks';
import { ApiError } from '@/services/apiClient';
import { limoService } from '@/services/limoService';
import type { CameraControl, CameraControlKey, CameraDevice, CameraSnapshot } from '@/types';

const DEBOUNCE_MS = 150;
const DEFAULT_DEVICE = '/dev/video0';

type ValueMap = Partial<Record<CameraControlKey, number>>;

export interface UseCameraControls {
  devices: CameraDevice[];
  device: string;
  setDevice: (device: string) => void;
  snapshot: CameraSnapshot | null;
  /** Controles con el valor optimista que ve el usuario mientras se aplica. */
  controls: CameraControl[];
  syncing: CameraControlKey[];
  isConnected: boolean;
  loading: boolean;
  resetting: boolean;
  error: string | null;
  clearError: () => void;
  setValue: (key: CameraControlKey, value: number) => void;
  setAuto: (key: 'autoExposure' | 'autoWhiteBalance', enabled: boolean) => void;
  reload: () => Promise<void>;
  resetDefaults: () => Promise<void>;
}

const messageOf = (error: unknown): string =>
  error instanceof ApiError || error instanceof Error ? error.message : 'Error desconocido';

/**
 * Slider → valor optimista inmediato → debounce por control → cola secuencial.
 * Solo hay UNA petición v4l2 en vuelo; si llegan más cambios mientras tanto,
 * se envía únicamente el último valor de cada control.
 */
export const useCameraControls = (): UseCameraControls => {
  const { connection } = useRealtime();
  const isConnected = connection.state === 'connected';

  const [devices, setDevices] = useState<CameraDevice[]>([]);
  const [device, setDeviceState] = useState(DEFAULT_DEVICE);
  const [snapshot, setSnapshot] = useState<CameraSnapshot | null>(null);
  const [localValues, setLocalValues] = useState<ValueMap>({});
  const [syncing, setSyncing] = useState<CameraControlKey[]>([]);
  const [loading, setLoading] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const deviceRef = useRef(device);
  const snapshotRef = useRef<CameraSnapshot | null>(null);
  const queue = useRef<Map<CameraControlKey, number>>(new Map());
  const timers = useRef<Map<CameraControlKey, number>>(new Map());
  const inFlight = useRef(false);

  useEffect(() => {
    deviceRef.current = device;
  }, [device]);

  const markSyncing = useCallback(() => {
    const keys = new Set<CameraControlKey>([...queue.current.keys(), ...timers.current.keys()]);
    setSyncing([...keys]);
  }, []);

  /** Aplica la respuesta del backend sin pisar valores que el usuario sigue moviendo. */
  const applySnapshot = useCallback((next: CameraSnapshot) => {
    snapshotRef.current = next;
    setSnapshot(next);
    setLocalValues((previous) => {
      const merged: ValueMap = {};
      for (const control of next.controls) {
        const busy = queue.current.has(control.key) || timers.current.has(control.key);
        merged[control.key] = busy ? (previous[control.key] ?? control.value) : control.value;
      }
      return merged;
    });
  }, []);

  const flush = useCallback(async (): Promise<void> => {
    if (inFlight.current) return;
    const nextEntry = queue.current.entries().next();
    if (nextEntry.done) {
      markSyncing();
      return;
    }
    const [key, value] = nextEntry.value;
    queue.current.delete(key);
    inFlight.current = true;
    try {
      const next = await limoService.camera.setControl(deviceRef.current, key, value);
      applySnapshot(next);
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
      // Revertir a lo último confirmado por la cámara.
      setLocalValues((previous) => {
        const confirmed = snapshotRef.current?.controls.find((item) => item.key === key)?.value;
        return confirmed === undefined ? previous : { ...previous, [key]: confirmed };
      });
    } finally {
      inFlight.current = false;
      markSyncing();
      if (queue.current.size > 0) void flush();
    }
  }, [applySnapshot, markSyncing]);

  const enqueue = useCallback(
    (key: CameraControlKey, value: number) => {
      queue.current.set(key, value);
      markSyncing();
      void flush();
    },
    [flush, markSyncing],
  );

  const setValue = useCallback(
    (key: CameraControlKey, value: number) => {
      setLocalValues((previous) => ({ ...previous, [key]: value }));
      const existing = timers.current.get(key);
      if (existing !== undefined) window.clearTimeout(existing);
      const timer = window.setTimeout(() => {
        timers.current.delete(key);
        enqueue(key, value);
      }, DEBOUNCE_MS);
      timers.current.set(key, timer);
      markSyncing();
    },
    [enqueue, markSyncing],
  );

  const setAuto = useCallback(
    (key: 'autoExposure' | 'autoWhiteBalance', enabled: boolean) => {
      const value = enabled ? 1 : 0;
      setLocalValues((previous) => ({ ...previous, [key]: value }));
      enqueue(key, value);
    },
    [enqueue],
  );

  const reload = useCallback(async () => {
    if (!isConnected) return;
    setLoading(true);
    try {
      const [deviceList, next] = await Promise.all([
        limoService.camera.listDevices().catch(() => [] as CameraDevice[]),
        limoService.camera.getControls(deviceRef.current),
      ]);
      setDevices(deviceList);
      applySnapshot(next);
      setError(null);
    } catch (caught) {
      snapshotRef.current = null;
      setSnapshot(null);
      setError(messageOf(caught));
    } finally {
      setLoading(false);
    }
  }, [isConnected, applySnapshot]);

  const resetDefaults = useCallback(async () => {
    setResetting(true);
    try {
      applySnapshot(await limoService.camera.resetControls(deviceRef.current));
      setError(null);
    } catch (caught) {
      setError(messageOf(caught));
    } finally {
      setResetting(false);
    }
  }, [applySnapshot]);

  const setDevice = useCallback((next: string) => {
    deviceRef.current = next;
    setDeviceState(next);
    queue.current.clear();
    timers.current.forEach((timer) => window.clearTimeout(timer));
    timers.current.clear();
    setSyncing([]);
  }, []);

  useEffect(() => {
    if (isConnected) void reload();
    else setSnapshot(null);
  }, [isConnected, device, reload]);

  useEffect(
    () => () => {
      timers.current.forEach((timer) => window.clearTimeout(timer));
    },
    [],
  );

  const controls: CameraControl[] = (snapshot?.controls ?? []).map((control) => ({
    ...control,
    value: localValues[control.key] ?? control.value,
  }));

  return {
    devices,
    device,
    setDevice,
    snapshot,
    controls,
    syncing,
    isConnected,
    loading,
    resetting,
    error,
    clearError: () => setError(null),
    setValue,
    setAuto,
    reload,
    resetDefaults,
  };
};
