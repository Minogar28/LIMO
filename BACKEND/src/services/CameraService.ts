import { AppError } from '../models/AppError';
import {
  CAMERA_CONTROL_KEYS,
  type CameraControl,
  type CameraControlKey,
  type CameraDevice,
  type CameraSnapshot,
  type RawV4l2Control,
} from '../models/camera.types';
import type { RemoteShell } from '../models/remoteShell';
import type { ConnectionService } from './ConnectionService';

interface ControlSpec {
  label: string;
  /** Nombres posibles según versión de kernel / v4l-utils (Ubuntu 20.04 usa los antiguos). */
  aliases: readonly string[];
  kind: 'int' | 'autoMenu' | 'bool';
  /** Control automático que bloquea a este control manual. */
  lockedBy?: CameraControlKey;
}

const CONTROL_SPECS: Readonly<Record<CameraControlKey, ControlSpec>> = {
  brightness: { label: 'Brillo', aliases: ['brightness'], kind: 'int' },
  contrast: { label: 'Contraste', aliases: ['contrast'], kind: 'int' },
  autoExposure: { label: 'Exposición automática', aliases: ['auto_exposure', 'exposure_auto'], kind: 'autoMenu' },
  exposure: {
    label: 'Exposición',
    aliases: ['exposure_time_absolute', 'exposure_absolute'],
    kind: 'int',
    lockedBy: 'autoExposure',
  },
  autoWhiteBalance: {
    label: 'Balance de blancos automático',
    aliases: ['white_balance_automatic', 'white_balance_temperature_auto'],
    kind: 'bool',
  },
  whiteBalance: {
    label: 'Balance de blancos (K)',
    aliases: ['white_balance_temperature'],
    kind: 'int',
    lockedBy: 'autoWhiteBalance',
  },
};

/** En UVC, auto_exposure=1 es "Manual Mode". */
const UVC_MANUAL_EXPOSURE = 1;

const DEVICE_REGEX = /^\/dev\/video\d+$/;

/**
 * Caso de uso: leer / escribir parámetros de hardware con v4l2-ctl.
 * Valida rangos contra lo que reporta la propia cámara y aplica las
 * dependencias auto ↔ manual antes de escribir.
 */
export class CameraService {
  constructor(
    private readonly connection: ConnectionService,
    private readonly shell: RemoteShell,
    private readonly defaultDevice: string,
  ) {}

