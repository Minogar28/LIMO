import { Alert, Button, Card } from '@/components';
import type { CameraControl, CameraControlKey } from '@/types';
import { useCameraControls } from '../hooks/useCameraControls';
import { CameraSlider } from './CameraSlider';
import { CameraToggle } from './CameraToggle';
import '../camera.scss';

const SLIDER_ORDER: CameraControlKey[] = ['brightness', 'contrast', 'exposure', 'whiteBalance'];
const LOCKS: Partial<Record<CameraControlKey, { by: 'autoExposure' | 'autoWhiteBalance'; reason: string }>> = {
  exposure: { by: 'autoExposure', reason: 'Exposición automática activa: al mover el slider se pasa a manual.' },
  whiteBalance: { by: 'autoWhiteBalance', reason: 'Balance automático activo: al mover el slider se pasa a manual.' },
};

export const CameraPanel = () => {
  const {
    devices,
    device,
    setDevice,
    snapshot,
    controls,
    syncing,
    isConnected,
    loading,
    resetting,
    error,
    clearError,
    setValue,
    setAuto,
    reload,
    resetDefaults,
  } = useCameraControls();

  const byKey = (key: CameraControlKey): CameraControl | undefined => controls.find((item) => item.key === key);
  const autoExposure = byKey('autoExposure');
  const autoWhiteBalance = byKey('autoWhiteBalance');

  return (
    <Card
      title="Cámara · parámetros de hardware"
      step="v4l2-ctl"
      actions={
        <>
          <Button variant="ghost" disabled={!isConnected} loading={loading} onClick={() => void reload()}>
            Leer
          </Button>
          <Button variant="ghost" disabled={!snapshot} loading={resetting} onClick={() => void resetDefaults()}>
            Valores por defecto
          </Button>
        </>
      }
    >
      <div className="camera-panel">
        <label className="camera-panel__device">
          <span>Dispositivo</span>
          <select value={device} disabled={!isConnected} onChange={(event) => setDevice(event.target.value)}>
            {(devices.length > 0 ? devices : [{ path: device, name: '' }]).map((item) => (
              <option key={item.path} value={item.path}>
                {item.path} {item.name && `— ${item.name}`}
              </option>
            ))}
          </select>
        </label>

        {!isConnected && <p className="camera-panel__empty">Conéctate al robot para leer la cámara.</p>}

        {snapshot && (
          <>
            <div className="camera-panel__toggles">
              {autoExposure && (
                <CameraToggle
                  label="Exposición automática"
                  checked={autoExposure.value === 1}
                  disabled={false}
                  onChange={(checked) => setAuto('autoExposure', checked)}
                />
              )}
              {autoWhiteBalance && (
                <CameraToggle
                  label="Balance de blancos automático"
                  checked={autoWhiteBalance.value === 1}
                  disabled={false}
                  onChange={(checked) => setAuto('autoWhiteBalance', checked)}
                />
              )}
            </div>

            <div className="camera-panel__sliders">
              {SLIDER_ORDER.map((key) => {
                const control = byKey(key);
                if (!control) return null;
                const lock = LOCKS[key];
                const locked = lock ? byKey(lock.by)?.value === 1 : false;
                return (
                  <CameraSlider
                    key={key}
                    control={control}
                    locked={locked}
                    lockReason={lock?.reason}
                    syncing={syncing.includes(key)}
                    onChange={(value) => setValue(key, value)}
                  />
                );
              })}
            </div>

            {snapshot.unsupported.length > 0 && (
              <p className="camera-panel__empty">No soportado por esta cámara: {snapshot.unsupported.join(', ')}</p>
            )}
          </>
        )}
      </div>
      {error && <Alert onClose={clearError}>{error}</Alert>}
    </Card>
  );
};
