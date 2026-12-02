import { useSyncExternalStore } from 'react';
import type { LidarCalibrationResult } from '@/types';

/**
 * Estado compartido entre módulos sin acoplarlos: `lidar` publica la última
 * calibración y el panel de scripts la usa para proponer `_offset_lidar_rad`.
 */
const STORAGE_KEY = 'limo-panel:lidar-calibration';
const listeners = new Set<() => void>();

const load = (): LidarCalibrationResult | null => {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as LidarCalibrationResult) : null;
  } catch {
    return null;
  }
};

let current: LidarCalibrationResult | null = load();

export const calibrationStore = {
  get: (): LidarCalibrationResult | null => current,
  set: (value: LidarCalibrationResult | null): void => {
    current = value;
    try {
      if (value) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      else window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Almacenamiento no disponible: el valor sigue en memoria.
    }
    listeners.forEach((listener) => listener());
  },
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export const useCalibration = (): LidarCalibrationResult | null =>
  useSyncExternalStore(calibrationStore.subscribe, calibrationStore.get, calibrationStore.get);
