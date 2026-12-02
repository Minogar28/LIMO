export const PROCESS_NAMES = ['roscore', 'lidar', 'cameraDriver', 'userScript'] as const;
export type ProcessName = (typeof PROCESS_NAMES)[number];

/**
 * running  → lanzado por el panel (PID conocido)
 * external → corriendo en el robot pero lanzado a mano (ej. desde una terminal)
 * stopped  → no está corriendo
 * unknown  → sin conexión SSH, no se puede saber
 */
export type ProcessState = 'running' | 'external' | 'stopped' | 'unknown';

export interface ProcessStatus {
  name: ProcessName;
  label: string;
  state: ProcessState;
  pid: number | null;
  updatedAt: string;
}

export interface ProcessDefinition {
  name: ProcessName;
  label: string;
  /** Patrón para `pgrep -f` (con truco de corchetes para no detectarse a sí mismo). */
  detectPattern: string;
  /** Patrón (regex extendida) para detener una instancia lanzada desde una terminal. */
  stopPattern: string;
}

export type ProcessRegistry = Readonly<Record<ProcessName, ProcessDefinition>>;

export type ProcessStartOutcome = 'started' | 'already_running';

export interface ProcessStartResult {
  outcome: ProcessStartOutcome;
  status: ProcessStatus;
}

export type ProcessStopOutcome = 'stopped' | 'not_running';

export interface ProcessStopResult {
  outcome: ProcessStopOutcome;
  status: ProcessStatus;
}

export type ProcessChangeEvent =
  | { action: 'started'; name: ProcessName; pid: number | null }
  | { action: 'stopped'; name: ProcessName };

export const isActiveState = (state: ProcessState): boolean =>
  state === 'running' || state === 'external';
