import { readFileSync } from 'node:fs';
import { Client, type ClientChannel, type ConnectConfig } from 'ssh2';
import { AppError } from '../models/AppError';
import type {
  RemoteCommandResult,
  RemoteExecOptions,
  RemoteShell,
  RemoteStreamHandle,
  RemoteStreamHandlers,
  ShellConnectionEvent,
  SshCredentials,
} from '../models/remoteShell';
import { shQuote } from '../utils/shell';

interface SshClientManagerOptions {
  readyTimeoutMs: number;
  defaultCommandTimeoutMs: number;
}

type Ssh2Error = Error & { level?: string; code?: string };

/** Límite de salida acumulada por comando (evita agotar memoria). */
const MAX_OUTPUT_BYTES = 1024 * 1024;

/**
 * Capa de infraestructura: ÚNICO archivo que conoce la librería `ssh2`.
 * Singleton: una sola sesión SSH multiplexa todos los comandos (canales).
 */
export class SshClientManager implements RemoteShell {
  private static instance: SshClientManager | null = null;

  private client: Client | null = null;
  private connected = false;
  private readonly listeners = new Set<(event: ShellConnectionEvent) => void>();
  private readonly openChannels = new Set<ClientChannel>();

  private constructor(private readonly options: SshClientManagerOptions) {}

  static getInstance(options: SshClientManagerOptions): SshClientManager {
    if (!SshClientManager.instance) {
      SshClientManager.instance = new SshClientManager(options);
    }
    return SshClientManager.instance;
  }

  isConnected(): boolean {
    return this.connected && this.client !== null;
  }

