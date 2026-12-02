import { useState } from 'react';
import { Button } from '@/components';
import type { ScriptInfo } from '@/types';
import type { ScriptEditForm } from '../hooks/useScripts';

interface ScriptListItemProps {
  script: ScriptInfo;
  selected: boolean;
  running: boolean;
  locked: boolean;
  codeOpen: boolean;
  pending: string | null;
  onSelect: () => void;
  onToggleCode: () => void;
  onSave: (form: ScriptEditForm) => Promise<boolean>;
  onRemove: () => void;
}

const formatSize = (bytes: number): string => (bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`);

export const ScriptListItem = ({
  script,
  selected,
  running,
  locked,
  codeOpen,
  pending,
  onSelect,
  onToggleCode,
  onSave,
  onRemove,
}: ScriptListItemProps) => {
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState<ScriptEditForm>({
    name: script.name,
    description: script.description,
    defaultArgs: script.defaultArgs,
    file: null,
  });

  const startEdit = () => {
    setForm({ name: script.name, description: script.description, defaultArgs: script.defaultArgs, file: null });
    setEditing(true);
  };

  return (
    <li className={`script-item ${selected ? 'script-item--selected' : ''}`}>
      <button type="button" className="script-item__main" disabled={locked} onClick={onSelect}>
        <span className="script-item__radio" aria-hidden>
          {selected ? '●' : '○'}
        </span>
        <span className="script-item__text">
          <span className="script-item__name">
            {script.name}
            {running && <em className="script-item__running">en ejecución</em>}
          </span>
          {script.description && <span className="script-item__description">{script.description}</span>}
          <span className="script-item__meta">
            {script.fileName} · {formatSize(script.sizeBytes)} · actualizado{' '}
            {new Date(script.updatedAt).toLocaleDateString()}
          </span>
        </span>
      </button>

      <div className="script-item__tools">
        <button type="button" onClick={onToggleCode} disabled={pending === `code:${script.id}`}>
          {codeOpen ? 'Ocultar código' : 'Ver código'}
        </button>
        <button type="button" onClick={startEdit} disabled={editing}>
          Editar
        </button>
        <button type="button" className="is-danger" onClick={onRemove} disabled={running}>
          Eliminar
        </button>
      </div>

      {editing && (
        <div className="script-edit">
          <label className="script-field">
            <span>Nombre</span>
            <input value={form.name} maxLength={80} onChange={(event) => setForm({ ...form, name: event.target.value })} />
          </label>
          <label className="script-field">
            <span>Reemplazar archivo .py (opcional)</span>
            <input
              type="file"
              accept=".py,text/x-python"
              onChange={(event) => setForm({ ...form, file: event.target.files?.[0] ?? null })}
            />
          </label>
          <label className="script-field script-field--wide">
            <span>Descripción</span>
            <textarea
              rows={2}
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </label>
          <label className="script-field script-field--wide">
            <span>Argumentos por defecto</span>
            <input
              className="font-mono"
              value={form.defaultArgs}
              onChange={(event) => setForm({ ...form, defaultArgs: event.target.value })}
            />
          </label>
          <div className="script-upload__actions">
            <Button
              loading={pending === `update:${script.id}`}
              onClick={() => {
                void onSave(form).then((ok) => {
                  if (ok) setEditing(false);
                });
              }}
            >
              Guardar cambios
            </Button>
            <Button variant="ghost" onClick={() => setEditing(false)}>
              Cancelar
            </Button>
          </div>
        </div>
      )}
    </li>
  );
};
