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

export interface ConnectRequest {
  host?: string;
  port?: number;
  username?: string;
  password?: string;
}

export interface ConnectionDefaults {
  host: string;
  port: number;
  username: string;
  hasPassword: boolean;
  hasPrivateKey: boolean;
}
