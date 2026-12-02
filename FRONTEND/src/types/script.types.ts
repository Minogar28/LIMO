import type { ProcessStatus } from './process.types';

export interface ScriptInfo {
  id: string;
  name: string;
  description: string;
  fileName: string;
  defaultArgs: string;
  sizeBytes: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScriptWithContent extends ScriptInfo {
  content: string;
}

export interface ScriptCreateRequest {
  name: string;
  description: string;
  fileName: string;
  content: string;
  defaultArgs: string;
}

export type ScriptUpdateRequest = Partial<ScriptCreateRequest>;

export interface ScriptRunRequest {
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

export interface ScriptTelemetry {
  values: Record<string, TelemetryValue>;
  receivedAt: string;
}
