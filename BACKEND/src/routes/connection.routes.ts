import { Router } from 'express';
import type { ConnectionController } from '../controllers/ConnectionController';
import { asyncHandler } from '../middlewares/asyncHandler';

export const createConnectionRouter = (controller: ConnectionController): Router => {
  const router = Router();
  router.get('/status', controller.getStatus);
  router.get('/defaults', controller.getDefaults);
  router.post('/connect', asyncHandler(controller.connect));
  router.post('/disconnect', asyncHandler(controller.disconnect));
  return router;
};
