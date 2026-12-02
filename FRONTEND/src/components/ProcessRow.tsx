import type { ReactNode } from 'react';
import { isProcessActive, type ProcessStatus } from '@/types';
import { Button } from './Button';
import { ProcessBadge } from './ProcessBadge';

interface ProcessRowProps {
  step: string;
  title: string;
  command: string;
  status: ProcessStatus | undefined;
  disabled: boolean;
  starting: boolean;
  stopping: boolean;
  onStart: () => void;
  onStop: () => void;
  extra?: ReactNode;
}

/** Fila genérica para un proceso ROS gestionado (Iniciar / Detener / estado / PID). */
export const ProcessRow = ({
  step,
  title,
  command,
  status,
  disabled,
  starting,
  stopping,
  onStart,
  onStop,
  extra,
}: ProcessRowProps) => {
  const active = isProcessActive(status);
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-panel-border bg-slate-900/40 p-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-sky-400">{step}</p>
          <p className="text-sm font-medium text-slate-100">{title}</p>
        </div>
        <ProcessBadge status={status} />
      </div>
      <code className="block overflow-x-auto whitespace-nowrap rounded bg-black/40 px-2 py-1 font-mono text-xs text-emerald-300">
        {command}
      </code>
      {extra}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant="success" disabled={disabled || active} loading={starting} onClick={onStart}>
          Iniciar
        </Button>
        <Button
          variant="danger"
          disabled={disabled || !active}
          loading={stopping}
          onClick={() => {
            if (
              status?.state === 'external' &&
              !window.confirm(`"${title}" se lanzó desde una terminal del robot. ¿Detenerlo igualmente (equivale a Ctrl+C)?`)
            ) {
              return;
            }
            onStop();
          }}
          title={status?.state === 'external' ? 'Lanzado desde una terminal: se detendrá como con Ctrl+C' : undefined}
        >
          Detener
        </Button>
        {status?.pid && <span className="ml-auto font-mono text-xs text-panel-muted">PID {status.pid}</span>}
      </div>
    </div>
  );
};
