import { useCallback, useEffect, useMemo, useState } from 'react';
import { useAsyncAction, useProcess, useRealtime } from '@/hooks';
import { limoService } from '@/services/limoService';
import { useCalibration } from '@/store/calibrationStore';
import {
  isProcessActive,
  type ProcessStatus,
  type ScriptInfo,
  type ScriptRunStatus,
  type ScriptTelemetry,
} from '@/types';

export interface ScriptUploadForm {
  name: string;
  description: string;
  defaultArgs: string;
  file: File | null;
}

export interface ScriptEditForm {
  name: string;
  description: string;
  defaultArgs: string;
  file: File | null;
}

export interface CodeView {
  id: string;
  name: string;
  content: string;
}

export interface UseScripts {
  scripts: ScriptInfo[];
  selected: ScriptInfo | undefined;
  select: (id: string) => void;
  args: string;
  setArgs: (value: string) => void;
  showWindowOnRobot: boolean;
  setShowWindowOnRobot: (value: boolean) => void;
  status: ScriptRunStatus | null;
  process: ProcessStatus | undefined;
  isRunning: boolean;
  isConnected: boolean;
  roscoreActive: boolean;
  inactiveSensors: string[];
  telemetry: ScriptTelemetry | null;
  calibrationOffset: number | null;
  applyCalibrationOffset: () => void;
  upload: (form: ScriptUploadForm) => Promise<boolean>;
  update: (id: string, form: ScriptEditForm) => Promise<boolean>;
  remove: (id: string) => Promise<void>;
  codeView: CodeView | null;
  openCode: (id: string) => Promise<void>;
  closeCode: () => void;
  run: () => Promise<void>;
  stop: () => Promise<void>;
  emergencyStop: () => Promise<void>;
  reload: () => Promise<void>;
  pending: string | null;
  error: string | null;
  clearError: () => void;
}

const MAX_FILE_BYTES = 1024 * 1024;
const OFFSET_REGEX = /(^|\s)_offset_lidar_rad:=\S*/;

const readPythonFile = async (file: File): Promise<string> => {
  if (!/\.py$/i.test(file.name)) throw new Error('Solo se aceptan archivos .py');
  if (file.size > MAX_FILE_BYTES) throw new Error('El archivo supera 1 MB.');
  const content = await file.text();
  if (content.trim().length === 0) throw new Error('El archivo está vacío.');
  return content;
};

