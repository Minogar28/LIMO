import type { ChecklistItem } from '../hooks/useStartupChecklist';

interface StartupChecklistProps {
  items: ChecklistItem[];
  progress: number;
}

export const StartupChecklist = ({ items, progress }: StartupChecklistProps) => (
  <div className="startup-checklist">
    <div className="startup-checklist__bar">
      <div style={{ width: `${progress}%` }} />
    </div>
    <ol>
      {items.map((item, index) => (
        <li key={item.id} className={item.done ? 'is-done' : ''}>
          <span className="startup-checklist__index">{item.done ? '✓' : index}</span>
          {item.label}
        </li>
      ))}
    </ol>
  </div>
);
