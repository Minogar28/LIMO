type Tone = 'ok' | 'warn' | 'error' | 'idle' | 'info';

interface StatusBadgeProps {
  tone: Tone;
  label: string;
  pulse?: boolean;
}

const TONES: Record<Tone, { dot: string; text: string; bg: string }> = {
  ok: { dot: 'bg-emerald-400', text: 'text-emerald-300', bg: 'bg-emerald-500/10' },
  warn: { dot: 'bg-amber-400', text: 'text-amber-300', bg: 'bg-amber-500/10' },
  error: { dot: 'bg-rose-400', text: 'text-rose-300', bg: 'bg-rose-500/10' },
  idle: { dot: 'bg-slate-500', text: 'text-slate-400', bg: 'bg-slate-500/10' },
  info: { dot: 'bg-sky-400', text: 'text-sky-300', bg: 'bg-sky-500/10' },
};

export const StatusBadge = ({ tone, label, pulse = false }: StatusBadgeProps) => {
  const style = TONES[tone];
  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-2.5 py-1 text-xs font-medium ${style.bg} ${style.text}`}>
      <span className={`h-2 w-2 rounded-full ${style.dot} ${pulse ? 'animate-pulse' : ''}`} />
      {label}
    </span>
  );
};

export type { Tone as StatusTone };
