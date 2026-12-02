import type { Request, Response } from 'express';
import type { ConnectionService } from '../services/ConnectionService';
import { sendSuccess } from './httpResponse';
import { connectSchema } from './schemas';

export class ConnectionController {
  constructor(private readonly connectionService: ConnectionService) {}

  getStatus = (_req: Request, res: Response): void => {
    sendSuccess(res, this.connectionService.getStatus());
  };

  getDefaults = (_req: Request, res: Response): void => {
    sendSuccess(res, this.connectionService.getDefaults());
  };

  connect = async (req: Request, res: Response): Promise<void> => {
    const dto = connectSchema.parse(req.body ?? {});
    sendSuccess(res, await this.connectionService.connect(dto));
  };

  disconnect = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.connectionService.disconnect());
  };
}
