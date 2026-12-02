import { Alert, Button, Card, ProcessBadge } from '@/components';
import { useScripts } from '../hooks/useScripts';
import { ScriptListItem } from './ScriptListItem';
import { ScriptTelemetryView } from './ScriptTelemetryView';
import { ScriptUploadForm } from './ScriptUploadForm';
import '../scripts.scss';

/**
 * Parte 3: en vez de un único script fijo, una biblioteca de scripts Python.
 * Cada script se sube con un nombre/descripción y se ejecuta en el robot.
 */
export const ScriptsPanel = () => {
  const {
    scripts,
    selected,
    select,
    args,
    setArgs,
    showWindowOnRobot,
    setShowWindowOnRobot,
    status,
    process,
    isRunning,
    isConnected,
    roscoreActive,
    inactiveSensors,
    telemetry,
    calibrationOffset,
    applyCalibrationOffset,
    upload,
    update,
    remove,
    codeView,
    openCode,
    closeCode,
    run,
    stop,
    emergencyStop,
    pending,
    error,
    clearError,
  } = useScripts();

  const busy = pending === 'run' || pending === 'stop' || pending === 'emergency';
  const runningId = isRunning ? status?.active?.scriptId ?? null : null;

  return (
    <Card title="Scripts Python" step="Parte 3" actions={<ProcessBadge status={process} />}>
      <div className="scripts-panel">
        <ScriptUploadForm uploading={pending === 'upload'} onUpload={upload} />

        {scripts.length === 0 ? (
          <p className="scripts-panel__empty">La biblioteca está vacía. Sube tu primer script .py.</p>
        ) : (
          <ul className="scripts-panel__list">
            {scripts.map((script) => (
              <ScriptListItem
                key={script.id}
                script={script}
                selected={script.id === selected?.id}
                running={script.id === runningId}
                locked={isRunning}
                codeOpen={codeView?.id === script.id}
                pending={pending}
                onSelect={() => select(script.id)}
                onToggleCode={() => void openCode(script.id)}
                onSave={(form) => update(script.id, form)}
                onRemove={() => void remove(script.id)}
              />
            ))}
          </ul>
        )}

        {codeView && (
          <div className="script-code">
            <div className="script-code__head">
              <span>{codeView.name}</span>
              <button type="button" onClick={closeCode}>
                ✕
              </button>
            </div>
            <pre>{codeView.content}</pre>
          </div>
        )}

        {selected && (
          <div className="script-runner">
            <p className="script-runner__title">
              Ejecutar: <strong>{selected.name}</strong>
            </p>
            <label className="script-field script-field--wide">
              <span>Argumentos ROS (parámetros privados del nodo)</span>
              <input
                className="font-mono"
                value={args}
                disabled={isRunning}
                placeholder="_v_max:=0.12 _w_max:=0.5"
                onChange={(event) => setArgs(event.target.value)}
              />
            </label>
            <div className="script-runner__options">
              {calibrationOffset !== null && (
                <button type="button" disabled={isRunning} onClick={applyCalibrationOffset}>
                  Usar offset LiDAR calibrado ({calibrationOffset})
                </button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={showWindowOnRobot}
                  disabled={isRunning}
                  onChange={(event) => setShowWindowOnRobot(event.target.checked)}
                />
                Abrir ventanas OpenCV en la pantalla del robot (DISPLAY=:0)
              </label>
            </div>

            {isConnected && !roscoreActive && !isRunning && (
              <Alert tone="info">Inicia roscore (Paso 1) antes de ejecutar un script.</Alert>
            )}
            {isConnected && roscoreActive && inactiveSensors.length > 0 && !isRunning && (
              <Alert tone="warn">
                No están activos: {inactiveSensors.join(', ')}. Si tu script los usa, inícialos primero.
              </Alert>
            )}

            <div className="script-runner__actions">
              <Button
                variant="success"
                disabled={!isConnected || !roscoreActive || isRunning || busy}
                loading={pending === 'run'}
                onClick={() => void run()}
              >
                Subir al robot y ejecutar
              </Button>
              <Button variant="secondary" disabled={!isRunning || busy} loading={pending === 'stop'} onClick={() => void stop()}>
                Detener
              </Button>
              <button
                type="button"
                className="script-runner__estop"
                disabled={!isConnected || pending === 'emergency'}
                onClick={() => void emergencyStop()}
                title="Detiene el script y publica velocidad cero en /cmd_vel durante 3 s"
              >
                PARADA DE EMERGENCIA
              </button>
            </div>
          </div>
        )}

        {isRunning && status?.active && (
          <p className="scripts-panel__active">
            ▶ {status.active.name}
            {status.active.args && ` · ${status.active.args}`}
            {status.active.startedAt && ` · desde ${new Date(status.active.startedAt).toLocaleTimeString()}`}
          </p>
        )}
        {isRunning && <ScriptTelemetryView telemetry={telemetry} />}
      </div>
      {error && <Alert onClose={clearError}>{error}</Alert>}
    </Card>
  );
};
