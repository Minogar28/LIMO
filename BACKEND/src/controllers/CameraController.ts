import type { Request, Response } from 'express';
import type { CameraService } from '../services/CameraService';
import { sendSuccess } from './httpResponse';
import {
  cameraControlParamsSchema,
  cameraDeviceQuerySchema,
  cameraResetSchema,
  cameraSetControlSchema,
} from './schemas';

export class CameraController {
  constructor(private readonly cameraService: CameraService) {}

  listDevices = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.cameraService.listDevices());
  };

  getControls = async (req: Request, res: Response): Promise<void> => {
    const { device } = cameraDeviceQuerySchema.parse(req.query);
    sendSuccess(res, await this.cameraService.getSnapshot(device));
  };

  setControl = async (req: Request, res: Response): Promise<void> => {
    const { key } = cameraControlParamsSchema.parse(req.params);
    const { value, device } = cameraSetControlSchema.parse(req.body ?? {});
    sendSuccess(res, await this.cameraService.setControl(key, value, device));
  };

  resetControls = async (req: Request, res: Response): Promise<void> => {
    const { device } = cameraResetSchema.parse(req.body ?? {});
    sendSuccess(res, await this.cameraService.resetToDefaults(device));
  };
}
