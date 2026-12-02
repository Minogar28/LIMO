import path from 'node:path';
import { SshClientManager } from './clients/SshClientManager';
import { env } from './config/env';
import { CameraController } from './controllers/CameraController';
import { ConnectionController } from './controllers/ConnectionController';
import { LimoController } from './controllers/LimoController';
import { RealtimeGateway } from './controllers/RealtimeGateway';
import { ScriptController } from './controllers/ScriptController';
import { StreamController } from './controllers/StreamController';
import { CameraDriverService } from './services/CameraDriverService';
import { CameraService } from './services/CameraService';
import { ConnectionService } from './services/ConnectionService';
import { LidarService } from './services/LidarService';
import { RealtimeService } from './services/RealtimeService';
import { RemoteProcessService } from './services/RemoteProcessService';
import { RosCoreService } from './services/RosCoreService';
import { ScriptLibraryService } from './services/ScriptLibraryService';
import { ScriptRunnerService } from './services/ScriptRunnerService';
import { StreamService } from './services/StreamService';
import { SystemService } from './services/SystemService';
import { buildProcessRegistry } from './services/ros/processRegistry';
import { RosCommandBuilder } from './services/ros/RosCommandBuilder';

/** Funciona igual desde src/ (tsx) que desde dist/ (compilado). */
const BACKEND_ROOT = path.resolve(__dirname, '..');

/**
 * Composition root: único lugar donde se instancian y conectan las capas.
 * Infraestructura → Servicios → Controladores (inyección por constructor).
 */
export const buildContainer = () => {
  // Infraestructura
  const shell = SshClientManager.getInstance({
    readyTimeoutMs: env.SSH_READY_TIMEOUT_MS,
    defaultCommandTimeoutMs: env.SSH_COMMAND_TIMEOUT_MS,
  });

  // Servicios
  const ros = new RosCommandBuilder({
    rosSetupPath: env.ROS_SETUP_PATH,
    workspaceSetupPath: env.ROS_WORKSPACE_SETUP_PATH,
    masterUri: env.ROS_MASTER_URI,
    rosIp: env.ROS_IP,
  });
  const registry = buildProcessRegistry({
    lidarLaunchFile: env.LIDAR_LAUNCH_FILE,
    cameraLaunchPackage: env.CAMERA_LAUNCH_PACKAGE,
    panelRemoteDir: env.PANEL_REMOTE_DIR,
  });

  const connection = new ConnectionService(shell, {
    host: env.LIMO_HOST,
    port: env.LIMO_PORT,
    username: env.LIMO_USERNAME,
    password: env.LIMO_PASSWORD,
    privateKeyPath: env.SSH_PRIVATE_KEY_PATH,
  });
  const processes = new RemoteProcessService(shell, registry, env.PANEL_REMOTE_DIR);
  const rosCore = new RosCoreService(connection, processes, shell, ros);
  const lidar = new LidarService(connection, processes, rosCore, shell, ros, {
    packageName: env.LIDAR_LAUNCH_PACKAGE,
    launchFile: env.LIDAR_LAUNCH_FILE,
    args: env.LIDAR_LAUNCH_ARGS.split(/\s+/).filter((arg) => arg.length > 0),
  });
  const cameraDriver = new CameraDriverService(connection, processes, rosCore, ros, env.CAMERA_LAUNCH_PACKAGE);

  // Parte 3: biblioteca de scripts (en la PC) + ejecución en el robot.
  // Los scripts de assets/ solo se copian a la biblioteca la primera vez (luego puedes borrarlos o editarlos).
  const assets = path.join(BACKEND_ROOT, 'assets');
  const library = new ScriptLibraryService(
    env.SCRIPTS_LIBRARY_DIR ? path.resolve(env.SCRIPTS_LIBRARY_DIR) : path.join(BACKEND_ROOT, 'data', 'scripts'),
    [
      {
        localPath: path.join(assets, 'navegacion_aruco_limo.py'),
        name: 'Navegación por marcadores ArUco',
        description:
          'Reconoce marcadores ArUco con la cámara y se desplaza entre ellos en el orden de _secuencia. ' +
          'Etapa A: solo detecta. B: solo gira. C: navegación completa con freno por LiDAR.',
        defaultArgs: '_etapa:=A _secuencia:=0,1,2,3 _tam_marcador:=0.10 _v_max:=0.12 _w_max:=0.5',
      },
      {
        localPath: path.join(assets, 'seguidor_personas_limo.py'),
        name: 'Seguidor de personas',
        description: 'Detecta personas con HOG y las sigue manteniendo d_objetivo (Guía 7).',
        defaultArgs: '_v_max:=0.15 _w_max:=0.35 _d_objetivo:=1.5 _offset_lidar_rad:=0.0 _publicar_debug:=true',
      },
    ],
  );
  const scriptRunner = new ScriptRunnerService(
    connection,
    processes,
    rosCore,
    shell,
    ros,
    library,
    env.PANEL_REMOTE_DIR,
    env.CMD_VEL_TOPIC,
  );
  const streams = new StreamService(rosCore, shell, ros);

  const camera = new CameraService(connection, shell, env.CAMERA_DEFAULT_DEVICE);
  const system = new SystemService(connection, processes);
  const realtime = new RealtimeService(connection, processes, scriptRunner, env.PROCESS_POLL_INTERVAL_MS);

  // Presentación
  const controllers = {
    connection: new ConnectionController(connection),
    limo: new LimoController(system, rosCore, lidar, cameraDriver),
    camera: new CameraController(camera),
    scripts: new ScriptController(library, scriptRunner),
    stream: new StreamController(streams),
  };
  const gateway = new RealtimeGateway(realtime);

  return { controllers, gateway, services: { connection, realtime } };
};

export type Container = ReturnType<typeof buildContainer>;
export type Controllers = Container['controllers'];