  async listDevices(): Promise<CameraDevice[]> {
    this.connection.assertConnected();
    const { stdout } = await this.shell.exec(
      'command -v v4l2-ctl >/dev/null || { echo NO_V4L2; exit 0; }; v4l2-ctl --list-devices 2>/dev/null; echo "--LS--"; ls -1 /dev/video* 2>/dev/null',
      { timeoutMs: 10000 },
    );
    if (stdout.includes('NO_V4L2')) throw this.missingTool();

    const [listPart = '', lsPart = ''] = stdout.split('--LS--');
    const devices = new Map<string, string>();
    let currentName = '';
    for (const rawLine of listPart.split('\n')) {
      if (rawLine.trim().length === 0) continue;
      if (/^\S/.test(rawLine)) {
        currentName = rawLine.replace(/:\s*$/, '').trim();
      } else if (DEVICE_REGEX.test(rawLine.trim())) {
        devices.set(rawLine.trim(), currentName);
      }
    }
    for (const path of lsPart.split('\n').map((line) => line.trim())) {
      if (DEVICE_REGEX.test(path) && !devices.has(path)) devices.set(path, 'Dispositivo de video');
    }
    return [...devices.entries()]
      .map(([path, name]) => ({ path, name }))
      .sort((a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }));
  }

  async getSnapshot(device?: string): Promise<CameraSnapshot> {
    this.connection.assertConnected();
    const target = this.resolveDevice(device);
    const raw = await this.readRawControls(target);
    return this.toSnapshot(target, raw);
  }

  async setControl(key: CameraControlKey, value: number, device?: string): Promise<CameraSnapshot> {
    this.connection.assertConnected();
    const target = this.resolveDevice(device);
    const raw = await this.readRawControls(target);
    const snapshot = this.toSnapshot(target, raw);

    const control = snapshot.controls.find((item) => item.key === key);
    if (!control) {
      throw AppError.camera(`La cámara ${target} no expone el control "${CONTROL_SPECS[key].label}".`);
    }
    const normalized = this.validateValue(control, value);
    const assignments: Array<[string, number]> = [];

    // Regla: para fijar exposición / balance manual, primero se apaga el modo automático.
    const lockKey = CONTROL_SPECS[key].lockedBy;
    if (lockKey) {
      const lock = snapshot.controls.find((item) => item.key === lockKey);
      if (lock && lock.value === 1) {
        assignments.push(this.toDeviceAssignment(lock, 0, raw));
      }
    }
    assignments.push(this.toDeviceAssignment(control, normalized, raw));

    await this.applyAssignments(target, assignments);
    return this.toSnapshot(target, await this.readRawControls(target));
  }

  async resetToDefaults(device?: string): Promise<CameraSnapshot> {
    this.connection.assertConnected();
    const target = this.resolveDevice(device);
    const raw = await this.readRawControls(target);
    const snapshot = this.toSnapshot(target, raw);

    // Primero los manuales (con auto apagado si hace falta) y al final los automáticos.
    const order: CameraControlKey[] = ['brightness', 'contrast', 'exposure', 'whiteBalance', 'autoExposure', 'autoWhiteBalance'];
    const assignments: Array<[string, number]> = [];
    for (const key of order) {
      const control = snapshot.controls.find((item) => item.key === key);
      const rawControl = control ? raw.find((item) => item.name === control.deviceName) : undefined;
      if (control && rawControl?.defaultValue !== null && rawControl?.defaultValue !== undefined) {
        assignments.push([control.deviceName, rawControl.defaultValue]);
      }
    }
    await this.applyAssignments(target, assignments, true);
    return this.toSnapshot(target, await this.readRawControls(target));
  }

  private resolveDevice(device?: string): string {
    const target = device ?? this.defaultDevice;
    if (!DEVICE_REGEX.test(target)) {
      throw AppError.badRequest('Dispositivo inválido. Formato esperado: /dev/videoN');
    }
    return target;
  }

  private validateValue(control: CameraControl, value: number): number {
    if (!Number.isFinite(value)) throw AppError.badRequest('El valor debe ser numérico.');
    if (control.type === 'bool') {
      if (value !== 0 && value !== 1) throw AppError.outOfRange(`${control.label} solo acepta 0 o 1.`);
      return value;
    }
    if (value < control.min || value > control.max) {
      throw AppError.outOfRange(`${control.label} debe estar entre ${control.min} y ${control.max}.`, {
        key: control.key,
        min: control.min,
        max: control.max,
        value,
      });
    }
    const step = control.step > 0 ? control.step : 1;
    const snapped = control.min + Math.round((value - control.min) / step) * step;
    return Math.min(control.max, Math.max(control.min, snapped));
  }

  /** Traduce el valor lógico al valor real del dispositivo (menú UVC para auto exposición). */
  private toDeviceAssignment(control: CameraControl, logicalValue: number, raw: RawV4l2Control[]): [string, number] {
    if (control.key !== 'autoExposure') return [control.deviceName, logicalValue];
    const rawControl = raw.find((item) => item.name === control.deviceName);
    const options = rawControl?.menu.map((item) => item.value) ?? [];
    if (logicalValue === 0) return [control.deviceName, UVC_MANUAL_EXPOSURE];
    const autoValue = options.includes(3) ? 3 : options.find((option) => option !== UVC_MANUAL_EXPOSURE) ?? 3;
    return [control.deviceName, autoValue];
  }

  private async applyAssignments(device: string, assignments: Array<[string, number]>, continueOnError = false): Promise<void> {
    if (assignments.length === 0) return;
    const joiner = continueOnError ? '; ' : ' && ';
    const script = assignments
      .map(([name, value]) => `v4l2-ctl -d ${device} --set-ctrl=${name}=${Math.trunc(value)}`)
      .join(joiner);
    const { exitCode, stderr } = await this.shell.exec(script, { timeoutMs: 10000 });
    if (exitCode !== 0 && !continueOnError) {
      throw AppError.camera(`v4l2-ctl rechazó el cambio: ${stderr.trim() || 'error desconocido'}`, { assignments });
    }
  }

  private async readRawControls(device: string): Promise<RawV4l2Control[]> {
    const { stdout, stderr, exitCode } = await this.shell.exec(
      `command -v v4l2-ctl >/dev/null || { echo NO_V4L2; exit 0; }; [ -e ${device} ] || { echo NO_DEVICE; echo "DEVICES:$(ls /dev/video* 2>/dev/null | tr '\\n' ' ')"; pgrep -f '[a]stra_camera' >/dev/null && echo DRIVER_RUNNING; exit 0; }; v4l2-ctl -d ${device} --list-ctrls-menus`,
      { timeoutMs: 10000 },
    );
    if (stdout.includes('NO_V4L2')) throw this.missingTool();
    if (stdout.includes('NO_DEVICE')) {
      const available = /DEVICES:(.*)/.exec(stdout)?.[1]?.trim() ?? '';
      const driverRunning = stdout.includes('DRIVER_RUNNING');
      throw AppError.camera(
        [
          `${device} no existe en el robot.`,
          available ? `Dispositivos disponibles: ${available}.` : 'No hay ningún /dev/video* disponible.',
          driverRunning
            ? 'El driver astra_camera está corriendo y tiene la cámara tomada (libuvc). Detén el driver de cámara (Paso 3) para ajustar con v4l2-ctl.'
            : 'Revisa que la cámara esté conectada por USB.',
        ].join(' '),
        { available: available.split(' ').filter(Boolean), driverRunning },
      );
    }
    if (exitCode !== 0) {
      throw AppError.camera(`No se pudieron leer los controles de ${device}: ${stderr.trim()}`);
    }
    return parseV4l2Controls(stdout);
  }

  private toSnapshot(device: string, raw: RawV4l2Control[]): CameraSnapshot {
    const controls: CameraControl[] = [];
    const unsupported: CameraControlKey[] = [];

    for (const key of CAMERA_CONTROL_KEYS) {
      const spec = CONTROL_SPECS[key];
      const found = raw.find((item) => spec.aliases.includes(item.name));
      if (!found || found.value === null) {
        unsupported.push(key);
        continue;
      }
      const inactive = found.flags.includes('inactive');

      if (spec.kind === 'autoMenu') {
        controls.push({
          key,
          label: spec.label,
          deviceName: found.name,
          type: 'bool',
          min: 0,
          max: 1,
          step: 1,
          defaultValue: found.defaultValue === UVC_MANUAL_EXPOSURE ? 0 : 1,
          value: found.value === UVC_MANUAL_EXPOSURE ? 0 : 1,
          inactive,
        });
        continue;
      }

      controls.push({
        key,
        label: spec.label,
        deviceName: found.name,
        type: spec.kind === 'bool' || found.type === 'bool' ? 'bool' : 'int',
        min: found.min ?? 0,
        max: found.max ?? 1,
        step: found.step ?? 1,
        defaultValue: found.defaultValue ?? found.value,
        value: found.value,
        inactive,
      });
    }

    return { device, controls, unsupported, readAt: new Date().toISOString() };
  }

  private missingTool(): AppError {
    return AppError.camera('v4l2-ctl no está instalado en el robot. Ejecuta: sudo apt install v4l-utils');
  }
}

