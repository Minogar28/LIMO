import { AppError } from '../models/AppError';
import {
  PROCESS_NAMES,
  isActiveState,
  type ProcessChangeEvent,
  type ProcessName,
  type ProcessRegistry,
  type ProcessStartResult,
  type ProcessState,
  type ProcessStatus,
  type ProcessStopResult,
} from '../models/process.types';
import type { RemoteShell, RemoteStreamHandle } from '../models/remoteShell';
import { remotePath, shQuote, stripAnsi } from '../utils/shell';

const STOP_TIMEOUT_MS = 45000;

/**
 * Gestiona procesos de larga duración en el robot, desacoplados de la sesión SSH:
 *   setsid nohup bash -c '<script>' >> ~/.limo_panel/logs/<n>.log &
 * El PID se guarda en ~/.limo_panel/pids/<n>.pid y es también el PGID, por lo que
 * detener = señal al grupo completo (roslaunch + todos sus nodos).
 * Si se cae el SSH, los nodos siguen corriendo en el robot.
 */
export class RemoteProcessService {
  private readonly listeners = new Set<(event: ProcessChangeEvent) => void>();

  constructor(
    private readonly shell: RemoteShell,
    private readonly registry: ProcessRegistry,
    private readonly remoteDir: string,
  ) {}

