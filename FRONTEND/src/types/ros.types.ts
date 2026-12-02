import type { ProcessStatus } from './process.types';

export interface TopicsReport {
  topics: string[];
  scanPublished: boolean;
  imageTopics: string[];
  checkedAt: string;
}

export interface LidarStatus {
  process: ProcessStatus;
  launchCommand: string;
  scanAlive: boolean | null;
}

export type LidarOrientation = 'front' | 'rear' | 'ambiguous';

export interface LidarCalibrationResult {
  angleDeg: number;
  distanceM: number;
  samples: number;
  orientation: LidarOrientation;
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
