import type {
  CameraControlKey,
  CameraDevice,
  CameraDriverStatus,
  CameraLaunchFile,
  CameraSnapshot,
  ConnectionDefaults,
  ConnectionStatus,
  ConnectRequest,
  LidarCalibrationResult,
  LidarStatus,
  ProcessStatus,
  ScriptCreateRequest,
  ScriptInfo,
  ScriptRunRequest,
  ScriptRunStatus,
  ScriptUpdateRequest,
  ScriptWithContent,
  StopAllResult,
  TopicsReport,
} from '@/types';
import { apiClient } from './apiClient';

/**
 * Único punto del frontend que conoce las URLs del backend.
 * Los hooks llaman a estas funciones; los componentes nunca.
 */
export const limoService = {
  // ─── Conexión SSH ────────────────────────────────────────
  connection: {
    getStatus: () => apiClient.get<ConnectionStatus>('/connection/status'),
    getDefaults: () => apiClient.get<ConnectionDefaults>('/connection/defaults'),
    connect: (request: ConnectRequest) =>
      apiClient.post<ConnectionStatus, ConnectRequest>('/connection/connect', request),
    disconnect: () => apiClient.post<ConnectionStatus>('/connection/disconnect'),
  },

  // ─── Sistema / procesos ──────────────────────────────────
  system: {
    getProcesses: () => apiClient.get<ProcessStatus[]>('/processes'),
    stopAll: () => apiClient.post<StopAllResult>('/system/stop-all'),
  },

  // ─── Paso 1: roscore + tópicos ───────────────────────────
  rosCore: {
    start: () => apiClient.post<ProcessStatus>('/ros/core/start'),
    stop: () => apiClient.post<ProcessStatus>('/ros/core/stop'),
    getTopics: () => apiClient.get<TopicsReport>('/ros/topics'),
  },

  // ─── Paso 2: base + LiDAR ────────────────────────────────
  lidar: {
    getStatus: () => apiClient.get<LidarStatus>('/lidar/status'),
    start: () => apiClient.post<LidarStatus>('/lidar/start'),
    stop: () => apiClient.post<LidarStatus>('/lidar/stop'),
    calibrate: () => apiClient.post<LidarCalibrationResult>('/lidar/calibrate'),
  },

  // ─── Paso 3: driver de cámara ────────────────────────────
  cameraDriver: {
    getStatus: () => apiClient.get<CameraDriverStatus>('/camera-driver/status'),
    start: (launchFile: CameraLaunchFile) =>
      apiClient.post<CameraDriverStatus, { launchFile: CameraLaunchFile }>('/camera-driver/start', { launchFile }),
    stop: () => apiClient.post<CameraDriverStatus>('/camera-driver/stop'),
  },

  // ─── Parte 3: biblioteca de scripts Python ───────────────
  scripts: {
    list: () => apiClient.get<ScriptInfo[]>('/scripts'),
    get: (id: string) => apiClient.get<ScriptWithContent>(`/scripts/${id}`),
    create: (request: ScriptCreateRequest) => apiClient.post<ScriptInfo, ScriptCreateRequest>('/scripts', request),
    update: (id: string, request: ScriptUpdateRequest) =>
      apiClient.put<ScriptInfo, ScriptUpdateRequest>(`/scripts/${id}`, request),
    remove: (id: string) => apiClient.delete<{ id: string }>(`/scripts/${id}`),
    run: (id: string, request: ScriptRunRequest) =>
      apiClient.post<ScriptRunStatus, ScriptRunRequest>(`/scripts/${id}/run`, request),
    getStatus: () => apiClient.get<ScriptRunStatus>('/scripts/status'),
    stop: () => apiClient.post<ScriptRunStatus>('/scripts/stop'),
    emergencyStop: () => apiClient.post<ScriptRunStatus>('/scripts/emergency-stop'),
  },

  // ─── Sensores en vivo (cámara MJPEG + LiDAR SSE) ─────────
  stream: {
    getCameraTopics: () => apiClient.get<string[]>('/stream/camera/topics'),
    /** URL para <img src>: el navegador recibe MJPEG directamente. */
    cameraUrl: (topic: string, options: { width: number; fps: number; quality: number; nonce: number }) =>
      `/api/stream/camera?${new URLSearchParams({
        topic,
        width: String(options.width),
        fps: String(options.fps),
        quality: String(options.quality),
        t: String(options.nonce),
      }).toString()}`,
    /** URL para EventSource (Server-Sent Events). */
    lidarUrl: () => '/api/stream/lidar',
  },

  // ─── Cámara: parámetros de hardware (v4l2-ctl) ───────────
  camera: {
    listDevices: () => apiClient.get<CameraDevice[]>('/camera/devices'),
    getControls: (device: string) => apiClient.get<CameraSnapshot>('/camera/controls', { device }),
    setControl: (device: string, key: CameraControlKey, value: number) =>
      apiClient.put<CameraSnapshot, { value: number; device: string }>(`/camera/controls/${key}`, { value, device }),
    resetControls: (device: string) =>
      apiClient.post<CameraSnapshot, { device: string }>('/camera/controls/reset', { device }),
  },
};
