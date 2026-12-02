import type { CameraControl } from '@/types';

interface CameraSliderProps {
  control: CameraControl;
  locked: boolean;
  lockReason?: string;
  syncing: boolean;
  onChange: (value: number) => void;
}

export const CameraSlider = ({ control, locked, lockReason, syncing, onChange }: CameraSliderProps) => (
  <div className={`camera-slider ${locked ? 'camera-slider--locked' : ''}`}>
    <div className="camera-slider__head">
      <label htmlFor={`slider-${control.key}`}>{control.label}</label>
      <span className="camera-slider__value">
        {syncing && <span className="camera-slider__sync" aria-label="Aplicando" />}
        {control.value}
      </span>
    </div>
    <input
      id={`slider-${control.key}`}
      type="range"
      min={control.min}
      max={control.max}
      step={control.step || 1}
      value={control.value}
      onChange={(event) => onChange(Number(event.target.value))}
      onDoubleClick={() => onChange(control.defaultValue)}
    />
    <div className="camera-slider__foot">
      <span>{control.min}</span>
      <span title="Doble clic en el slider para restaurar">
        {control.deviceName} · def {control.defaultValue}
      </span>
      <span>{control.max}</span>
    </div>
    {locked && lockReason && <p className="camera-slider__lock">{lockReason}</p>}
  </div>
);