/**
 * Parsea la salida de `v4l2-ctl --list-ctrls-menus`, p.ej.:
 *   brightness 0x00980900 (int)    : min=-64 max=64 step=1 default=0 value=0
 *   exposure_auto 0x009a0901 (menu)   : min=0 max=3 default=3 value=3
 *         1: Manual Mode
 *         3: Aperture Priority Mode
 */
export const parseV4l2Controls = (output: string): RawV4l2Control[] => {
  const controls: RawV4l2Control[] = [];
  const headerRegex = /^\s*([a-z0-9_]+)\s+0x[0-9a-f]+\s+\((\w+)\)\s*:\s*(.*)$/i;
  const menuRegex = /^\s+(\d+):\s+(.+)$/;
  let last: RawV4l2Control | null = null;

  for (const line of output.split('\n')) {
    const header = headerRegex.exec(line);
    if (header) {
      const fields = header[3] ?? '';
      const read = (field: string): number | null => {
        const match = new RegExp(`(?:^|\\s)${field}=(-?\\d+)`).exec(fields);
        return match ? Number(match[1]) : null;
      };
      const flagsMatch = /flags=([\w,]+)/.exec(fields);
      last = {
        name: header[1] ?? '',
        type: header[2] ?? '',
        min: read('min'),
        max: read('max'),
        step: read('step'),
        defaultValue: read('default'),
        value: read('value'),
        flags: flagsMatch?.[1] ? flagsMatch[1].split(',') : [],
        menu: [],
      };
      controls.push(last);
      continue;
    }
    const menuItem = menuRegex.exec(line);
    if (menuItem && last) {
      last.menu.push({ value: Number(menuItem[1]), label: (menuItem[2] ?? '').trim() });
    }
  }
  return controls;
};
