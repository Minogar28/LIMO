import { Router } from 'express';
import type { Controllers } from '../container';
import { createCameraRouter } from './camera.routes';
import { createConnectionRouter } from './connection.routes';
import { createLimoRouter } from './limo.routes';
import { createScriptRouter } from './script.routes';
import { createStreamRouter } from './stream.routes';

export const createApiRouter = (controllers: Controllers): Router => {
  const router = Router();
  router.get('/health', (_req, res) => {
    res.json({ success: true, data: { status: 'ok', time: new Date().toISOString() } });
  });
  router.use('/connection', createConnectionRouter(controllers.connection));
  router.use('/camera', createCameraRouter(controllers.camera));
  router.use('/scripts', createScriptRouter(controllers.scripts));
  router.use('/stream', createStreamRouter(controllers.stream));
  router.use('/', createLimoRouter(controllers.limo));
  return router;
};
