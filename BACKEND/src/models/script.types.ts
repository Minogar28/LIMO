import type { ProcessStatus } from './process.types';

/** Metadatos de un script Python guardado en la biblioteca del panel (en la PC). */
export interface ScriptInfo {
  id: string;
  name: string;
  description: string;
  fileName: string;
  /** Argumentos ROS que se proponen al ejecutarlo (ej. `_v_max:=0.15 _w_max:=0.4`). */
  defaultArgs: string;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScriptCreateDto {
  name: string;
  description: string;
  fileName: string;
  content: string;
  defaultArgs: string;
}

export interface ScriptUpdateDto {
  name?: string;
  description?: string;
  defaultArgs?: string;
  fileName?: string;
  content?: string;
}

export interface ScriptRunDto {
  args: string;
  showWindowOnRobot: boolean;
}

export interface ScriptActiveRun {
  scriptId: string;
  name: string;
  args: string;
  startedAt: string | null;
}

export interface ScriptRunStatus {
  process: ProcessStatus;
  active: ScriptActiveRun | null;
  remoteDir: string;
}

export type TelemetryValue = string | number | boolean | null;

/**
 * Telemetría genérica: cualquier script puede imprimir
 *   @telemetria {"estado": "AVANZAR", "id": 3, "dist_m": 0.82}
 * y el panel la muestra en vivo.
 */
export interface ScriptTelemetry {
  values: Record<string, TelemetryValue>;
  receivedAt: string;
}
