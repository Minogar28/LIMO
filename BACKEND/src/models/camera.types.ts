/** Claves lógicas: independientes del nombre real que use cada driver/kernel. */
export const CAMERA_CONTROL_KEYS = [
  'brightness',
  'contrast',
  'autoExposure',
  'exposure',
  'autoWhiteBalance',
  'whiteBalance',
] as const;
export type CameraControlKey = (typeof CAMERA_CONTROL_KEYS)[number];

export type CameraControlType = 'int' | 'bool';

export interface CameraControl {
  key: CameraControlKey;
  label: string;
  /** Nombre real en v4l2 (ej. exposure_time_absolute). */
  deviceName: string;
  type: CameraControlType;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  value: number;
  /** El driver lo marca como inactivo (p.ej. exposición con auto activado). */
  inactive: boolean;
}

export interface CameraSnapshot {
  device: string;
  controls: CameraControl[];
  /** Controles lógicos que la cámara no expone. */
  unsupported: CameraControlKey[];
  readAt: string;
}

export interface CameraDevice {
  path: string;
  name: string;
}

/** Control tal como lo reporta `v4l2-ctl --list-ctrls-menus`. */
export interface RawV4l2Control {
  name: string;
  type: string;
  min: number | null;
  max: number | null;
  step: number | null;
  defaultValue: number | null;
  value: number | null;
  flags: string[];
  menu: Array<{ value: number; label: string }>;
}
