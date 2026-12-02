import type { ErrorRequestHandler, RequestHandler } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../models/AppError';
import type { ApiFailure } from '../models/api.types';

export const notFoundHandler: RequestHandler = (req, _res, next) => {
  next(AppError.notFound(`Ruta no encontrada: ${req.method} ${req.originalUrl}`));
};

/** Manejador global: toda respuesta de error tiene el mismo formato ApiFailure. */
export const errorHandler: ErrorRequestHandler = (error: unknown, req, res, _next) => {
  let statusCode = 500;
  let body: ApiFailure = {
    success: false,
    error: { code: 'INTERNAL_ERROR', message: 'Error interno del servidor.' },
  };

  if (error instanceof ZodError) {
    statusCode = 400;
    body = {
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: error.issues.map((issue) => `${issue.path.join('.') || 'body'}: ${issue.message}`).join('; '),
        details: error.issues,
      },
    };
  } else if (error instanceof AppError) {
    statusCode = error.statusCode;
    body = { success: false, error: { code: error.code, message: error.message, details: error.details } };
  } else if (error instanceof SyntaxError && 'body' in error) {
    statusCode = 400;
    body = { success: false, error: { code: 'VALIDATION_ERROR', message: 'JSON mal formado.' } };
  }

  const stamp = `[${new Date().toISOString()}] ${req.method} ${req.originalUrl}`;
  if (error instanceof AppError) {
    // Errores operativos esperados (robot apagado, credenciales, etc.): una línea basta.
    if (statusCode >= 500) console.warn(`${stamp} → ${error.code}: ${error.message}`);
  } else if (statusCode >= 500) {
    console.error(`${stamp} →`, error);
  }
  res.status(statusCode).json(body);
};
