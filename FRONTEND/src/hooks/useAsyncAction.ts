import { useCallback, useRef, useState } from 'react';
import { ApiError } from '@/services/apiClient';

export interface AsyncActionState {
  /** Nombre de la acción en curso (permite spinners por botón). */
  pending: string | null;
  error: string | null;
  run: <T>(name: string, action: () => Promise<T>) => Promise<T | undefined>;
  clearError: () => void;
}

/** Estandariza loading + error para cualquier acción de un hook de módulo. */
export const useAsyncAction = (): AsyncActionState => {
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const inFlight = useRef(0);

  const run = useCallback(async <T,>(name: string, action: () => Promise<T>): Promise<T | undefined> => {
    inFlight.current += 1;
    setPending(name);
    setError(null);
    try {
      return await action();
    } catch (caught) {
      setError(caught instanceof ApiError || caught instanceof Error ? caught.message : 'Error desconocido');
      return undefined;
    } finally {
      inFlight.current -= 1;
      if (inFlight.current === 0) setPending(null);
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  return { pending, error, run, clearError };
};
