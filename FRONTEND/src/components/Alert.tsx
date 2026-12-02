import type { ReactNode } from 'react';

interface AlertProps {
  tone?: 'error' | 'warn' | 'info';
  children: ReactNode;
  onClose?: () => void;
}

const TONES = {
  error: 'border-rose-500/40 bg-rose-500/10 text-rose-200',
  warn: 'border-amber-500/40 bg-amber-500/10 text-amber-200',
  info: 'border-sky-500/40 bg-sky-500/10 text-sky-200',
} as const;

export const Alert = ({ tone = 'error', children, onClose }: AlertProps) => (
  <div className={`mt-3 flex items-start justify-between gap-3 rounded-lg border px-3 py-2 text-sm ${TONES[tone]}`}>
    <div className="whitespace-pre-wrap break-words">{children}</div>
    {onClose && (
      <button type="button" onClick={onClose} className="text-xs opacity-70 hover:opacity-100" aria-label="Cerrar">
        ✕
      </button>
    )}
  </div>
);
