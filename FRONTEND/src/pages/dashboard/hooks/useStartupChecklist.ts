import { useMemo } from 'react';
import { useRealtime } from '@/hooks';
import { useCalibration } from '@/store/calibrationStore';
import { isProcessActive, type ProcessName, type SocketState } from '@/types';

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface UseStartupChecklist {
  items: ChecklistItem[];
  progress: number;
  socketState: SocketState;
  robotName: string | null;
}

/** Resume la secuencia de la guía (Pasos 0–4 + Parte 3 (scripts)) a partir del estado en vivo. */
export const useStartupChecklist = (): UseStartupChecklist => {
  const { connection, processes, socketState } = useRealtime();
  const calibration = useCalibration();

  const items = useMemo<ChecklistItem[]>(() => {
    const active = (name: ProcessName) => isProcessActive(processes.find((item) => item.name === name));
    return [
      { id: 'ssh', label: 'SSH conectado', done: connection.state === 'connected' },
      { id: 'roscore', label: 'roscore', done: active('roscore') },
      { id: 'lidar', label: 'Base + LiDAR', done: active('lidar') },
      { id: 'camera', label: 'Cámara DaBai', done: active('cameraDriver') },
      { id: 'calibration', label: 'LiDAR calibrado', done: calibration?.suggestedOffsetRad !== null && calibration !== null },
      { id: 'script', label: 'Script en ejecución', done: active('userScript') },
    ];
  }, [connection.state, processes, calibration]);

  const progress = Math.round((items.filter((item) => item.done).length / items.length) * 100);

  return {
    items,
    progress,
    socketState,
    robotName: connection.robot?.hostname ?? connection.host,
  };
};
