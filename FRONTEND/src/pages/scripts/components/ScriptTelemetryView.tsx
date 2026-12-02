import type { ScriptTelemetry, TelemetryValue } from '@/types';

const formatValue = (value: TelemetryValue): string => {
  if (value === null) return '—';
  if (typeof value === 'number') return Number.isInteger(value) ? String(value) : value.toFixed(3);
  if (typeof value === 'boolean') return value ? 'sí' : 'no';
  return value;
};

const STATE_KEYS = ['estado', 'state'];
const EXAMPLE = '@telemetria {"estado": "AVANZAR", "id": 3}';

/** Muestra cualquier línea "@telemetria {json}" que imprima el script. */
export const ScriptTelemetryView = ({ telemetry }: { telemetry: ScriptTelemetry | null }) => {
  if (!telemetry) {
    return (
      <p className="script-telemetry__empty">
        Sin telemetría todavía. Tu script puede imprimir <code>{EXAMPLE}</code> para verla aquí.
      </p>
    );
  }
  const entries = Object.entries(telemetry.values);
  const stateEntry = entries.find(([key]) => STATE_KEYS.includes(key.toLowerCase()));
  const rest = entries.filter((entry) => entry !== stateEntry);

  return (
    <div className="script-telemetry">
      {stateEntry && <div className="script-telemetry__state">{formatValue(stateEntry[1])}</div>}
      <dl className="script-telemetry__grid">
        {rest.map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd title={formatValue(value)}>{formatValue(value)}</dd>
          </div>
        ))}
      </dl>
      <span className="script-telemetry__time">{new Date(telemetry.receivedAt).toLocaleTimeString()}</span>
    </div>
  );
};
