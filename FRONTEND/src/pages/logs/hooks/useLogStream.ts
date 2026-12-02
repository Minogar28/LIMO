import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRealtime } from '@/hooks';
import type { LogEntry, LogSource } from '@/types';

export type LogFilter = LogSource | 'all';

export const LOG_FILTERS: ReadonlyArray<{ value: LogFilter; label: string }> = [
  { value: 'all', label: 'Todos' },
  { value: 'system', label: 'Panel' },
  { value: 'roscore', label: 'roscore' },
  { value: 'lidar', label: 'LiDAR' },
  { value: 'cameraDriver', label: 'Cámara' },
  { value: 'userScript', label: 'Script' },
];

export interface UseLogStream {
  entries: LogEntry[];
  filter: LogFilter;
  setFilter: (filter: LogFilter) => void;
  search: string;
  setSearch: (value: string) => void;
  autoScroll: boolean;
  setAutoScroll: (value: boolean) => void;
  clear: () => void;
  containerRef: React.RefObject<HTMLDivElement>;
}

export const useLogStream = (): UseLogStream => {
  const { logs, clearLogs } = useRealtime();
  const [filter, setFilter] = useState<LogFilter>('all');
  const [search, setSearch] = useState('');
  const [autoScroll, setAutoScroll] = useState(true);
  const containerRef = useRef<HTMLDivElement>(null);

  const entries = useMemo(() => {
    const term = search.trim().toLowerCase();
    return logs.filter(
      (entry) => (filter === 'all' || entry.source === filter) && (!term || entry.line.toLowerCase().includes(term)),
    );
  }, [logs, filter, search]);

  useEffect(() => {
    const element = containerRef.current;
    if (autoScroll && element) element.scrollTop = element.scrollHeight;
  }, [entries, autoScroll]);

  const clear = useCallback(() => clearLogs(), [clearLogs]);

  return { entries, filter, setFilter, search, setSearch, autoScroll, setAutoScroll, clear, containerRef };
};
