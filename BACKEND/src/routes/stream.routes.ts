import { Router } from 'express';
import type { StreamController } from '../controllers/StreamController';
import { asyncHandler } from '../middlewares/asyncHandler';

export const createStreamRouter = (controller: StreamController): Router => {
  const router = Router();
  router.get('/camera/topics', asyncHandler(controller.listCameraTopics));
  router.get('/camera', asyncHandler(controller.camera));
  router.get('/lidar', controller.lidar);
  return router;
};
