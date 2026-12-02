import { Alert, Button, Card, ProcessRow, StatusBadge } from '@/components';
import { isProcessActive } from '@/types';
import { useLidarStatus } from '../hooks/useLidarStatus';
import { CalibrationResult } from './CalibrationResult';
import '../lidar.scss';

export const LidarPanel = () => {
  const {
    process,
    roscoreActive,
    isConnected,
    launchCommand,
    scanAlive,
    calibration,
    start,
    stop,
    checkScan,
    calibrate,
    pending,
    error,
    clearError,
  } = useLidarStatus();

  const busy = pending !== null;
  const active = isProcessActive(process);

  return (
    <Card title="Base móvil + LiDAR" step="Paso 2">
      <div className="lidar-panel">
        <ProcessRow
          step="Nodo"
          title="limo_bringup → /scan"
          command={launchCommand}
          status={process}
          disabled={!isConnected || busy || !roscoreActive}
          starting={pending === 'start'}
          stopping={pending === 'stop'}
          onStart={() => void start()}
          onStop={() => void stop()}
        />
        {!roscoreActive && isConnected && <p className="lidar-panel__hint">Inicia roscore (Paso 1) para habilitar el LiDAR.</p>}

        <div className="lidar-panel__scan">
          <span>Datos en /scan:</span>
          {scanAlive === null ? (
            <StatusBadge tone="idle" label="Sin comprobar" />
          ) : (
            <StatusBadge tone={scanAlive ? 'ok' : 'error'} label={scanAlive ? 'Recibiendo' : 'Sin datos'} />
          )}
          <Button variant="ghost" disabled={!active || busy} loading={pending === 'checkScan'} onClick={() => void checkScan()}>
            Comprobar
          </Button>
        </div>

        <div className="lidar-panel__calibration">
          <div className="lidar-panel__calibration-head">
            <div>
              <p className="lidar-panel__title">Calibrar orientación</p>
              <p className="lidar-panel__hint">Coloca una caja a 0.6 m justo delante del robot y mide.</p>
            </div>
            <Button variant="secondary" disabled={!active || busy} loading={pending === 'calibrate'} onClick={() => void calibrate()}>
              Medir
            </Button>
          </div>
          {calibration && <CalibrationResult result={calibration} />}
        </div>
      </div>
      {error && <Alert onClose={clearError}>{error}</Alert>}
    </Card>
  );
};
