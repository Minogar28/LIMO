import type { ReactNode } from 'react';

interface CardProps {
  title: string;
  step?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
}

export const Card = ({ title, step, actions, children, className = '' }: CardProps) => (
  <section className={`rounded-xl border border-panel-border bg-panel-card p-5 shadow-lg ${className}`}>
    <header className="mb-4 flex flex-wrap items-center justify-between gap-2">
      <div className="flex items-center gap-2">
        {step && (
          <span className="rounded-md bg-sky-500/15 px-2 py-0.5 text-xs font-semibold text-sky-300">{step}</span>
        )}
        <h2 className="text-base font-semibold text-slate-100">{title}</h2>
      </div>
      {actions && <div className="flex items-center gap-2">{actions}</div>}
    </header>
    {children}
  </section>
);
