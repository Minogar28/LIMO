import type { RosConfig } from '../../models/ros.types';
import { remotePath } from '../../utils/shell';

/**
 * Construye los scripts bash exactos que antes se pegaban a mano en cada
 * terminal (unset/export/source). Así cada proceso arranca con el mismo
 * entorno ROS Noetic, sin depender del menú "ros:noetic(1) foxy(2)" del .bashrc.
 */
export class RosCommandBuilder {
  constructor(private readonly config: RosConfig) {}

  environment(): string {
    const workspace = remotePath(this.config.workspaceSetupPath);
    return [
      'unset ROS_MASTER_URI ROS_HOSTNAME ROS_IP ROS_IPV6',
      `export ROS_MASTER_URI=${this.config.masterUri}`,
      `export ROS_IP=${this.config.rosIp}`,
      'export PYTHONUNBUFFERED=1',
      'export ROSCONSOLE_STDOUT_LINE_BUFFERED=1',
      `source ${remotePath(this.config.rosSetupPath)}`,
      `if [ -f ${workspace} ]; then source ${workspace}; fi`,
    ].join('\n');
  }

  withEnvironment(command: string): string {
    return `${this.environment()}\n${command}`;
  }

  roslaunch(packageName: string, launchFile: string, args: readonly string[] = []): string {
    return ['exec roslaunch', packageName, launchFile, ...args].join(' ').trim();
  }
}
