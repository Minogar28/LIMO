export type AppErrorCode =
  | 'VALIDATION_ERROR'
  | 'NOT_FOUND'
  | 'MISSING_CREDENTIALS'
  | 'SSH_NOT_CONNECTED'
  | 'SSH_AUTH_FAILED'
  | 'SSH_CONNECTION_FAILED'
  | 'CONNECTION_IN_PROGRESS'
  | 'REMOTE_COMMAND_FAILED'
  | 'REMOTE_TIMEOUT'
  | 'PRECONDITION_FAILED'
  | 'CONFLICT'
  | 'PROCESS_EXITED'
  | 'OUT_OF_RANGE'
  | 'CAMERA_ERROR'
  | 'INTERNAL_ERROR';

/** Error de dominio con código estable y status HTTP asociado. */
export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: AppErrorCode;
  public readonly details?: unknown;

  constructor(statusCode: number, code: AppErrorCode, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }

  static badRequest(message: string, details?: unknown): AppError {
    return new AppError(400, 'VALIDATION_ERROR', message, details);
  }

  static missingCredentials(message: string): AppError {
    return new AppError(400, 'MISSING_CREDENTIALS', message);
  }

  static notFound(message: string): AppError {
    return new AppError(404, 'NOT_FOUND', message);
  }

  static notConnected(): AppError {
    return new AppError(409, 'SSH_NOT_CONNECTED', 'No hay una conexión SSH activa con el LIMO.');
  }

  static authFailed(): AppError {
    return new AppError(401, 'SSH_AUTH_FAILED', 'Usuario o contraseña SSH incorrectos.');
  }

  static connectionFailed(message: string): AppError {
    return new AppError(502, 'SSH_CONNECTION_FAILED', message);
  }

  static connectionInProgress(): AppError {
    return new AppError(409, 'CONNECTION_IN_PROGRESS', 'Ya hay un intento de conexión en curso.');
  }

  static remoteCommandFailed(message: string, details?: unknown): AppError {
    return new AppError(502, 'REMOTE_COMMAND_FAILED', message, details);
  }

  static remoteTimeout(timeoutMs: number): AppError {
    return new AppError(504, 'REMOTE_TIMEOUT', `El comando remoto superó ${timeoutMs} ms.`);
  }

  static precondition(message: string, details?: unknown): AppError {
    return new AppError(409, 'PRECONDITION_FAILED', message, details);
  }

  static conflict(message: string, details?: unknown): AppError {
    return new AppError(409, 'CONFLICT', message, details);
  }

  static processExited(message: string, details?: unknown): AppError {
    return new AppError(502, 'PROCESS_EXITED', message, details);
  }

  static outOfRange(message: string, details?: unknown): AppError {
    return new AppError(422, 'OUT_OF_RANGE', message, details);
  }

  static payloadTooLarge(message: string): AppError {
    return new AppError(413, 'VALIDATION_ERROR', message);
  }

  static camera(message: string, details?: unknown): AppError {
    return new AppError(502, 'CAMERA_ERROR', message, details);
  }
}
