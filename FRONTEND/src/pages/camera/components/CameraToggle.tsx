interface CameraToggleProps {
  label: string;
  checked: boolean;
  disabled: boolean;
  onChange: (checked: boolean) => void;
}

export const CameraToggle = ({ label, checked, disabled, onChange }: CameraToggleProps) => (
  <label className="camera-toggle">
    <span>{label}</span>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`camera-toggle__switch ${checked ? 'camera-toggle__switch--on' : ''}`}
    >
      <span className="camera-toggle__thumb" />
    </button>
  </label>
);
