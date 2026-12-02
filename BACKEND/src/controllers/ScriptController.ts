import type { Request, Response } from 'express';
import { AppError } from '../models/AppError';
import type { ScriptLibraryService } from '../services/ScriptLibraryService';
import type { ScriptRunnerService } from '../services/ScriptRunnerService';
import { sendSuccess } from './httpResponse';
import { scriptCreateSchema, scriptIdParamsSchema, scriptRunSchema, scriptUpdateSchema } from './schemas';

/** Parte 3: biblioteca de scripts Python (CRUD en la PC) + ejecución en el robot. */
export class ScriptController {
  constructor(
    private readonly library: ScriptLibraryService,
    private readonly runner: ScriptRunnerService,
  ) {}

  list = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.library.list());
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const dto = scriptCreateSchema.parse(req.body ?? {});
    sendSuccess(res, await this.library.create(dto), 201);
  };

  getContent = async (req: Request, res: Response): Promise<void> => {
    const { id } = scriptIdParamsSchema.parse(req.params);
    const [info, content] = await Promise.all([this.library.get(id), this.library.getContent(id)]);
    sendSuccess(res, { ...info, content });
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = scriptIdParamsSchema.parse(req.params);
    const dto = scriptUpdateSchema.parse(req.body ?? {});
    sendSuccess(res, await this.library.update(id, dto));
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = scriptIdParamsSchema.parse(req.params);
    if (this.runner.getActiveScriptId() === id) {
      throw AppError.conflict('Detén el script antes de eliminarlo de la biblioteca.');
    }
    await this.library.remove(id);
    sendSuccess(res, { id });
  };

  run = async (req: Request, res: Response): Promise<void> => {
    const { id } = scriptIdParamsSchema.parse(req.params);
    const dto = scriptRunSchema.parse(req.body ?? {});
    sendSuccess(res, await this.runner.run(id, dto));
  };

  getStatus = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.runner.getStatus());
  };

  stop = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.runner.stop());
  };

  emergencyStop = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.runner.emergencyStop());
  };
}
