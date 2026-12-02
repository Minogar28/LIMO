import 'dotenv/config';
import { z } from 'zod';

/** Rutas que se inyectan en scripts bash remotos: solo caracteres seguros. */
const safePath = z
  .string()
  .regex(/^[~\w./-]+$/, 'Solo se permiten letras, números, ~ . / _ -');

/** Nombres de paquetes / archivos launch de ROS. */
const rosToken = z.string().regex(/^[\w.-]+$/, 'Token ROS inválido');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  // 4000 lo usa NoMachine (nxd) en muchos equipos: por eso 4180.
  PORT: z.coerce.number().int().min(1).max(65535).default(4180),
  HOST: z.string().min(1).default('127.0.0.1'),
  CLIENT_ORIGIN: z.string().url().default('http://localhost:5173'),

  LIMO_HOST: z.string().default(''),
  LIMO_PORT: z.coerce.number().int().min(1).max(65535).default(22),
  LIMO_USERNAME: z.string().default('agilex'),
  LIMO_PASSWORD: z.string().default(''),
  SSH_PRIVATE_KEY_PATH: z.string().default(''),
  SSH_READY_TIMEOUT_MS: z.coerce.number().int().min(1000).default(10000),
  SSH_COMMAND_TIMEOUT_MS: z.coerce.number().int().min(1000).default(20000),

  ROS_SETUP_PATH: safePath.default('/opt/ros/noetic/setup.bash'),
  ROS_WORKSPACE_SETUP_PATH: safePath.default('~/agilex_ws/devel/setup.bash'),
  ROS_MASTER_URI: z
    .string()
    .regex(/^http:\/\/[\w.-]+:\d+$/, 'Formato esperado: http://host:puerto')
    .default('http://127.0.0.1:11311'),
  ROS_IP: z.string().regex(/^[\w.-]+$/).default('127.0.0.1'),

  LIDAR_LAUNCH_PACKAGE: rosToken.default('limo_bringup'),
  LIDAR_LAUNCH_FILE: rosToken.default('limo_start.launch'),
  LIDAR_LAUNCH_ARGS: z
    .string()
    .regex(/^[\w:=./ -]*$/, 'Argumentos launch inválidos')
    .default('pub_odom_tf:=false'),
  CAMERA_LAUNCH_PACKAGE: rosToken.default('astra_camera'),

  /** Carpeta (en tu PC) donde se guarda la biblioteca de scripts. Vacío = BACKEND/data/scripts. */
  SCRIPTS_LIBRARY_DIR: z.string().default(''),
  /** Tópico de velocidad usado por la parada de emergencia. */
  CMD_VEL_TOPIC: z
    .string()
    .regex(/^\/[\w/]+$/, 'Tópico ROS inválido')
    .default('/cmd_vel'),
  CAMERA_DEFAULT_DEVICE: z
    .string()
    .regex(/^\/dev\/video\d+$/)
    .default('/dev/video0'),

  PANEL_REMOTE_DIR: safePath.default('~/.limo_panel'),
  PROCESS_POLL_INTERVAL_MS: z.coerce.number().int().min(500).default(2000),
});

export type Env = z.infer<typeof envSchema>;

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('❌ Variables de entorno inválidas:');
  for (const issue of parsed.error.issues) {
    console.error(`   - ${issue.path.join('.')}: ${issue.message}`);
  }
  process.exit(1);
}

export const env: Readonly<Env> = Object.freeze(parsed.data);
