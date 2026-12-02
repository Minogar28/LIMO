import { StatusBadge } from '@/components';
import { QUALITY_PRESETS, useCameraStream } from '../hooks/useCameraStream';

export const CameraView = () => {
  const {
    enabled,
    setEnabled,
    topics,
    topic,
    setTopic,
    refreshTopics,
    loadingTopics,
    preset,
    setPresetId,
    src,
    state,
    hint,
    onFrameLoaded,
    onStreamError,
  } = useCameraStream();

  return (
    <div className="sensor-view">
      <div className="sensor-view__head">
        <span className="sensor-view__title">Cámara</span>
        <StatusBadge
          tone={state === 'live' ? 'ok' : state === 'error' ? 'error' : state === 'connecting' ? 'warn' : 'idle'}
          label={state === 'live' ? 'En vivo' : state === 'connecting' ? 'Conectando' : state === 'error' ? 'Sin señal' : 'Apagada'}
          pulse={state === 'live'}
        />
      </div>

      <div className="sensor-view__toolbar">
        <select value={topic} onChange={(event) => setTopic(event.target.value)} disabled={topics.length === 0}>
          {topics.length === 0 && <option value={topic}>{topic || 'Sin tópicos'}</option>}
          {topics.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <button type="button" onClick={() => void refreshTopics()} disabled={loadingTopics} title="Recargar tópicos">
          ↻
        </button>
        <select value={preset.id} onChange={(event) => setPresetId(event.target.value as typeof preset.id)}>
          {QUALITY_PRESETS.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          Ver
        </label>
      </div>

      <div className="sensor-view__screen sensor-view__screen--camera">
        {src && (
          <img
            key={src}
            src={src}
            alt={`Cámara ${topic}`}
            onLoad={onFrameLoaded}
            onError={onStreamError}
          />
        )}
        {hint && state !== 'live' && <p className="sensor-view__hint">{hint}</p>}
        {!enabled && <p className="sensor-view__hint">Vista desactivada.</p>}
      </div>
      <p className="sensor-view__footer">
        Tip: los scripts pueden publicar una imagen anotada (ej. <code>/aruco/debug_image</code>) y verla aquí.
      </p>
    </div>
  );
};
