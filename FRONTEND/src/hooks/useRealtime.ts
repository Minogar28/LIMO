import { useContext } from 'react';
import { RealtimeContext, type RealtimeContextValue } from '@/context/realtimeContext';
import type { ProcessName, ProcessStatus } from '@/types';

export const useRealtime = (): RealtimeContextValue => {
  const context = useContext(RealtimeContext);
  if (!context) throw new Error('useRealtime debe usarse dentro de <RealtimeProvider>.');
  return context;
};

export const useProcess = (name: ProcessName): ProcessStatus | undefined => {
  const { processes } = useRealtime();
  return processes.find((item) => item.name === name);
};
