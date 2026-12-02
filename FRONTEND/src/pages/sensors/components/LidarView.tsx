import { useEffect, useMemo, useRef, useState } from 'react';
import { StatusBadge } from '@/components';
import { useCalibration } from '@/store/calibrationStore';
import type { LidarFrame } from '@/types';
import { useLidarStream } from '../hooks/useLidarStream';

const RANGES_M = [1, 2, 4, 8] as const;
const FRONT_SECTOR_RAD = (20 * Math.PI) / 180;

const normalize = (angle: number): number => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Distancia mínima en el sector frontal (±20°), ya con el offset de calibración. */
const frontMin = (frame: LidarFrame, offset: number): number | null => {
  let min: number | null = null;
  frame.ranges.forEach((range, index) => {
    if (range === null) return;
    const angle = normalize(frame.angleMin + index * frame.angleIncrement + offset);
    if (Math.abs(angle) <= FRONT_SECTOR_RAD && (min === null || range < min)) min = range;
  });
  return min;
};

const draw = (canvas: HTMLCanvasElement, frame: LidarFrame | null, maxRange: number, offset: number): void => {
  const ratio = window.devicePixelRatio || 1;
  const size = canvas.clientWidth;
  if (canvas.width !== size * ratio) {
    canvas.width = size * ratio;
    canvas.height = size * ratio;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, size, size);

  const center = size / 2;
  const scale = (size / 2 - 12) / maxRange;

  // Anillos de distancia cada metro (o cada 0.25 m en la escala de 1 m).
  const ringStep = maxRange <= 1 ? 0.25 : maxRange <= 2 ? 0.5 : 1;
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
  ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
  ctx.font = '10px ui-monospace, monospace';
  ctx.lineWidth = 1;
  for (let r = ringStep; r <= maxRange + 1e-6; r += ringStep) {
    ctx.beginPath();
    ctx.arc(center, center, r * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillText(`${r} m`, center + 3, center - r * scale + 11);
  }
  ctx.beginPath();
  ctx.moveTo(center, 6);
  ctx.lineTo(center, size - 6);
  ctx.moveTo(6, center);
  ctx.lineTo(size - 6, center);
  ctx.stroke();

  // Sector frontal.
  ctx.fillStyle = 'rgba(56, 189, 248, 0.08)';
  ctx.beginPath();
  ctx.moveTo(center, center);
  ctx.arc(center, center, maxRange * scale, -Math.PI / 2 - FRONT_SECTOR_RAD, -Math.PI / 2 + FRONT_SECTOR_RAD);
  ctx.closePath();
  ctx.fill();

  // Puntos: ángulo ROS 0 = frente (arriba), positivo = izquierda.
  if (frame) {
    ctx.fillStyle = '#34d399';
    frame.ranges.forEach((range, index) => {
      if (range === null || range > maxRange) return;
      const angle = frame.angleMin + index * frame.angleIncrement + offset;
      const x = center - Math.sin(angle) * range * scale;
      const y = center - Math.cos(angle) * range * scale;
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    });
  }

  // Robot (LIMO ≈ 0.32 × 0.22 m) con flecha hacia el frente.
  const w = Math.max(6, 0.22 * scale);
  const h = Math.max(8, 0.32 * scale);
  ctx.fillStyle = 'rgba(56, 189, 248, 0.35)';
  ctx.strokeStyle = '#38bdf8';
  ctx.fillRect(center - w / 2, center - h / 2, w, h);
  ctx.strokeRect(center - w / 2, center - h / 2, w, h);
  ctx.beginPath();
  ctx.moveTo(center, center - h / 2 - 8);
  ctx.lineTo(center - 5, center - h / 2 - 1);
  ctx.lineTo(center + 5, center - h / 2 - 1);
  ctx.closePath();
  ctx.fillStyle = '#38bdf8';
  ctx.fill();
};

export const LidarView = () => {
  const { enabled, setEnabled, frame, message, live } = useLidarStream();
  const calibration = useCalibration();
  const [maxRange, setMaxRange] = useState<number>(4);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const offset = calibration?.suggestedOffsetRad ?? 0;

  useEffect(() => {
    if (canvasRef.current) draw(canvasRef.current, frame, maxRange, offset);
  }, [frame, maxRange, offset]);

  useEffect(() => {
    const onResize = () => canvasRef.current && draw(canvasRef.current, frame, maxRange, offset);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [frame, maxRange, offset]);

  const front = useMemo(() => (frame ? frontMin(frame, offset) : null), [frame, offset]);

  return (
    <div className="sensor-view">
      <div className="sensor-view__head">
        <span className="sensor-view__title">LiDAR (/scan)</span>
        <StatusBadge tone={live ? 'ok' : 'idle'} label={live ? 'En vivo' : 'Sin datos'} pulse={live} />
      </div>

      <div className="sensor-view__toolbar">
        <div className="sensor-view__segmented">
          {RANGES_M.map((range) => (
            <button
              key={range}
              type="button"
              className={range === maxRange ? 'is-active' : ''}
              onClick={() => setMaxRange(range)}
            >
              {range} m
            </button>
          ))}
        </div>
        <span className="sensor-view__stat">
          Frente: <strong>{front !== null ? `${front.toFixed(2)} m` : '—'}</strong>
        </span>
        <label>
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          Ver
        </label>
      </div>

      <div className="sensor-view__screen sensor-view__screen--lidar">
        <canvas ref={canvasRef} />
        {!live && message && <p className="sensor-view__hint">{message}</p>}
      </div>
      <p className="sensor-view__footer">
        Arriba = frente del robot{offset !== 0 ? ` (offset calibrado ${offset} rad aplicado)` : ''}. Sector azul: ±20°.
      </p>
    </div>
  );
};
