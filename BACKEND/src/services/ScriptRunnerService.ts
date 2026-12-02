import { AppError } from '../models/AppError';
import { isActiveState } from '../models/process.types';
import type { RemoteShell } from '../models/remoteShell';
import type {
  ScriptActiveRun,
  ScriptRunDto,
  ScriptRunStatus,
  ScriptTelemetry,
  TelemetryValue,
} from '../models/script.types';
import { remotePath, shQuote } from '../utils/shell';
import type { ConnectionService } from './ConnectionService';
import type { RemoteProcessService } from './RemoteProcessService';
import type { RosCoreService } from './RosCoreService';
import { SCRIPT_ARGS_REGEX, type ScriptLibraryService } from './ScriptLibraryService';
import type { RosCommandBuilder } from './ros/RosCommandBuilder';

const TELEMETRY_PREFIX = '@telemetria ';
const MAX_ARGS_LENGTH = 600;

/** Compatibilidad con el seguidor de personas: "SEGUIR | rumbo=3.2 deg | dist=1.52 m | F=1.40 m | v=0.05 w=0.06 | avanzando" */
const LEGACY_FOLLOWER_REGEX =
  /(DETENIDO|SEGUIR|PERDIDO) \| rumbo=([^|]+) \| dist=([^|]+) \| F=([^|]+) \| v=(-?[\d.]+) w=(-?[\d.]+) \| ?(.*)$/;

/**
 * Caso de uso: Parte 3. Ejecuta en el robot cualquier script de la biblioteca:
 * lo sube por SFTP a <PANEL_REMOTE_DIR>/scripts/<id>.py y lo lanza como proceso
 * desacoplado (mismo mecanismo que roscore/LiDAR: PID, logs, SIGINT al detener).
 * Solo puede haber un script corriendo a la vez (todos comparten /cmd_vel).
 */
export class ScriptRunnerService {
  private active: ScriptActiveRun | null = null;
  private lastTelemetry: ScriptTelemetry | null = null;

  constructor(
    private readonly connection: ConnectionService,
    private readonly processes: RemoteProcessService,
    private readonly rosCore: RosCoreService,
    private readonly shell: RemoteShell,
    private readonly ros: RosCommandBuilder,
    private readonly library: ScriptLibraryService,
    private readonly remoteDir: string,
    private readonly cmdVelTopic: string,
  ) {}

  async run(scriptId: string, dto: ScriptRunDto): Promise<ScriptRunStatus> {
    await this.rosCore.assertMasterAvailable();
    const info = await this.library.get(scriptId);
    const args = parseArgs(dto.args);

    const current = await this.processes.status('userScript');
    if (isActiveState(current.state)) {
      throw AppError.conflict('Ya hay un script en ejecución. Detenlo antes de lanzar otro.');
    }

    await this.uploadToRobot(scriptId);
    const result = await this.processes.start('userScript', this.buildLaunchScript(scriptId, args, dto.showWindowOnRobot));
    this.active = { scriptId, name: info.name, args: args.join(' '), startedAt: new Date().toISOString() };
    this.lastTelemetry = null;
    return { process: result.status, active: this.active, remoteDir: this.remoteDir };
  }

  async stop(): Promise<ScriptRunStatus> {
    this.connection.assertConnected();
    // SIGINT → rospy.on_shutdown del script (debería publicar velocidad cero).
    const result = await this.processes.stop('userScript');
    this.active = null;
    return { process: result.status, active: null, remoteDir: this.remoteDir };
  }

  /**
   * Parada de emergencia: mientras se detiene el script, publica Twist en cero
   * a 20 Hz durante 3 s para que la base no siga con la última orden.
   */
  async emergencyStop(): Promise<ScriptRunStatus> {
    this.connection.assertConnected();
    const zero = (async () => {
      if (!(await this.processes.isActive('roscore'))) return;
      const command = `timeout 3 rostopic pub -r 20 ${this.cmdVelTopic} geometry_msgs/Twist '{}' >/dev/null 2>&1; true`;
      await this.shell.exec(this.ros.withEnvironment(command), { timeoutMs: 10000 });
    })();
    const [status] = await Promise.all([this.stop(), zero.catch(() => undefined)]);
    return status;
  }

  async getStatus(): Promise<ScriptRunStatus> {
    this.connection.assertConnected();
    const process = await this.processes.status('userScript');
    if (!isActiveState(process.state)) {
      this.active = null;
    } else if (!this.active) {
      // El backend se reinició con un script corriendo: lo identifica por su ruta.
      this.active = await this.detectRunning();
    }
    return { process, active: this.active, remoteDir: this.remoteDir };
  }

