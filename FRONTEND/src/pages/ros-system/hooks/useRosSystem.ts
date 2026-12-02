import { useCallback, useState } from 'react';
import { useAsyncAction, useProcess, useRealtime } from '@/hooks';
import { limoService } from '@/services/limoService';
import type { CameraLaunchFile, ProcessStatus, StopAllResult, TopicsReport } from '@/types';

export interface UseRosSystem {
  roscore: ProcessStatus | undefined;
  cameraDriver: ProcessStatus | undefined;
  isConnected: boolean;
  launchFile: CameraLaunchFile;
  setLaunchFile: (file: CameraLaunchFile) => void;
  topics: TopicsReport | null;
  lastStopAll: StopAllResult | null;
  startRosCore: () => Promise<void>;
  stopRosCore: () => Promise<void>;
  startCameraDriver: () => Promise<void>;
  stopCameraDriver: () => Promise<void>;
  checkTopics: () => Promise<void>;
  stopAll: () => Promise<void>;
  pending: string | null;
  error: string | null;
  clearError: () => void;
}

export const useRosSystem = (): UseRosSystem => {
  const { connection, applyProcess } = useRealtime();
  const roscore = useProcess('roscore');
  const cameraDriver = useProcess('cameraDriver');
  const { pending, error, run, clearError } = useAsyncAction();
  const [launchFile, setLaunchFile] = useState<CameraLaunchFile>('dabai_u3');
  const [topics, setTopics] = useState<TopicsReport | null>(null);
  const [lastStopAll, setLastStopAll] = useState<StopAllResult | null>(null);

  const startRosCore = useCallback(async () => {
    const status = await run('roscore:start', () => limoService.rosCore.start());
    if (status) applyProcess(status);
  }, [run, applyProcess]);

  const stopRosCore = useCallback(async () => {
    const status = await run('roscore:stop', () => limoService.rosCore.stop());
    if (status) applyProcess(status);
  }, [run, applyProcess]);

  const startCameraDriver = useCallback(async () => {
    const result = await run('camera:start', () => limoService.cameraDriver.start(launchFile));
    if (result) applyProcess(result.process);
  }, [run, applyProcess, launchFile]);

  const stopCameraDriver = useCallback(async () => {
    const result = await run('camera:stop', () => limoService.cameraDriver.stop());
    if (result) applyProcess(result.process);
  }, [run, applyProcess]);

  const checkTopics = useCallback(async () => {
    const report = await run('topics', () => limoService.rosCore.getTopics());
    if (report) setTopics(report);
  }, [run]);

  const stopAll = useCallback(async () => {
    const result = await run('stopAll', () => limoService.system.stopAll());
    if (result) {
      setLastStopAll(result);
      result.processes.forEach(applyProcess);
    }
  }, [run, applyProcess]);

  return {
    roscore,
    cameraDriver,
    isConnected: connection.state === 'connected',
    launchFile,
    setLaunchFile,
    topics,
    lastStopAll,
    startRosCore,
    stopRosCore,
    startCameraDriver,
    stopCameraDriver,
    checkTopics,
    stopAll,
    pending,
    error,
    clearError,
  };
};
