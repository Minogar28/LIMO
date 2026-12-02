export type CameraControlKey =
  | 'brightness'
  | 'contrast'
  | 'autoExposure'
  | 'exposure'
  | 'autoWhiteBalance'
  | 'whiteBalance';

export type CameraControlType = 'int' | 'bool';

export interface CameraControl {
  key: CameraControlKey;
  label: string;
  deviceName: string;
  type: CameraControlType;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  value: number;
  inactive: boolean;
}

export interface CameraSnapshot {
  device: string;
  controls: CameraControl[];
  unsupported: CameraControlKey[];
  readAt: string;
}

export interface CameraDevice {
  path: string;
  name: string;
}
