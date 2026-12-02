import { Alert, Button, Card, ProcessRow } from '@/components';
import { CAMERA_LAUNCH_FILES, type CameraLaunchFile } from '@/types';
import { useRosSystem } from '../hooks/useRosSystem';
import { TopicCheck } from './TopicCheck';
import '../ros-system.scss';

export const RosSystemPanel = () => {
  const {
    roscore,
    cameraDriver,
    isConnected,
    launchFile,
    setLaunchFile,
    topics,
    lastStopAll,
    startRosCore,
    stopRosCore,
    startCameraDriver,
    stopCameraDriver,
    checkTopics,
    stopAll,
    pending,
    error,
    clearError,
  } = useRosSystem();

  const busy = pending !== null;

  return (
    <Card
      title="Sistema ROS Noetic"
      actions={
        <Button variant="ghost" disabled={!isConnected || busy} loading={pending === 'stopAll'} onClick={() => void stopAll()}>
          Detener todo
        </Button>
      }
    >
      <div className="ros-system">
        <ProcessRow
          step="Paso 1"
          title="Núcleo de ROS"
          command="roscore"
          status={roscore}
          disabled={!isConnected || busy}
          starting={pending === 'roscore:start'}
          stopping={pending === 'roscore:stop'}
          onStart={() => void startRosCore()}
          onStop={() => void stopRosCore()}
        />
        <ProcessRow
          step="Paso 3"
          title="Cámara Orbbec DaBai"
          command={`roslaunch astra_camera ${launchFile}.launch`}
          status={cameraDriver}
          disabled={!isConnected || busy}
          starting={pending === 'camera:start'}
          stopping={pending === 'camera:stop'}
          onStart={() => void startCameraDriver()}
          onStop={() => void stopCameraDriver()}
          extra={
            <label className="ros-system__select">
              <span>Archivo launch (si dabai_u3 falla, usa dabai_dc1)</span>
              <select
                value={launchFile}
                disabled={busy}
                onChange={(event) => setLaunchFile(event.target.value as CameraLaunchFile)}
              >
                {CAMERA_LAUNCH_FILES.map((file) => (
                  <option key={file} value={file}>
                    {file}.launch
                  </option>
                ))}
              </select>
            </label>
          }
        />
        <TopicCheck report={topics} disabled={!isConnected || busy} loading={pending === 'topics'} onCheck={() => void checkTopics()} />
      </div>

      {lastStopAll && lastStopAll.failed.length > 0 && (
        <Alert tone="warn">
          {lastStopAll.failed.map((item) => `${item.name}: ${item.message}`).join('\n')}
        </Alert>
      )}
      {error && <Alert onClose={clearError}>{error}</Alert>}
    </Card>
  );
};