  getActiveScriptId(): string | null {
    return this.active?.scriptId ?? null;
  }

  getLastTelemetry(): ScriptTelemetry | null {
    return this.lastTelemetry;
  }

  /** Interpreta una línea del log del script. Devuelve telemetría si la línea la contiene. */
  parseTelemetry(line: string): ScriptTelemetry | null {
    const index = line.indexOf(TELEMETRY_PREFIX);
    let values: Record<string, TelemetryValue> | null = null;

    if (index !== -1) {
      values = parseJsonObject(line.slice(index + TELEMETRY_PREFIX.length));
    } else {
      const legacy = LEGACY_FOLLOWER_REGEX.exec(line);
      if (legacy) {
        values = {
          estado: legacy[1] ?? null,
          rumbo: legacy[2]?.trim() ?? null,
          distancia: legacy[3]?.trim() ?? null,
          frente_min: legacy[4]?.trim() ?? null,
          v: Number(legacy[5]),
          w: Number(legacy[6]),
          motivo: (legacy[7] ?? '').trim(),
        };
      }
    }
    if (!values) return null;
    this.lastTelemetry = { values, receivedAt: new Date().toISOString() };
    return this.lastTelemetry;
  }

  private async uploadToRobot(scriptId: string): Promise<void> {
    const prepared = await this.shell.exec(`D=${remotePath(this.remoteDir)}\nmkdir -p "$D/scripts" && echo READY`);
    if (!prepared.stdout.includes('READY')) {
      throw AppError.remoteCommandFailed('No se pudo crear la carpeta de scripts en el robot.', { stderr: prepared.stderr });
    }
    // SFTP: las rutas relativas parten del $HOME del usuario SSH.
    const base = this.remoteDir.startsWith('~/') ? this.remoteDir.slice(2) : this.remoteDir;
    await this.shell.uploadFile(this.library.localPath(scriptId), `${base}/scripts/${scriptId}.py`);
  }

  private buildLaunchScript(scriptId: string, args: string[], showWindowOnRobot: boolean): string {
    const lines = [
      `D=${remotePath(this.remoteDir)}`,
      // Sin X11 por SSH: cv2.imshow solo funciona en la pantalla física del robot.
      showWindowOnRobot ? 'export DISPLAY=:0 XAUTHORITY="$HOME/.Xauthority"' : 'unset DISPLAY',
      'cd "$D/scripts"',
      `exec python3 -u "$D/scripts/${scriptId}.py" ${args.map(shQuote).join(' ')}`.trim(),
    ];
    return this.ros.withEnvironment(lines.join('\n'));
  }

  private async detectRunning(): Promise<ScriptActiveRun | null> {
    const { stdout } = await this.shell.exec(`pgrep -af ${shQuote('[s]cripts/[a-z0-9-]+[.]py')} || true`, { timeoutMs: 8000 });
    const match = /scripts\/([a-z0-9-]+)\.py\s*(.*)$/m.exec(stdout);
    if (!match?.[1]) return null;
    const scriptId = match[1];
    const name = await this.library
      .get(scriptId)
      .then((info) => info.name)
      .catch(() => `${scriptId}.py`);
    return { scriptId, name, args: (match[2] ?? '').trim(), startedAt: null };
  }
}

const parseArgs = (raw: string): string[] => {
  const trimmed = raw.trim();
  if (trimmed.length > MAX_ARGS_LENGTH) throw AppError.badRequest('Los argumentos son demasiado largos.');
  if (!SCRIPT_ARGS_REGEX.test(trimmed)) {
    throw AppError.badRequest('Argumentos inválidos. Usa el formato _param:=valor separado por espacios.');
  }
  return trimmed.split(/\s+/).filter((arg) => arg.length > 0);
};

const parseJsonObject = (raw: string): Record<string, TelemetryValue> | null => {
  try {
    const parsed: unknown = JSON.parse(raw.trim());
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    const values: Record<string, TelemetryValue> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>).slice(0, 24)) {
      if (value === null || ['string', 'number', 'boolean'].includes(typeof value)) {
        values[key] = value as TelemetryValue;
      } else {
        values[key] = JSON.stringify(value).slice(0, 120);
      }
    }
    return values;
  } catch {
    return null;
  }
};
