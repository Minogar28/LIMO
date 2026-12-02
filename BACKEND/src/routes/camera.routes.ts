import { Router } from 'express';
import type { CameraController } from '../controllers/CameraController';
import { asyncHandler } from '../middlewares/asyncHandler';

export const createCameraRouter = (controller: CameraController): Router => {
  const router = Router();
  router.get('/devices', asyncHandler(controller.listDevices));
  router.get('/controls', asyncHandler(controller.getControls));
  router.put('/controls/:key', asyncHandler(controller.setControl));
  router.post('/controls/reset', asyncHandler(controller.resetControls));
  return router;
};
