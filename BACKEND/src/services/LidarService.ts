import { AppError } from '../models/AppError';
import { isActiveState } from '../models/process.types';
import type { RemoteShell } from '../models/remoteShell';
import type {
  LidarCalibrationResult,
  LidarLaunchConfig,
  LidarOrientation,
  LidarStatus,
} from '../models/ros.types';
import type { ConnectionService } from './ConnectionService';
import type { RemoteProcessService } from './RemoteProcessService';
import type { RosCoreService } from './RosCoreService';
import type { RosCommandBuilder } from './ros/RosCommandBuilder';

/** Regla de la guía: ~0° → offset 0.0 ; ~180° → offset 3.14159. */
const FRONT_TOLERANCE_DEG = 45;
const REAR_THRESHOLD_DEG = 135;
const OFFSET_REAR_RAD = 3.14159;
const EXPECTED_BOX_DISTANCE = { min: 0.3, max: 1.2 };

/**
 * Script de calibración del Paso 4 (misma lógica que el one-liner original),
 * con dos mejoras: descarta lecturas < range_min (los 0.0 inválidos que
 * daban un falso mínimo) y imprime una línea fácil de parsear.
 */
const CALIBRATION_PY = [
  'import rospy, numpy as np',
  'from sensor_msgs.msg import LaserScan',
  "rospy.init_node('limo_panel_lidar_calib', anonymous=True, disable_signals=True)",
  "m = rospy.wait_for_message('/scan', LaserScan, timeout=8.0)",
  'r = np.array(m.ranges, dtype=float)',
  'r[~np.isfinite(r)] = 99.0',
  'r[r < max(m.range_min, 0.01)] = 99.0',
  'i = int(r.argmin())',
  "print('CALIB_RESULT angle_deg=%.4f dist_m=%.4f samples=%d' % (np.degrees(m.angle_min + i * m.angle_increment), r[i], len(r)))",
].join('\n');

/** Caso de uso: Paso 2 (base móvil + LiDAR) y calibración de orientación. */
export class LidarService {
  constructor(
    private readonly connection: ConnectionService,
    private readonly processes: RemoteProcessService,
    private readonly rosCore: RosCoreService,
    private readonly shell: RemoteShell,
    private readonly ros: RosCommandBuilder,
    private readonly launch: LidarLaunchConfig,
  ) {}

  launchCommand(): string {
    return ['roslaunch', this.launch.packageName, this.launch.launchFile, ...this.launch.args].join(' ');
  }

  async start(): Promise<LidarStatus> {
    // Regla: hay conexión SSH y roscore está arriba antes de lanzar el LiDAR.
    await this.rosCore.assertMasterAvailable();

    const current = await this.processes.status('lidar');
    if (isActiveState(current.state)) {
      return { process: current, launchCommand: this.launchCommand(), scanAlive: null };
    }

    const script = this.ros.withEnvironment(
      this.ros.roslaunch(this.launch.packageName, this.launch.launchFile, this.launch.args),
    );
    const result = await this.processes.start('lidar', script);
    return { process: result.status, launchCommand: this.launchCommand(), scanAlive: null };
  }

  async stop(): Promise<LidarStatus> {
    this.connection.assertConnected();
    const statuses = await this.processes.statusAll();
    const script = statuses.find((item) => item.name === 'userScript');
    if (script && isActiveState(script.state)) {
      throw AppError.precondition(
        'Hay un script Python en ejecución que puede usar /scan. Detén el script antes de apagar el LiDAR.',
      );
    }
    const result = await this.processes.stop('lidar');
    return { process: result.status, launchCommand: this.launchCommand(), scanAlive: null };
  }

  async getStatus(): Promise<LidarStatus> {
    this.connection.assertConnected();
    const process = await this.processes.status('lidar');
    let scanAlive: boolean | null = null;

    if (isActiveState(process.state) && (await this.processes.isActive('roscore'))) {
      const { stdout } = await this.shell.exec(
        this.ros.withEnvironment(
          'timeout 6 rostopic echo -n 1 /scan/header/seq >/dev/null 2>&1 && echo ALIVE || echo NO_DATA',
        ),
        { timeoutMs: 12000 },
      );
      scanAlive = stdout.includes('ALIVE');
    }
    return { process, launchCommand: this.launchCommand(), scanAlive };
  }

  /** Paso 4: caja a ~0.6 m al frente → ¿el mínimo del scan está en 0° o en 180°? */
  async calibrate(): Promise<LidarCalibrationResult> {
    await this.rosCore.assertMasterAvailable();
    if (!(await this.processes.isActive('lidar'))) {
      throw AppError.precondition('El LiDAR no está corriendo. Inícialo primero (Paso 2).');
    }

    const script = this.ros.withEnvironment(`timeout 15 python3 - <<'PY'\n${CALIBRATION_PY}\nPY`);
    const { stdout, stderr } = await this.shell.exec(script, { timeoutMs: 25000 });
    const match = /CALIB_RESULT angle_deg=(-?[\d.]+) dist_m=(-?[\d.]+) samples=(\d+)/.exec(stdout);
    if (!match) {
      throw AppError.remoteCommandFailed('No se recibió ningún mensaje en /scan para calibrar.', {
        stderr: stderr.trim().split('\n').slice(-10).join('\n'),
      });
    }

    const angleDeg = normalizeDegrees(Number(match[1]));
    const distanceM = Number(match[2]);
    const samples = Number(match[3]);
    const orientation = classifyOrientation(angleDeg);
    const warnings: string[] = [];

    if (distanceM >= 99) {
      warnings.push('Ninguna lectura válida: revisa que el LiDAR esté girando y sin obstrucciones.');
    } else if (distanceM < EXPECTED_BOX_DISTANCE.min || distanceM > EXPECTED_BOX_DISTANCE.max) {
      warnings.push(
        `El objeto más cercano está a ${distanceM.toFixed(2)} m. Coloca la caja a ~0.6 m justo delante y despeja el entorno.`,
      );
    }
    if (orientation === 'ambiguous') {
      warnings.push('El ángulo no está cerca de 0° ni de 180°: la caja puede no estar centrada al frente.');
    }

    return {
      angleDeg,
      distanceM,
      samples,
      orientation,
      suggestedOffsetRad: orientation === 'front' ? 0 : orientation === 'rear' ? OFFSET_REAR_RAD : null,
      warnings,
      measuredAt: new Date().toISOString(),
    };
  }
}

const normalizeDegrees = (angle: number): number => {
  const wrapped = ((((angle + 180) % 360) + 360) % 360) - 180;
  return Math.round(wrapped * 100) / 100;
};

const classifyOrientation = (angleDeg: number): LidarOrientation => {
  const absolute = Math.abs(angleDeg);
  if (absolute <= FRONT_TOLERANCE_DEG) return 'front';
  if (absolute >= REAR_THRESHOLD_DEG) return 'rear';
  return 'ambiguous';
};