  onChange(listener: (event: ProcessChangeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  unknownStatuses(): ProcessStatus[] {
    return PROCESS_NAMES.map((name) => this.makeStatus(name, 'unknown', null));
  }

  async statusAll(): Promise<ProcessStatus[]> {
    const checks = PROCESS_NAMES.map(
      (name) => `check ${name} ${shQuote(this.registry[name].detectPattern)}`,
    ).join('\n');

    const script = [
      `D=${remotePath(this.remoteDir)}`,
      'check() {',
      '  n="$1"; pat="$2"; f="$D/pids/$n.pid"',
      '  if [ -f "$f" ]; then',
      '    p=$(cat "$f" 2>/dev/null)',
      '    if [ -n "$p" ] && kill -0 -- "-$p" 2>/dev/null; then echo "$n running $p"; return; fi',
      '    rm -f "$f"',
      '  fi',
      '  if pgrep -f "$pat" >/dev/null 2>&1; then echo "$n external -"; else echo "$n stopped -"; fi',
      '}',
      checks,
    ].join('\n');

    const { stdout } = await this.shell.exec(script, { timeoutMs: 10000 });
    return this.parseStatusOutput(stdout);
  }

  async status(name: ProcessName): Promise<ProcessStatus> {
    const all = await this.statusAll();
    const found = all.find((item) => item.name === name);
    if (!found) throw AppError.remoteCommandFailed(`No se obtuvo el estado de ${name}.`);
    return found;
  }

  async isActive(name: ProcessName): Promise<boolean> {
    return isActiveState((await this.status(name)).state);
  }

  async start(name: ProcessName, script: string): Promise<ProcessStartResult> {
    const remote = [
      `D=${remotePath(this.remoteDir)}`,
      'mkdir -p "$D/logs" "$D/pids"',
      `f="$D/pids/${name}.pid"; log="$D/logs/${name}.log"`,
      'if [ -f "$f" ] && kill -0 -- "-$(cat "$f")" 2>/dev/null; then echo "ALREADY_RUNNING $(cat "$f")"; exit 0; fi',
      ': > "$log"',
      `echo "=== [panel] ${name} iniciado $(date '+%F %T') ===" >> "$log"`,
      `setsid nohup bash -c ${shQuote(script)} >> "$log" 2>&1 < /dev/null &`,
      'p=$!',
      'echo "$p" > "$f"',
      'sleep 1.5',
      'if kill -0 -- "-$p" 2>/dev/null; then echo "STARTED $p"; else rm -f "$f"; echo "EXITED_EARLY $p"; tail -n 25 "$log"; fi',
    ].join('\n');

    const { stdout } = await this.shell.exec(remote, { timeoutMs: 15000 });
    const firstLine = stdout.split('\n')[0]?.trim() ?? '';
    const [marker, pidText] = firstLine.split(' ');
    const pid = pidText && /^\d+$/.test(pidText) ? Number(pidText) : null;

    if (marker === 'EXITED_EARLY') {
      const logTail = stripAnsi(stdout.split('\n').slice(1).join('\n')).trim();
      throw AppError.processExited(
        `${this.registry[name].label} terminó inmediatamente después de iniciar. Revisa el log.`,
        { logTail },
      );
    }
    if (marker !== 'STARTED' && marker !== 'ALREADY_RUNNING') {
      throw AppError.remoteCommandFailed(`Respuesta inesperada al iniciar ${name}.`, { stdout });
    }

    const outcome = marker === 'STARTED' ? 'started' : 'already_running';
    if (outcome === 'started') this.emit({ action: 'started', name, pid });
    return { outcome, status: this.makeStatus(name, 'running', pid) };
  }

  /**
   * SIGINT (apagado limpio de roslaunch/rospy, equivale a Ctrl+C) → SIGTERM → SIGKILL.
   * - Lanzado por el panel: señal al grupo de procesos (PGID guardado).
   * - Lanzado desde una terminal: señal por patrón con pkill.
   */
  async stop(name: ProcessName): Promise<ProcessStopResult> {
    const pattern = shQuote(this.registry[name].stopPattern);
    const remote = [
      `D=${remotePath(this.remoteDir)}`,
      `f="$D/pids/${name}.pid"`,
      'p=""',
      '[ -f "$f" ] && p=$(cat "$f")',
      'if [ -n "$p" ] && kill -0 -- "-$p" 2>/dev/null; then',
      '  kill -INT -- "-$p" 2>/dev/null',
      '  for i in $(seq 1 40); do kill -0 -- "-$p" 2>/dev/null || break; sleep 0.5; done',
      '  if kill -0 -- "-$p" 2>/dev/null; then kill -TERM -- "-$p" 2>/dev/null; sleep 3; fi',
      '  if kill -0 -- "-$p" 2>/dev/null; then kill -KILL -- "-$p" 2>/dev/null; fi',
      '  rm -f "$f"',
      `  echo "=== [panel] ${name} detenido $(date '+%F %T') ===" >> "$D/logs/${name}.log"`,
      '  echo STOPPED; exit 0',
      'fi',
      'rm -f "$f"',
      `pat=${pattern}`,
      'pgrep -f "$pat" >/dev/null 2>&1 || { echo NOT_RUNNING; exit 0; }',
      'pkill -INT -f "$pat" 2>/dev/null',
      'for i in $(seq 1 40); do pgrep -f "$pat" >/dev/null 2>&1 || break; sleep 0.5; done',
      'if pgrep -f "$pat" >/dev/null 2>&1; then pkill -TERM -f "$pat" 2>/dev/null; sleep 3; fi',
      'if pgrep -f "$pat" >/dev/null 2>&1; then pkill -KILL -f "$pat" 2>/dev/null; sleep 1; fi',
      'if pgrep -f "$pat" >/dev/null 2>&1; then echo PERMISSION_DENIED; else echo STOPPED_EXTERNAL; fi',
    ].join('\n');

    const { stdout } = await this.shell.exec(remote, { timeoutMs: STOP_TIMEOUT_MS });
    if (stdout.includes('PERMISSION_DENIED')) {
      throw AppError.conflict(
        `No se pudo detener ${this.registry[name].label}: probablemente fue lanzado con sudo u otro usuario. Detenlo con Ctrl+C en su terminal.`,
      );
    }
    const outcome = stdout.includes('STOPPED') ? 'stopped' : 'not_running';
    if (outcome === 'stopped') this.emit({ action: 'stopped', name });
    return { outcome, status: this.makeStatus(name, 'stopped', null) };
  }

  /**
   * Un solo canal SSH con `tail -F` sobre los 4 logs. tail imprime
   * "==> .../<nombre>.log <==" al cambiar de archivo: así sabemos el origen.
   */
  async streamLogs(
    onLine: (source: ProcessName, line: string) => void,
    onClose: () => void,
  ): Promise<RemoteStreamHandle> {
    const files = PROCESS_NAMES.map((name) => `"$D/logs/${name}.log"`).join(' ');
    const script = [
      `D=${remotePath(this.remoteDir)}`,
      'mkdir -p "$D/logs"',
      `for n in ${PROCESS_NAMES.join(' ')}; do touch "$D/logs/$n.log"; done`,
      `exec tail -n 40 -F ${files} 2>/dev/null`,
    ].join('\n');

    let buffer = '';
    let current: ProcessName | null = null;
    const headerRegex = /^==> .*\/(\w+)\.log <==$/;

    return this.shell.stream(script, {
      onData: (chunk) => {
        buffer += stripAnsi(chunk);
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const rawLine of lines) {
          const line = rawLine.trimEnd();
          if (line.length === 0) continue;
          const header = headerRegex.exec(line);
          if (header) {
            const candidate = header[1];
            current = PROCESS_NAMES.find((name) => name === candidate) ?? null;
            continue;
          }
          if (current) onLine(current, line.slice(0, 2000));
        }
      },
      onClose,
    });
  }

  private parseStatusOutput(stdout: string): ProcessStatus[] {
    const parsed = new Map<ProcessName, { state: ProcessState; pid: number | null }>();
    for (const line of stdout.split('\n')) {
      const [nameText, stateText, pidText] = line.trim().split(' ');
      const name = PROCESS_NAMES.find((item) => item === nameText);
      if (!name) continue;
      const state: ProcessState =
        stateText === 'running' || stateText === 'external' ? stateText : 'stopped';
      const pid = pidText && /^\d+$/.test(pidText) ? Number(pidText) : null;
      parsed.set(name, { state, pid });
    }
    return PROCESS_NAMES.map((name) => {
      const entry = parsed.get(name);
      return this.makeStatus(name, entry?.state ?? 'unknown', entry?.pid ?? null);
    });
  }

  private makeStatus(name: ProcessName, state: ProcessState, pid: number | null): ProcessStatus {
    return {
      name,
      label: this.registry[name].label,
      state,
      pid,
      updatedAt: new Date().toISOString(),
    };
  }

  private emit(event: ProcessChangeEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
