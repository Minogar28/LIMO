import cors from 'cors';
import express, { type Express } from 'express';
import { env } from './config/env';
import type { Controllers } from './container';
import { errorHandler, notFoundHandler } from './middlewares/errorHandler';
import { createApiRouter } from './routes';

export const createApp = (controllers: Controllers): Express => {
  const app = express();
  app.disable('x-powered-by');
  app.use(cors({ origin: env.CLIENT_ORIGIN }));
  // 2 MB: permite subir scripts Python (máx. 1 MB de código) como JSON.
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', createApiRouter(controllers));
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
};
