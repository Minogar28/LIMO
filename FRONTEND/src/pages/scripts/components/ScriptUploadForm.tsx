import { useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components';
import type { ScriptUploadForm as UploadForm } from '../hooks/useScripts';

interface ScriptUploadFormProps {
  uploading: boolean;
  onUpload: (form: UploadForm) => Promise<boolean>;
}

const EMPTY: UploadForm = { name: '', description: '', defaultArgs: '', file: null };

/** Subir un .py a la biblioteca indicando de qué trata. */
export const ScriptUploadForm = ({ uploading, onUpload }: ScriptUploadFormProps) => {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<UploadForm>(EMPTY);
  const fileRef = useRef<HTMLInputElement>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (await onUpload(form)) {
      setForm(EMPTY);
      if (fileRef.current) fileRef.current.value = '';
      setOpen(false);
    }
  };

  if (!open) {
    return (
      <Button variant="ghost" className="self-start" onClick={() => setOpen(true)}>
        + Subir script Python
      </Button>
    );
  }

  return (
    <form className="script-upload" onSubmit={(event) => void submit(event)}>
      <label className="script-field">
        <span>¿De qué trata? (nombre)</span>
        <input
          value={form.name}
          maxLength={80}
          placeholder="Ej. Navegación por marcadores ArUco"
          onChange={(event) => setForm({ ...form, name: event.target.value })}
        />
      </label>
      <label className="script-field">
        <span>Archivo .py</span>
        <input
          ref={fileRef}
          type="file"
          accept=".py,text/x-python"
          onChange={(event) => {
            const file = event.target.files?.[0] ?? null;
            setForm((previous) => ({
              ...previous,
              file,
              name: previous.name || (file ? file.name.replace(/\.py$/i, '').replace(/[_-]+/g, ' ') : ''),
            }));
          }}
        />
      </label>
      <label className="script-field script-field--wide">
        <span>Descripción</span>
        <textarea
          rows={2}
          maxLength={1000}
          placeholder="Qué hace, qué sensores usa, cómo validarlo…"
          value={form.description}
          onChange={(event) => setForm({ ...form, description: event.target.value })}
        />
      </label>
      <label className="script-field script-field--wide">
        <span>Argumentos ROS por defecto (opcional)</span>
        <input
          className="font-mono"
          placeholder="_v_max:=0.12 _w_max:=0.5"
          value={form.defaultArgs}
          onChange={(event) => setForm({ ...form, defaultArgs: event.target.value })}
        />
      </label>
      <div className="script-upload__actions">
        <Button type="submit" loading={uploading}>
          Guardar en la biblioteca
        </Button>
        <Button variant="ghost" onClick={() => setOpen(false)}>
          Cancelar
        </Button>
      </div>
    </form>
  );
};
