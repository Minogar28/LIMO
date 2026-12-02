import { AppError } from '../models/AppError';
import { isActiveState, type ProcessName, type ProcessStatus } from '../models/process.types';
import type { RemoteShell } from '../models/remoteShell';
import type { TopicsReport } from '../models/ros.types';
import type { ConnectionService } from './ConnectionService';
import type { RemoteProcessService } from './RemoteProcessService';
import type { RosCommandBuilder } from './ros/RosCommandBuilder';

const DEPENDENTS: readonly ProcessName[] = ['userScript', 'cameraDriver', 'lidar'];
const IMAGE_TOPIC_PREFERENCE = ['/camera/color/image_raw', '/camera/rgb/image_raw'];

/** Paso 1 (roscore) y Paso 4 (verificación de tópicos). */
export class RosCoreService {
  constructor(
    private readonly connection: ConnectionService,
    private readonly processes: RemoteProcessService,
    private readonly shell: RemoteShell,
    private readonly ros: RosCommandBuilder,
  ) {}

  async start(): Promise<ProcessStatus> {
    this.connection.assertConnected();
    const current = await this.processes.status('roscore');
    if (isActiveState(current.state)) return current;

    const result = await this.processes.start('roscore', this.ros.withEnvironment('exec roscore'));
    await this.waitForMaster();
    return result.status;
  }

  async stop(): Promise<ProcessStatus> {
    this.connection.assertConnected();
    const statuses = await this.processes.statusAll();
    const blocking = statuses.filter(
      (item) => DEPENDENTS.includes(item.name) && isActiveState(item.state),
    );
    if (blocking.length > 0) {
      throw AppError.precondition(
        `Detén primero: ${blocking.map((item) => item.label).join(', ')}. Otros nodos dependen de roscore.`,
        { blocking: blocking.map((item) => item.name) },
      );
    }
    return (await this.processes.stop('roscore')).status;
  }

  /** Regla de negocio reutilizada por LiDAR, cámara, scripts y streams. */
  async assertMasterAvailable(): Promise<void> {
    this.connection.assertConnected();
    if (!(await this.processes.isActive('roscore'))) {
      throw AppError.precondition('roscore no está corriendo. Inícialo primero (Paso 1).');
    }
  }

  async listTopics(): Promise<TopicsReport> {
    await this.assertMasterAvailable();
    const { stdout, stderr, exitCode } = await this.shell.exec(
      this.ros.withEnvironment('timeout 10 rostopic list'),
      { timeoutMs: 15000 },
    );
    if (exitCode !== 0) {
      throw AppError.remoteCommandFailed('No se pudo listar los tópicos ROS.', { stderr });
    }
    const topics = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('/'))
      .sort();

    const imageTopics = topics
      .filter((topic) => topic.endsWith('image_raw') && !topic.includes('depth'))
      .sort((a, b) => rank(a) - rank(b));

    return {
      topics,
      scanPublished: topics.includes('/scan'),
      imageTopics,
      checkedAt: new Date().toISOString(),
    };
  }

  private async waitForMaster(): Promise<void> {
    const script = this.ros.withEnvironment(
      'for i in $(seq 1 30); do rosnode list >/dev/null 2>&1 && { echo READY; exit 0; }; sleep 0.5; done; echo TIMEOUT',
    );
    const { stdout } = await this.shell.exec(script, { timeoutMs: 40000 });
    if (!stdout.includes('READY')) {
      throw AppError.remoteCommandFailed('roscore se lanzó pero el master no respondió a tiempo.');
    }
  }
}

const rank = (topic: string): number => {
  const index = IMAGE_TOPIC_PREFERENCE.indexOf(topic);
  return index === -1 ? IMAGE_TOPIC_PREFERENCE.length : index;
};
