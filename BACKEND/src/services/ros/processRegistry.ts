import type { ProcessRegistry } from '../../models/process.types';
import { basename, bracketPattern } from '../../utils/shell';

interface RegistryConfig {
  lidarLaunchFile: string;
  cameraLaunchPackage: string;
  /** Carpeta del panel en el robot (ej. ~/.limo_panel): los scripts viven en <dir>/scripts/. */
  panelRemoteDir: string;
}

/** Catálogo de procesos que el panel sabe gestionar (Pasos 1, 2, 3 y Parte 3). */
export const buildProcessRegistry = (config: RegistryConfig): ProcessRegistry => {
  // ".limo_panel/scripts/" → "[.]limo_panel/scripts/" (pgrep no se detecta a sí mismo).
  const scriptsPattern = bracketPattern(`${basename(config.panelRemoteDir)}/scripts/`);
  return {
    roscore: {
      name: 'roscore',
      label: 'roscore (núcleo ROS)',
      detectPattern: bracketPattern('rosmaster'),
      // roscore es un roslaunch que vigila a rosmaster: se detienen ambos.
      stopPattern: `${bracketPattern('bin/roscore')}|${bracketPattern('rosmaster')}`,
    },
    lidar: {
      name: 'lidar',
      label: 'Base móvil + LiDAR',
      detectPattern: bracketPattern(config.lidarLaunchFile),
      stopPattern: bracketPattern(config.lidarLaunchFile),
    },
    cameraDriver: {
      name: 'cameraDriver',
      label: 'Driver cámara Orbbec DaBai',
      detectPattern: bracketPattern(config.cameraLaunchPackage),
      stopPattern: bracketPattern(config.cameraLaunchPackage),
    },
    userScript: {
      name: 'userScript',
      label: 'Script Python',
      detectPattern: scriptsPattern,
      stopPattern: scriptsPattern,
    },
  };
};
