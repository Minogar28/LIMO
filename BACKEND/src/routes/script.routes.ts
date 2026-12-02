import { Router } from 'express';
import type { ScriptController } from '../controllers/ScriptController';
import { asyncHandler } from '../middlewares/asyncHandler';

export const createScriptRouter = (controller: ScriptController): Router => {
  const router = Router();
  // Rutas fijas antes de /:id.
  router.get('/status', asyncHandler(controller.getStatus));
  router.post('/stop', asyncHandler(controller.stop));
  router.post('/emergency-stop', asyncHandler(controller.emergencyStop));

  router.get('/', asyncHandler(controller.list));
  router.post('/', asyncHandler(controller.create));
  router.get('/:id', asyncHandler(controller.getContent));
  router.put('/:id', asyncHandler(controller.update));
  router.delete('/:id', asyncHandler(controller.remove));
  router.post('/:id/run', asyncHandler(controller.run));
  return router;
};
