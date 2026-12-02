import { isActiveState, type ProcessName, type ProcessStatus } from '../models/process.types';
import type { ConnectionService } from './ConnectionService';
import type { RemoteProcessService } from './RemoteProcessService';

/** Orden inverso al de arranque: script → cámara → LiDAR → roscore. */
const SHUTDOWN_ORDER: readonly ProcessName[] = ['userScript', 'cameraDriver', 'lidar', 'roscore'];

export interface StopAllResult {
  stopped: ProcessName[];
  failed: Array<{ name: ProcessName; message: string }>;
  processes: ProcessStatus[];
}

/** Caso de uso: apagado ordenado de todo (lanzado por el panel o desde terminales). */
export class SystemService {
  constructor(
    private readonly connection: ConnectionService,
    private readonly processes: RemoteProcessService,
  ) {}

  async getProcesses(): Promise<ProcessStatus[]> {
    this.connection.assertConnected();
    return this.processes.statusAll();
  }

  async stopAll(): Promise<StopAllResult> {
    this.connection.assertConnected();
    const initial = await this.processes.statusAll();
    const stopped: ProcessName[] = [];
    const failed: StopAllResult['failed'] = [];

    for (const name of SHUTDOWN_ORDER) {
      const status = initial.find((item) => item.name === name);
      if (!status || !isActiveState(status.state)) continue;
      try {
        const result = await this.processes.stop(name);
        if (result.outcome === 'stopped') stopped.push(name);
      } catch (error) {
        failed.push({ name, message: error instanceof Error ? error.message : String(error) });
      }
    }
    return { stopped, failed, processes: await this.processes.statusAll() };
  }
}
