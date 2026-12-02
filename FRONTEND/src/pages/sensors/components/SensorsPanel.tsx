import { Card } from '@/components';
import { CameraView } from './CameraView';
import { LidarView } from './LidarView';
import '../sensors.scss';

/** Cámara y LiDAR renderizados en el panel (no solo en la pantalla física del LIMO). */
export const SensorsPanel = () => (
  <Card title="Sensores en vivo" step="Percepción">
    <div className="sensors-panel">
      <CameraView />
      <LidarView />
    </div>
  </Card>
);