/** Parte 3: biblioteca de scripts Python + ejecución en el robot. */
export const useScripts = (): UseScripts => {
  const { connection, scriptTelemetry, applyProcess } = useRealtime();
  const process = useProcess('userScript');
  const roscore = useProcess('roscore');
  const lidar = useProcess('lidar');
  const cameraDriver = useProcess('cameraDriver');
  const calibration = useCalibration();
  const { pending, error, run: runAction, clearError } = useAsyncAction();

  const [scripts, setScripts] = useState<ScriptInfo[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [args, setArgs] = useState('');
  const [showWindowOnRobot, setShowWindowOnRobot] = useState(false);
  const [status, setStatus] = useState<ScriptRunStatus | null>(null);
  const [codeView, setCodeView] = useState<CodeView | null>(null);

  const isConnected = connection.state === 'connected';
  const isRunning = isProcessActive(process);
  const selected = scripts.find((item) => item.id === selectedId);

  const reload = useCallback(async () => {
    const list = await runAction('list', () => limoService.scripts.list());
    if (list) setScripts(list);
  }, [runAction]);

  useEffect(() => {
    void reload();
  }, [reload]);

  // Selecciona el primero disponible y propone sus argumentos por defecto.
  useEffect(() => {
    if (selectedId && scripts.some((item) => item.id === selectedId)) return;
    const first = scripts[0];
    setSelectedId(first?.id ?? null);
    setArgs(first?.defaultArgs ?? '');
  }, [scripts, selectedId]);

  useEffect(() => {
    if (!isConnected) return;
    limoService.scripts.getStatus().then(setStatus).catch(() => undefined);
  }, [isConnected, process?.state]);

  const select = useCallback(
    (id: string) => {
      setSelectedId(id);
      setArgs(scripts.find((item) => item.id === id)?.defaultArgs ?? '');
    },
    [scripts],
  );

  const inactiveSensors = useMemo(() => {
    const missing: string[] = [];
    if (!isProcessActive(lidar)) missing.push('LiDAR');
    if (!isProcessActive(cameraDriver)) missing.push('cámara');
    return missing;
  }, [lidar, cameraDriver]);

  const calibrationOffset = calibration?.suggestedOffsetRad ?? null;

  const applyCalibrationOffset = useCallback(() => {
    if (calibrationOffset === null) return;
    const token = `_offset_lidar_rad:=${calibrationOffset}`;
    setArgs((previous) =>
      OFFSET_REGEX.test(previous) ? previous.replace(OFFSET_REGEX, `$1${token}`) : `${previous.trim()} ${token}`.trim(),
    );
  }, [calibrationOffset]);

  const upload = useCallback(
    async (form: ScriptUploadForm): Promise<boolean> => {
      const created = await runAction('upload', async () => {
        if (!form.file) throw new Error('Adjunta un archivo .py');
        if (!form.name.trim()) throw new Error('Escribe de qué trata el script (nombre).');
        const content = await readPythonFile(form.file);
        return limoService.scripts.create({
          name: form.name.trim(),
          description: form.description.trim(),
          defaultArgs: form.defaultArgs.trim(),
          fileName: form.file.name,
          content,
        });
      });
      if (!created) return false;
      setScripts((previous) => [...previous, created].sort((a, b) => a.name.localeCompare(b.name, 'es')));
      setSelectedId(created.id);
      setArgs(created.defaultArgs);
      return true;
    },
    [runAction],
  );

  const update = useCallback(
    async (id: string, form: ScriptEditForm): Promise<boolean> => {
      const updated = await runAction(`update:${id}`, async () => {
        const content = form.file ? await readPythonFile(form.file) : undefined;
        return limoService.scripts.update(id, {
          name: form.name.trim(),
          description: form.description.trim(),
          defaultArgs: form.defaultArgs.trim(),
          ...(form.file && content !== undefined ? { fileName: form.file.name, content } : {}),
        });
      });
      if (!updated) return false;
      setScripts((previous) => previous.map((item) => (item.id === id ? updated : item)));
      if (id === selectedId) setArgs(updated.defaultArgs);
      if (codeView?.id === id) setCodeView(null);
      return true;
    },
    [runAction, selectedId, codeView?.id],
  );

  const remove = useCallback(
    async (id: string) => {
      const name = scripts.find((item) => item.id === id)?.name ?? id;
      if (!window.confirm(`¿Eliminar "${name}" de la biblioteca? (el archivo se borra de tu PC)`)) return;
      const result = await runAction(`remove:${id}`, () => limoService.scripts.remove(id));
      if (!result) return;
      setScripts((previous) => previous.filter((item) => item.id !== id));
      if (codeView?.id === id) setCodeView(null);
    },
    [runAction, scripts, codeView?.id],
  );

  const openCode = useCallback(
    async (id: string) => {
      if (codeView?.id === id) {
        setCodeView(null);
        return;
      }
      const script = await runAction(`code:${id}`, () => limoService.scripts.get(id));
      if (script) setCodeView({ id: script.id, name: script.name, content: script.content });
    },
    [runAction, codeView?.id],
  );

  const run = useCallback(async () => {
    if (!selectedId) return;
    const result = await runAction('run', () => limoService.scripts.run(selectedId, { args, showWindowOnRobot }));
    if (result) {
      setStatus(result);
      applyProcess(result.process);
    }
  }, [runAction, selectedId, args, showWindowOnRobot, applyProcess]);

  const stop = useCallback(async () => {
    const result = await runAction('stop', () => limoService.scripts.stop());
    if (result) {
      setStatus(result);
      applyProcess(result.process);
    }
  }, [runAction, applyProcess]);

  const emergencyStop = useCallback(async () => {
    const result = await runAction('emergency', () => limoService.scripts.emergencyStop());
    if (result) {
      setStatus(result);
      applyProcess(result.process);
    }
  }, [runAction, applyProcess]);

  return {
    scripts,
    selected,
    select,
    args,
    setArgs,
    showWindowOnRobot,
    setShowWindowOnRobot,
    status,
    process,
    isRunning,
    isConnected,
    roscoreActive: isProcessActive(roscore),
    inactiveSensors,
    telemetry: isRunning ? scriptTelemetry : null,
    calibrationOffset,
    applyCalibrationOffset,
    upload,
    update,
    remove,
    codeView,
    openCode,
    closeCode: () => setCodeView(null),
    run,
    stop,
    emergencyStop,
    reload,
    pending,
    error,
    clearError,
  };
};
