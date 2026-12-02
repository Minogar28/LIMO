import { AppError } from '../models/AppError';
import type {
  ConnectionDefaultsDto,
  ConnectionStatus,
  ConnectRequestDto,
  RobotInfo,
  SshDefaults,
} from '../models/connection.types';
import type { RemoteShell, ShellConnectionEvent } from '../models/remoteShell';

const INITIAL_STATUS: ConnectionStatus = {
  state: 'disconnected',
  host: null,
  port: null,
  username: null,
  connectedAt: null,
  lastError: null,
  robot: null,
};

/** Caso de uso: gestionar el ciclo de vida de la conexión SSH con el LIMO. */
export class ConnectionService {
  private status: ConnectionStatus = { ...INITIAL_STATUS };
  private readonly listeners = new Set<(status: ConnectionStatus) => void>();

  constructor(
    private readonly shell: RemoteShell,
    private readonly defaults: SshDefaults,
  ) {
    this.shell.onConnectionEvent((event) => this.handleShellEvent(event));
  }

  getStatus(): ConnectionStatus {
    return { ...this.status };
  }

  getDefaults(): ConnectionDefaultsDto {
    return {
      host: this.defaults.host,
      port: this.defaults.port,
      username: this.defaults.username,
      hasPassword: this.defaults.password.length > 0,
      hasPrivateKey: this.defaults.privateKeyPath.length > 0,
    };
  }

  onStatusChange(listener: (status: ConnectionStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Regla de negocio transversal: casi todo requiere SSH activo. */
  assertConnected(): void {
    if (!this.shell.isConnected()) {
      throw AppError.notConnected();
    }
  }

  async connect(dto: ConnectRequestDto): Promise<ConnectionStatus> {
    if (this.status.state === 'connecting') {
      throw AppError.connectionInProgress();
    }

    const host = (dto.host ?? this.defaults.host).trim();
    const port = dto.port ?? this.defaults.port;
    const username = (dto.username ?? this.defaults.username).trim();
    const password = dto.password && dto.password.length > 0 ? dto.password : this.defaults.password;
    const privateKeyPath = this.defaults.privateKeyPath;

    if (!host) throw AppError.badRequest('Indica la IP o hostname del LIMO.');
    if (port === 4000) {
      throw AppError.badRequest('El puerto 4000 es de NoMachine (escritorio remoto), no de SSH. Usa el puerto 22.');
    }
    if (!username) throw AppError.badRequest('Indica el usuario SSH.');
    if (!password && !privateKeyPath) {
      throw AppError.missingCredentials('Escribe la contraseña SSH o configura SSH_PRIVATE_KEY_PATH.');
    }

    if (this.shell.isConnected()) {
      await this.shell.disconnect();
    }

    this.setStatus({ ...INITIAL_STATUS, state: 'connecting', host, port, username });
    const target = `${username}@${host}:${port}`;
    console.log(`[ssh] Conectando a ${target} (${dto.host ? 'IP enviada desde el panel' : 'IP por defecto del .env'})`);

    try {
      await this.shell.connect({
        host,
        port,
        username,
        password: password || undefined,
        privateKeyPath: privateKeyPath || undefined,
      });
      const robot = await this.fetchRobotInfo();
      this.setStatus({
        state: 'connected',
        host,
        port,
        username,
        connectedAt: new Date().toISOString(),
        lastError: null,
        robot,
      });
      return this.getStatus();
    } catch (error) {
      const message = `[${target}] ${error instanceof Error ? error.message : 'Error desconocido'}`;
      console.warn(`[ssh] Falló la conexión a ${message}`);
      this.setStatus({ ...INITIAL_STATUS, state: 'error', host, port, username, lastError: message });
      if (error instanceof AppError) {
        throw new AppError(error.statusCode, error.code, message, error.details);
      }
      throw error;
    }
  }

  async disconnect(): Promise<ConnectionStatus> {
    await this.shell.disconnect();
    this.setStatus({ ...INITIAL_STATUS });
    return this.getStatus();
  }

  private async fetchRobotInfo(): Promise<RobotInfo | null> {
    try {
      const { stdout } = await this.shell.exec(
        'echo "$(hostname)|$( (lsb_release -ds 2>/dev/null) || (grep PRETTY_NAME /etc/os-release | cut -d= -f2 | tr -d \'"\') )|$(uname -r)"',
        { timeoutMs: 8000 },
      );
      const [hostname = '', os = '', kernel = ''] = stdout.trim().split('|');
      return { hostname, os, kernel };
    } catch {
      return null;
    }
  }

  private handleShellEvent(event: ShellConnectionEvent): void {
    if (event.type === 'disconnected' && event.reason === 'lost') {
      this.setStatus({
        ...this.status,
        state: 'error',
        connectedAt: null,
        lastError: 'Se perdió la conexión SSH con el robot.',
      });
    }
    if (event.type === 'error' && this.status.state === 'connected') {
      this.setStatus({ ...this.status, lastError: event.message });
    }
  }

  private setStatus(next: ConnectionStatus): void {
    this.status = next;
    const snapshot = this.getStatus();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }
}
