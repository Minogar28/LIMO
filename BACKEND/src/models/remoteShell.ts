/**
 * Puerto (contrato) de la capa de infraestructura.
 * Los servicios dependen de esta interfaz, nunca de `ssh2` directamente.
 */

export interface SshCredentials {
  host: string;
  port: number;
  username: string;
  password?: string;
  privateKeyPath?: string;
}

export interface RemoteCommandResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
}

export interface RemoteExecOptions {
  timeoutMs?: number;
}

export interface RemoteStreamHandlers {
  onData: (chunk: string) => void;
  onClose: () => void;
}

export interface RemoteStreamHandle {
  close: () => void;
}

export type ShellConnectionEvent =
  | { type: 'connected' }
  | { type: 'disconnected'; reason: 'manual' | 'lost' }
  | { type: 'error'; message: string };

export interface RemoteShell {
  connect(credentials: SshCredentials): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  /** Ejecuta un script bash y devuelve la salida cruda. */
  exec(script: string, options?: RemoteExecOptions): Promise<RemoteCommandResult>;
  /** Ejecuta un script bash de larga duración y entrega su salida en vivo. */
  stream(script: string, handlers: RemoteStreamHandlers): Promise<RemoteStreamHandle>;
  /** Sube un archivo local (PC) al robot. `remotePath` relativo = relativo al $HOME. */
  uploadFile(localPath: string, remotePath: string): Promise<void>;
  onConnectionEvent(listener: (event: ShellConnectionEvent) => void): () => void;
}
