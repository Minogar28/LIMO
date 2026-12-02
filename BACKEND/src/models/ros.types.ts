import type { ProcessStatus } from './process.types';

export interface RosConfig {
  rosSetupPath: string;
  workspaceSetupPath: string;
  masterUri: string;
  rosIp: string;
}

export interface TopicsReport {
  topics: string[];
  scanPublished: boolean;
  imageTopics: string[];
  checkedAt: string;
}

export interface LidarLaunchConfig {
  packageName: string;
  launchFile: string;
  args: string[];
}

export interface LidarStatus {
  process: ProcessStatus;
  launchCommand: string;
  /** null si no se comprobó (proceso detenido). */
  scanAlive: boolean | null;
}

export type LidarOrientation = 'front' | 'rear' | 'ambiguous';

export interface LidarCalibrationResult {
  angleDeg: number;
  distanceM: number;
  samples: number;
  orientation: LidarOrientation;
  /** Valor recomendado para `_offset_lidar_rad`, null si es ambiguo. */
  suggestedOffsetRad: number | null;
  warnings: string[];
  measuredAt: string;
}

export const CAMERA_LAUNCH_FILES = ['dabai_u3', 'dabai_dc1'] as const;
export type CameraLaunchFile = (typeof CAMERA_LAUNCH_FILES)[number];

export interface CameraDriverStatus {
  process: ProcessStatus;
  launchFile: CameraLaunchFile | null;
}
