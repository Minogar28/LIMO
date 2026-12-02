import type { Request, Response } from 'express';
import type { StreamService } from '../services/StreamService';
import { sendSuccess } from './httpResponse';
import { cameraStreamQuerySchema } from './schemas';

const BOUNDARY = 'limoframe';
/** Si el navegador no consume (pestaña en segundo plano, Wi-Fi lento) se descartan frames. */
const MAX_PENDING_BYTES = 1024 * 1024;
const SSE_KEEPALIVE_MS = 15000;

/**
 * Transporta los streams al navegador:
 *  - Cámara: MJPEG (multipart/x-mixed-replace) → se usa directo en <img src>.
 *  - LiDAR: Server-Sent Events → EventSource en el frontend.
 */
export class StreamController {
  constructor(private readonly streams: StreamService) {}

  listCameraTopics = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.streams.listImageTopics());
  };

  camera = async (req: Request, res: Response): Promise<void> => {
    const options = cameraStreamQuerySchema.parse(req.query);
    await this.streams.assertReady();

    res.writeHead(200, {
      'Content-Type': `multipart/x-mixed-replace; boundary=${BOUNDARY}`,
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      Pragma: 'no-cache',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.socket?.setNoDelay(true);

    const unsubscribe = this.streams.subscribeCamera(options, {
      onData: (jpeg) => {
        if (res.writableLength > MAX_PENDING_BYTES) return;
        res.write(`--${BOUNDARY}\r\nContent-Type: image/jpeg\r\nContent-Length: ${jpeg.length}\r\n\r\n`);
        res.write(jpeg);
        res.write('\r\n');
      },
      onStatus: () => undefined,
      onEnd: () => res.end(),
    });
    req.on('close', unsubscribe);
  };

  lidar = (req: Request, res: Response): void => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 4000\n\n');
    const send = (event: string, data: unknown): void => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    let unsubscribe: (() => void) | null = null;
    const keepAlive = setInterval(() => res.write(': ping\n\n'), SSE_KEEPALIVE_MS);
    const cleanup = (): void => {
      clearInterval(keepAlive);
      unsubscribe?.();
      unsubscribe = null;
    };
    req.on('close', cleanup);

    this.streams
      .assertReady()
      .then(() => {
        if (res.writableEnded || req.destroyed) return;
        send('status', { message: 'Conectando con /scan…' });
        unsubscribe = this.streams.subscribeLidar({
          onData: (frame) => {
            if (res.writableLength <= MAX_PENDING_BYTES) send('scan', frame);
          },
          onStatus: (message) => send('status', { message }),
          onEnd: (reason) => {
            send('status', { message: reason });
            cleanup();
            res.end();
          },
        });
      })
      .catch((error: unknown) => {
        send('status', { message: error instanceof Error ? error.message : String(error) });
        cleanup();
        res.end();
      });
  };
}
