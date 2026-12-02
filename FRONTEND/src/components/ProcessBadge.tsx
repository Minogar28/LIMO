import type { ProcessStatus } from '@/types';
import { StatusBadge, type StatusTone } from './StatusBadge';

const MAP: Record<ProcessStatus['state'], { tone: StatusTone; label: string }> = {
  running: { tone: 'ok', label: 'Corriendo' },
  external: { tone: 'info', label: 'Corriendo (terminal)' },
  stopped: { tone: 'idle', label: 'Detenido' },
  unknown: { tone: 'idle', label: 'Sin conexión' },
};

export const ProcessBadge = ({ status }: { status: ProcessStatus | undefined }) => {
  const entry = MAP[status?.state ?? 'unknown'];
  return <StatusBadge tone={entry.tone} label={entry.label} pulse={status?.state === 'running'} />;
};
