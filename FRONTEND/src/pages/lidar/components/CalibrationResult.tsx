import { StatusBadge } from '@/components';
import type { LidarCalibrationResult } from '@/types';

const ORIENTATION_LABEL = {
  front: 'LiDAR orientado al frente',
  rear: 'LiDAR invertido (180°)',
  ambiguous: 'Resultado ambiguo',
} as const;

export const CalibrationResult = ({ result }: { result: LidarCalibrationResult }) => (
  <div className="calibration-result">
    <div className="calibration-result__metrics">
      <div>
        <span>Ángulo</span>
        <strong>{result.angleDeg.toFixed(1)}°</strong>
      </div>
      <div>
        <span>Distancia</span>
        <strong>{result.distanceM >= 99 ? '—' : `${result.distanceM.toFixed(2)} m`}</strong>
      </div>
      <div>
        <span>Offset sugerido</span>
        <strong>{result.suggestedOffsetRad === null ? '—' : result.suggestedOffsetRad.toFixed(5)}</strong>
      </div>
    </div>
    <StatusBadge tone={result.orientation === 'ambiguous' ? 'warn' : 'ok'} label={ORIENTATION_LABEL[result.orientation]} />
    {result.warnings.length > 0 && (
      <ul className="calibration-result__warnings">
        {result.warnings.map((warning) => (
          <li key={warning}>⚠ {warning}</li>
        ))}
      </ul>
    )}
    <p className="calibration-result__time">
      Medido {new Date(result.measuredAt).toLocaleString()} · {result.samples} muestras
    </p>
  </div>
);
