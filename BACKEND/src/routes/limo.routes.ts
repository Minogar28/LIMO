import { Router } from 'express';
import type { LimoController } from '../controllers/LimoController';
import { asyncHandler } from '../middlewares/asyncHandler';

export const createLimoRouter = (controller: LimoController): Router => {
  const router = Router();

  router.get('/processes', asyncHandler(controller.getProcesses));
  router.post('/system/stop-all', asyncHandler(controller.stopAll));

  router.post('/ros/core/start', asyncHandler(controller.startRosCore));
  router.post('/ros/core/stop', asyncHandler(controller.stopRosCore));
  router.get('/ros/topics', asyncHandler(controller.getTopics));

  router.get('/lidar/status', asyncHandler(controller.getLidarStatus));
  router.post('/lidar/start', asyncHandler(controller.startLidar));
  router.post('/lidar/stop', asyncHandler(controller.stopLidar));
  router.post('/lidar/calibrate', asyncHandler(controller.calibrateLidar));

  router.get('/camera-driver/status', asyncHandler(controller.getCameraDriverStatus));
  router.post('/camera-driver/start', asyncHandler(controller.startCameraDriver));
  router.post('/camera-driver/stop', asyncHandler(controller.stopCameraDriver));

  return router;
};
