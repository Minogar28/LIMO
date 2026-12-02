import { useEffect, useState } from 'react';
import { useProcess, useRealtime } from '@/hooks';
import { limoService } from '@/services/limoService';
import { isProcessActive, type LidarFrame } from '@/types';

export interface UseLidarStream {
  enabled: boolean;
  setEnabled: (value: boolean) => void;
  frame: LidarFrame | null;
  message: string | null;
  live: boolean;
}

const STALE_MS = 3000;

/** Barridos del LiDAR en vivo vía Server-Sent Events. */
export const useLidarStream = (): UseLidarStream => {
  const { connection } = useRealtime();
  const roscore = useProcess('roscore');
  const lidar = useProcess('lidar');
  const [enabled, setEnabled] = useState(true);
  const [frame, setFrame] = useState<LidarFrame | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const ready = connection.state === 'connected' && isProcessActive(roscore) && isProcessActive(lidar);

  useEffect(() => {
    if (!enabled || !ready) {
      setFrame(null);
      return undefined;
    }
    // EventSource reintenta solo (retry: 4000 enviado por el backend).
    const source = new EventSource(limoService.stream.lidarUrl());
    source.addEventListener('scan', (event) => {
      try {
        setFrame(JSON.parse((event as MessageEvent<string>).data) as LidarFrame);
        setMessage(null);
      } catch {
        // Mensaje corrupto: se ignora.
      }
    });
    source.addEventListener('status', (event) => {
      try {
        setMessage((JSON.parse((event as MessageEvent<string>).data) as { message: string }).message);
      } catch {
        setMessage(null);
      }
    });
    return () => source.close();
  }, [enabled, ready]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  let shownMessage = message;
  if (connection.state !== 'connected') shownMessage = 'Conéctate al LIMO por SSH.';
  else if (!isProcessActive(roscore)) shownMessage = 'Inicia roscore (Paso 1).';
  else if (!isProcessActive(lidar)) shownMessage = 'Inicia la base + LiDAR (Paso 2).';

  const live = frame !== null && now - new Date(frame.receivedAt).getTime() < STALE_MS;

  return { enabled, setEnabled, frame, message: shownMessage, live };
};
