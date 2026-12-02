import { AppError } from '../models/AppError';
import { isActiveState } from '../models/process.types';
import type { CameraDriverStatus, CameraLaunchFile } from '../models/ros.types';
import type { ConnectionService } from './ConnectionService';
import type { RemoteProcessService } from './RemoteProcessService';
import type { RosCoreService } from './RosCoreService';
import type { RosCommandBuilder } from './ros/RosCommandBuilder';

/** Caso de uso: Paso 3, driver ROS de la cámara Orbbec DaBai (astra_camera). */
export class CameraDriverService {
  private launchFile: CameraLaunchFile | null = null;

  constructor(
    private readonly connection: ConnectionService,
    private readonly processes: RemoteProcessService,
    private readonly rosCore: RosCoreService,
    private readonly ros: RosCommandBuilder,
    private readonly launchPackage: string,
  ) {}

  async start(launchFile: CameraLaunchFile): Promise<CameraDriverStatus> {
    await this.rosCore.assertMasterAvailable();

    const current = await this.processes.status('cameraDriver');
    if (isActiveState(current.state)) {
      return { process: current, launchFile: this.launchFile };
    }

    const script = this.ros.withEnvironment(this.ros.roslaunch(this.launchPackage, `${launchFile}.launch`));
    const result = await this.processes.start('cameraDriver', script);
    this.launchFile = launchFile;
    return { process: result.status, launchFile };
  }

  async stop(): Promise<CameraDriverStatus> {
    this.connection.assertConnected();
    const statuses = await this.processes.statusAll();
    const script = statuses.find((item) => item.name === 'userScript');
    if (script && isActiveState(script.state)) {
      throw AppError.precondition('Hay un script Python en ejecución que puede usar la cámara. Detén el script primero (Parte 3).');
    }
    const result = await this.processes.stop('cameraDriver');
    this.launchFile = null;
    return { process: result.status, launchFile: null };
  }

  async getStatus(): Promise<CameraDriverStatus> {
    this.connection.assertConnected();
    return { process: await this.processes.status('cameraDriver'), launchFile: this.launchFile };
  }
}
