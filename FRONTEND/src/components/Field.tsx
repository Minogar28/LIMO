import type { InputHTMLAttributes } from 'react';

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: string;
}

export const Field = ({ label, hint, id, className = '', ...rest }: FieldProps) => {
  const inputId = id ?? `field-${label.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <label htmlFor={inputId} className="flex flex-col gap-1 text-sm">
      <span className="text-panel-muted">{label}</span>
      <input
        id={inputId}
        className={`rounded-lg border border-panel-border bg-slate-900/60 px-3 py-2 text-slate-100 outline-none
          transition focus:border-sky-500 disabled:opacity-60 ${className}`}
        {...rest}
      />
      {hint && <span className="text-xs text-panel-muted">{hint}</span>}
    </label>
  );
};
