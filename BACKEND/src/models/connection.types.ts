export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

export interface RobotInfo {
  hostname: string;
  os: string;
  kernel: string;
}

export interface ConnectionStatus {
  state: ConnectionState;
  host: string | null;
  port: number | null;
  username: string | null;
  connectedAt: string | null;
  lastError: string | null;
  robot: RobotInfo | null;
}

export interface ConnectRequestDto {
  host?: string;
  port?: number;
  username?: string;
  password?: string;
}

export interface SshDefaults {
  host: string;
  port: number;
  username: string;
  password: string;
  privateKeyPath: string;
}

export interface ConnectionDefaultsDto {
  host: string;
  port: number;
  username: string;
  hasPassword: boolean;
  hasPrivateKey: boolean;
}
