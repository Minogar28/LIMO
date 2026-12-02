import { useCallback, useEffect, useState } from 'react';
import { useAsyncAction, useProcess, useRealtime } from '@/hooks';
import { limoService } from '@/services/limoService';
import { calibrationStore, useCalibration } from '@/store/calibrationStore';
import { isProcessActive, type LidarCalibrationResult, type ProcessStatus } from '@/types';

const DEFAULT_COMMAND = 'roslaunch limo_bringup limo_start.launch pub_odom_tf:=false';

export interface UseLidarStatus {
  process: ProcessStatus | undefined;
  roscoreActive: boolean;
  isConnected: boolean;
  launchCommand: string;
  scanAlive: boolean | null;
  calibration: LidarCalibrationResult | null;
  start: () => Promise<void>;
  stop: () => Promise<void>;
  checkScan: () => Promise<void>;
  calibrate: () => Promise<void>;
  pending: string | null;
  error: string | null;
  clearError: () => void;
}

export const useLidarStatus = (): UseLidarStatus => {
  const { connection, applyProcess } = useRealtime();
  const process = useProcess('lidar');
  const roscore = useProcess('roscore');
  const calibration = useCalibration();
  const { pending, error, run, clearError } = useAsyncAction();
  const [launchCommand, setLaunchCommand] = useState(DEFAULT_COMMAND);
  const [scanAlive, setScanAlive] = useState<boolean | null>(null);
  const isConnected = connection.state === 'connected';
  const active = isProcessActive(process);

  // Al conectar, trae el comando real configurado en el .env del backend.
  useEffect(() => {
    if (!isConnected) return;
    limoService.lidar
      .getStatus()
      .then((status) => {
        setLaunchCommand(status.launchCommand);
        setScanAlive(status.scanAlive);
      })
      .catch(() => undefined);
  }, [isConnected]);

  useEffect(() => {
    if (!active) setScanAlive(null);
  }, [active]);

  const start = useCallback(async () => {
    const status = await run('start', () => limoService.lidar.start());
    if (status) {
      applyProcess(status.process);
      setLaunchCommand(status.launchCommand);
    }
  }, [run, applyProcess]);

  const stop = useCallback(async () => {
    const status = await run('stop', () => limoService.lidar.stop());
    if (status) applyProcess(status.process);
  }, [run, applyProcess]);

  const checkScan = useCallback(async () => {
    const status = await run('checkScan', () => limoService.lidar.getStatus());
    if (status) setScanAlive(status.scanAlive);
  }, [run]);

  const calibrate = useCallback(async () => {
    const result = await run('calibrate', () => limoService.lidar.calibrate());
    if (result) calibrationStore.set(result);
  }, [run]);

  return {
    process,
    roscoreActive: isProcessActive(roscore),
    isConnected,
    launchCommand,
    scanAlive,
    calibration,
    start,
    stop,
    checkScan,
    calibrate,
    pending,
    error,
    clearError,
  };
};
