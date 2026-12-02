import { StatusBadge } from '@/components';
import { CameraPanel } from '@/pages/camera';
import { ConnectionPanel } from '@/pages/connection';
import { ScriptsPanel } from '@/pages/scripts';
import { SensorsPanel } from '@/pages/sensors';
import { LidarPanel } from '@/pages/lidar';
import { LogConsolePanel } from '@/pages/logs';
import { RosSystemPanel } from '@/pages/ros-system';
import { useStartupChecklist } from '../hooks/useStartupChecklist';
import { StartupChecklist } from './StartupChecklist';
import '../dashboard.scss';

/**
 * Página principal: solo compone módulos. Cada panel obtiene sus datos
 * de su propio custom hook; aquí no hay fetch, axios ni lógica de negocio.
 */
export const DashboardPage = () => {
  const { items, progress, socketState, robotName } = useStartupChecklist();

  return (
    <div className="dashboard">
      <header className="dashboard__header">
        <div>
          <h1>LIMO Control Panel</h1>
          <p>AgileX LIMO Pro · ROS Noetic {robotName ? `· ${robotName}` : ''}</p>
        </div>
        <StatusBadge
          tone={socketState === 'open' ? 'ok' : socketState === 'connecting' ? 'warn' : 'error'}
          label={socketState === 'open' ? 'Backend en línea' : socketState === 'connecting' ? 'Conectando al backend…' : 'Backend sin conexión'}
          pulse={socketState !== 'open'}
        />
      </header>

      <StartupChecklist items={items} progress={progress} />

      <main className="dashboard__grid">
        <div className="dashboard__column">
          <ConnectionPanel />
          <RosSystemPanel />
          <LidarPanel />
        </div>
        <div className="dashboard__column dashboard__column--wide">
          <ScriptsPanel />
          <SensorsPanel />
          <CameraPanel />
          <LogConsolePanel />
        </div>
      </main>
    </div>
  );
};
