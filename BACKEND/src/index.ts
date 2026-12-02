import { createServer } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { buildContainer } from './container';

const container = buildContainer();
const app = createApp(container.controllers);
const server = createServer(app);

container.gateway.attach(server, '/ws');
container.services.realtime.start();

server.listen(env.PORT, env.HOST, () => {
  console.log(`🤖 LIMO Panel API   → http://${env.HOST}:${env.PORT}/api`);
  console.log(`🔌 WebSocket        → ws://${env.HOST}:${env.PORT}/ws`);
});

let shuttingDown = false;
const shutdown = async (signal: string): Promise<void> => {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n${signal} recibido. Cerrando... (los nodos ROS siguen corriendo en el robot)`);
  container.services.realtime.stop();
  container.gateway.close();
  await container.services.connection.disconnect().catch(() => undefined);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 3000).unref();
};

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
