export type ProcessName = 'roscore' | 'lidar' | 'cameraDriver' | 'userScript';

export type ProcessState = 'running' | 'external' | 'stopped' | 'unknown';

export interface ProcessStatus {
  name: ProcessName;
  label: string;
  state: ProcessState;
  pid: number | null;
  updatedAt: string;
}

export interface StopAllResult {
  stopped: ProcessName[];
  failed: Array<{ name: ProcessName; message: string }>;
  processes: ProcessStatus[];
}

export const isProcessActive = (status: ProcessStatus | undefined): boolean =>
  status?.state === 'running' || status?.state === 'external';
