import { useCallback, useEffect, useRef, useState } from 'react';
import { useProcess, useRealtime } from '@/hooks';
import { limoService } from '@/services/limoService';
import { isProcessActive } from '@/types';

export type StreamState = 'off' | 'waiting' | 'connecting' | 'live' | 'error';

export interface QualityPreset {
  id: 'low' | 'medium' | 'high';
  label: string;
  width: number;
  fps: number;
  quality: number;
}

export const QUALITY_PRESETS: readonly QualityPreset[] = [
  { id: 'low', label: 'Baja (Wi-Fi lento)', width: 320, fps: 5, quality: 50 },
  { id: 'medium', label: 'Media', width: 480, fps: 8, quality: 60 },
  { id: 'high', label: 'Alta', width: 640, fps: 12, quality: 75 },
];

const TOPIC_KEY = 'limo-panel:camera-topic';
const RETRY_MS = 4000;

export interface UseCameraStream {
  enabled: boolean;
  setEnabled: (value: boolean) => void;
  topics: string[];
  topic: string;
  setTopic: (value: string) => void;
  refreshTopics: () => Promise<void>;
  loadingTopics: boolean;
  preset: QualityPreset;
  setPresetId: (id: QualityPreset['id']) => void;
  /** URL MJPEG para <img src>, null si no se debe mostrar. */
  src: string | null;
  state: StreamState;
  hint: string | null;
  onFrameLoaded: () => void;
  onStreamError: () => void;
}

/** Cámara del robot en el navegador (MJPEG generado por el backend). */
export const useCameraStream = (): UseCameraStream => {
  const { connection } = useRealtime();
  const roscore = useProcess('roscore');
  const cameraDriver = useProcess('cameraDriver');
  const [enabled, setEnabled] = useState(true);
  const [topics, setTopics] = useState<string[]>([]);
  const [topic, setTopicState] = useState<string>(() => window.localStorage.getItem(TOPIC_KEY) ?? '');
  const [loadingTopics, setLoadingTopics] = useState(false);
  const [presetId, setPresetId] = useState<QualityPreset['id']>('medium');
  const [nonce, setNonce] = useState(0);
  const [state, setState] = useState<StreamState>('off');
  const retryTimer = useRef<number | null>(null);

  const ready = connection.state === 'connected' && isProcessActive(roscore);
  const preset = QUALITY_PRESETS.find((item) => item.id === presetId) ?? QUALITY_PRESETS[1];

  const setTopic = useCallback((value: string) => {
    setTopicState(value);
    window.localStorage.setItem(TOPIC_KEY, value);
  }, []);

  const refreshTopics = useCallback(async () => {
    setLoadingTopics(true);
    try {
      const list = await limoService.stream.getCameraTopics();
      setTopics(list);
      setTopicState((current) => (current && list.includes(current) ? current : list[0] ?? current));
    } catch {
      setTopics([]);
    } finally {
      setLoadingTopics(false);
    }
  }, []);

  // Al arrancar roscore / el driver de cámara aparecen tópicos nuevos.
  useEffect(() => {
    if (ready) void refreshTopics();
  }, [ready, cameraDriver?.state, refreshTopics]);

  const active = enabled && ready && topic.length > 0;

  useEffect(() => {
    setState(active ? 'connecting' : enabled ? 'waiting' : 'off');
  }, [active, enabled, topic, presetId, nonce]);

  useEffect(
    () => () => {
      if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
    },
    [],
  );

  const onFrameLoaded = useCallback(() => setState('live'), []);

  // Un <img> no reintenta solo: se fuerza una URL nueva tras unos segundos.
  const onStreamError = useCallback(() => {
    setState('error');
    if (retryTimer.current !== null) window.clearTimeout(retryTimer.current);
    retryTimer.current = window.setTimeout(() => {
      retryTimer.current = null;
      setNonce((value) => value + 1);
    }, RETRY_MS);
  }, []);

  let hint: string | null = null;
  if (connection.state !== 'connected') hint = 'Conéctate al LIMO por SSH.';
  else if (!isProcessActive(roscore)) hint = 'Inicia roscore (Paso 1).';
  else if (topics.length === 0) hint = 'No hay tópicos de imagen. Inicia el driver de cámara (Paso 3).';
  else if (state === 'error') hint = 'Se perdió el stream. Reintentando…';
  else if (state === 'connecting') hint = 'Abriendo stream…';

  return {
    enabled,
    setEnabled,
    topics,
    topic,
    setTopic,
    refreshTopics,
    loadingTopics,
    preset,
    setPresetId,
    src: active
      ? limoService.stream.cameraUrl(topic, { width: preset.width, fps: preset.fps, quality: preset.quality, nonce })
      : null,
    state,
    hint,
    onFrameLoaded,
    onStreamError,
  };
};
