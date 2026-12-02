import { z } from 'zod';
import { CAMERA_CONTROL_KEYS } from '../models/camera.types';
import { CAMERA_LAUNCH_FILES } from '../models/ros.types';

/** Validación de forma/tipo en la frontera HTTP. Los rangos de negocio viven en los servicios. */

export const connectSchema = z
  .object({
    host: z
      .string()
      .trim()
      .regex(/^[\w.-]+$/, 'Host inválido (usa una IP o hostname)')
      .optional(),
    port: z.coerce.number().int().min(1).max(65535).optional(),
    username: z
      .string()
      .trim()
      .regex(/^[a-z_][a-z0-9_-]*$/i, 'Usuario inválido')
      .optional(),
    password: z.string().max(256).optional(),
  })
  .strict();

export const cameraDriverStartSchema = z
  .object({ launchFile: z.enum(CAMERA_LAUNCH_FILES).default('dabai_u3') })
  .strict();

const scriptArgs = z
  .string()
  .max(600)
  .regex(/^[\w:=.,/~+ -]*$/, 'Usa el formato _param:=valor separado por espacios');

export const scriptIdParamsSchema = z.object({
  id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,48}$/, 'Identificador de script inválido'),
});

export const scriptCreateSchema = z
  .object({
    name: z.string().trim().min(1, 'Ponle un nombre al script').max(80),
    description: z.string().max(1000).default(''),
    fileName: z
      .string()
      .trim()
      .max(120)
      .regex(/^[\w .()-]+\.py$/i, 'El archivo debe ser .py'),
    content: z.string().min(1, 'El archivo está vacío'),
    defaultArgs: scriptArgs.default(''),
  })
  .strict();

export const scriptUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().max(1000).optional(),
    defaultArgs: scriptArgs.optional(),
    fileName: z
      .string()
      .trim()
      .max(120)
      .regex(/^[\w .()-]+\.py$/i, 'El archivo debe ser .py')
      .optional(),
    content: z.string().min(1).optional(),
  })
  .strict();

export const scriptRunSchema = z
  .object({
    args: scriptArgs.default(''),
    showWindowOnRobot: z.boolean().default(false),
  })
  .strict();

export const cameraStreamQuerySchema = z.object({
  topic: z
    .string()
    .regex(/^\/[\w/]+$/, 'Tópico inválido')
    .default('/camera/rgb/image_raw'),
  width: z.coerce.number().int().min(160).max(1280).default(480),
  fps: z.coerce.number().min(1).max(15).default(8),
  quality: z.coerce.number().int().min(20).max(95).default(60),
  // Parámetro anti-caché del navegador; se ignora.
  t: z.string().optional(),
});

const deviceField = z.string().regex(/^\/dev\/video\d+$/, 'Formato esperado: /dev/videoN');

export const cameraDeviceQuerySchema = z.object({ device: deviceField.optional() });

export const cameraControlParamsSchema = z.object({ key: z.enum(CAMERA_CONTROL_KEYS) });

export const cameraSetControlSchema = z
  .object({ value: z.number().finite(), device: deviceField.optional() })
  .strict();

export const cameraResetSchema = z.object({ device: deviceField.optional() }).strict();

export const clientMessageSchema = z.discriminatedUnion('type', [z.object({ type: z.literal('ping') })]);