  onConnectionEvent(listener: (event: ShellConnectionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async connect(credentials: SshCredentials): Promise<void> {
    if (this.client) {
      await this.disconnect();
    }

    const config = this.buildConnectConfig(credentials);

    await new Promise<void>((resolve, reject) => {
      const client = new Client();
      let settled = false;

      client.on('ready', () => {
        settled = true;
        this.client = client;
        this.connected = true;
        this.emit({ type: 'connected' });
        resolve();
      });

      client.on('error', (error: Ssh2Error) => {
        if (!settled) {
          settled = true;
          client.end();
          reject(this.mapConnectError(error));
          return;
        }
        this.emit({ type: 'error', message: error.message });
      });

      client.on('close', () => {
        if (this.client === client) {
          const wasConnected = this.connected;
          this.client = null;
          this.connected = false;
          this.openChannels.clear();
          if (wasConnected) {
            this.emit({ type: 'disconnected', reason: 'lost' });
          }
        }
        if (!settled) {
          settled = true;
          reject(AppError.connectionFailed('La conexión SSH se cerró antes de estar lista.'));
        }
      });

      try {
        client.connect(config);
      } catch (error) {
        settled = true;
        const message = error instanceof Error ? error.message : String(error);
        reject(AppError.connectionFailed(`Configuración SSH inválida: ${message}`));
      }
    });
  }

  async disconnect(): Promise<void> {
    const client = this.client;
    if (!client) {
      this.connected = false;
      return;
    }
    // Se limpia antes de end() para que el handler 'close' no lo reporte como pérdida.
    this.client = null;
    this.connected = false;
    for (const channel of this.openChannels) {
      channel.close();
    }
    this.openChannels.clear();
    client.end();
    this.emit({ type: 'disconnected', reason: 'manual' });
  }

  exec(script: string, options?: RemoteExecOptions): Promise<RemoteCommandResult> {
    const client = this.requireClient();
    const timeoutMs = options?.timeoutMs ?? this.options.defaultCommandTimeoutMs;
    const command = `bash -c ${shQuote(script)}`;

    return new Promise<RemoteCommandResult>((resolve, reject) => {
      client.exec(command, (error, channel) => {
        if (error) {
          reject(AppError.remoteCommandFailed(`No se pudo abrir el canal SSH: ${error.message}`));
          return;
        }

        this.openChannels.add(channel);
        let stdout = '';
        let stderr = '';
        let exitCode: number | null = null;
        let finished = false;

        const timer = setTimeout(() => {
          if (finished) return;
          finished = true;
          this.openChannels.delete(channel);
          channel.close();
          reject(AppError.remoteTimeout(timeoutMs));
        }, timeoutMs);

        channel.on('data', (chunk: Buffer) => {
          if (stdout.length < MAX_OUTPUT_BYTES) stdout += chunk.toString('utf8');
        });
        channel.stderr.on('data', (chunk: Buffer) => {
          if (stderr.length < MAX_OUTPUT_BYTES) stderr += chunk.toString('utf8');
        });
        channel.on('exit', (code: number | null) => {
          exitCode = code;
        });
        channel.on('close', () => {
          this.openChannels.delete(channel);
          if (finished) return;
          finished = true;
          clearTimeout(timer);
          resolve({ stdout, stderr, exitCode });
        });
      });
    });
  }

  stream(script: string, handlers: RemoteStreamHandlers): Promise<RemoteStreamHandle> {
    const client = this.requireClient();
    const command = `bash -c ${shQuote(script)}`;

    return new Promise<RemoteStreamHandle>((resolve, reject) => {
      // pty: al cerrar el canal, el proceso remoto recibe SIGHUP y termina.
      client.exec(command, { pty: { term: 'dumb', cols: 500, rows: 50 } }, (error, channel) => {
        if (error) {
          reject(AppError.remoteCommandFailed(`No se pudo abrir el stream SSH: ${error.message}`));
          return;
        }

        this.openChannels.add(channel);
        let closed = false;

        channel.on('data', (chunk: Buffer) => handlers.onData(chunk.toString('utf8')));
        channel.stderr.on('data', (chunk: Buffer) => handlers.onData(chunk.toString('utf8')));
        channel.on('close', () => {
          this.openChannels.delete(channel);
          if (closed) return;
          closed = true;
          handlers.onClose();
        });

        resolve({
          close: () => {
            if (closed) return;
            closed = true;
            this.openChannels.delete(channel);
            channel.close();
          },
        });
      });
    });
  }

  uploadFile(localPath: string, remotePath: string): Promise<void> {
    const client = this.requireClient();
    return new Promise<void>((resolve, reject) => {
      client.sftp((error, sftp) => {
        if (error) {
          reject(AppError.remoteCommandFailed(`No se pudo abrir SFTP: ${error.message}`));
          return;
        }
        sftp.fastPut(localPath, remotePath, (putError) => {
          sftp.end();
          if (putError) {
            reject(AppError.remoteCommandFailed(`No se pudo subir el archivo: ${putError.message}`));
            return;
          }
          resolve();
        });
      });
    });
  }

  private requireClient(): Client {
    if (!this.client || !this.connected) {
      throw AppError.notConnected();
    }
    return this.client;
  }

  private buildConnectConfig(credentials: SshCredentials): ConnectConfig {
    const config: ConnectConfig = {
      host: credentials.host,
      port: credentials.port,
      username: credentials.username,
      readyTimeout: this.options.readyTimeoutMs,
      keepaliveInterval: 5000,
      keepaliveCountMax: 3,
    };

    if (credentials.privateKeyPath) {
      try {
        config.privateKey = readFileSync(credentials.privateKeyPath);
      } catch {
        throw AppError.missingCredentials(
          `No se pudo leer la llave privada en ${credentials.privateKeyPath}.`,
        );
      }
    }
    if (credentials.password) {
      config.password = credentials.password;
    }
    return config;
  }

  private mapConnectError(error: Ssh2Error): AppError {
    if (error.level === 'client-authentication') return AppError.authFailed();
    if (error.level === 'client-timeout' || error.code === 'ETIMEDOUT') {
      return AppError.connectionFailed('Tiempo de espera agotado. ¿El LIMO está encendido y en la misma red?');
    }
    if (/before handshake/i.test(error.message)) {
      return AppError.connectionFailed(
        'El host aceptó la conexión pero la cerró antes del saludo SSH. Revisa que la IP sea realmente la del LIMO ' +
          '(ejecuta "hostname -I" en el robot) y que la red no bloquee SSH (redes universitarias/empresariales suelen hacerlo).',
      );
    }
    switch (error.code) {
      case 'ECONNREFUSED':
        return AppError.connectionFailed('Conexión rechazada: ¿está activo el servicio SSH en el robot?');
      case 'EHOSTUNREACH':
      case 'ENETUNREACH':
        return AppError.connectionFailed('Host inalcanzable: revisa la IP y la red Wi-Fi.');
      case 'ENOTFOUND':
        return AppError.connectionFailed('No se pudo resolver el nombre del host.');
      default:
        return AppError.connectionFailed(`Error SSH: ${error.message}`);
    }
  }

  private emit(event: ShellConnectionEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }
}
