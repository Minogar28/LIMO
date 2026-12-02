import type { Request, Response } from 'express';
import type { CameraDriverService } from '../services/CameraDriverService';
import type { LidarService } from '../services/LidarService';
import type { RosCoreService } from '../services/RosCoreService';
import type { SystemService } from '../services/SystemService';
import { sendSuccess } from './httpResponse';
import { cameraDriverStartSchema } from './schemas';

/**
 * Capa de presentación del robot (ROS). Solo valida entrada y delega:
 * no contiene reglas de negocio ni comandos SSH.
 */
export class LimoController {
  constructor(
    private readonly system: SystemService,
    private readonly rosCore: RosCoreService,
    private readonly lidar: LidarService,
    private readonly cameraDriver: CameraDriverService,
  ) {}

  // ─── Sistema ─────────────────────────────────────────────
  getProcesses = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.system.getProcesses());
  };

  stopAll = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.system.stopAll());
  };

  // ─── Paso 1: roscore ─────────────────────────────────────
  startRosCore = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.rosCore.start());
  };

  stopRosCore = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.rosCore.stop());
  };

  getTopics = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.rosCore.listTopics());
  };

  // ─── Paso 2: base + LiDAR ────────────────────────────────
  startLidar = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.lidar.start());
  };

  stopLidar = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.lidar.stop());
  };

  getLidarStatus = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.lidar.getStatus());
  };

  calibrateLidar = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.lidar.calibrate());
  };

  // ─── Paso 3: driver de cámara ────────────────────────────
  startCameraDriver = async (req: Request, res: Response): Promise<void> => {
    const { launchFile } = cameraDriverStartSchema.parse(req.body ?? {});
    sendSuccess(res, await this.cameraDriver.start(launchFile));
  };

  stopCameraDriver = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.cameraDriver.stop());
  };

  getCameraDriverStatus = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.cameraDriver.getStatus());
  };
}
