import { Button, Card } from '@/components';
import type { LogEntry } from '@/types';
import { LOG_FILTERS, useLogStream } from '../hooks/useLogStream';
import '../logs.scss';

const levelClass = (line: string): string => {
  if (/\b(ERROR|FATAL)\b|Traceback|Exception/.test(line)) return 'log-line--error';
  if (/\bWARN(ING)?\b/.test(line)) return 'log-line--warn';
  if (/OBJETIVO FIJADO|INICIADO|Start device done|started/i.test(line)) return 'log-line--ok';
  return '';
};

const LogLine = ({ entry }: { entry: LogEntry }) => (
  <div className={`log-line ${levelClass(entry.line)}`}>
    <span className="log-line__time">{new Date(entry.timestamp).toLocaleTimeString()}</span>
    <span className={`log-line__source log-line__source--${entry.source}`}>{entry.source}</span>
    <span className="log-line__text">{entry.line}</span>
  </div>
);

export const LogConsolePanel = () => {
  const { entries, filter, setFilter, search, setSearch, autoScroll, setAutoScroll, clear, containerRef } = useLogStream();

  return (
    <Card
      title="Consola en vivo"
      actions={
        <Button variant="ghost" onClick={clear}>
          Limpiar
        </Button>
      }
    >
      <div className="log-console">
        <div className="log-console__toolbar">
          <div className="log-console__filters">
            {LOG_FILTERS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => setFilter(item.value)}
                className={filter === item.value ? 'is-active' : ''}
              >
                {item.label}
              </button>
            ))}
          </div>
          <input
            className="log-console__search"
            placeholder="Filtrar texto…"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <label className="log-console__autoscroll">
            <input type="checkbox" checked={autoScroll} onChange={(event) => setAutoScroll(event.target.checked)} />
            Auto-scroll
          </label>
        </div>
        <div ref={containerRef} className="log-console__output">
          {entries.length === 0 ? (
            <p className="log-console__empty">Sin mensajes todavía.</p>
          ) : (
            entries.map((entry) => <LogLine key={entry.id} entry={entry} />)
          )}
        </div>
      </div>
    </Card>
  );
};
