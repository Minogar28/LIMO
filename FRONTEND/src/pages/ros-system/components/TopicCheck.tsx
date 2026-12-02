import { Button, StatusBadge } from '@/components';
import type { TopicsReport } from '@/types';

interface TopicCheckProps {
  report: TopicsReport | null;
  disabled: boolean;
  loading: boolean;
  onCheck: () => void;
}

/** Equivale a: rostopic list | grep -E "scan|image_raw" */
export const TopicCheck = ({ report, disabled, loading, onCheck }: TopicCheckProps) => (
  <div className="topic-check">
    <div className="topic-check__head">
      <div>
        <p className="topic-check__step">Paso 4</p>
        <p className="topic-check__title">Verificar sensores</p>
      </div>
      <Button variant="secondary" disabled={disabled} loading={loading} onClick={onCheck}>
        Revisar tópicos
      </Button>
    </div>
    {report && (
      <div className="topic-check__result">
        <StatusBadge tone={report.scanPublished ? 'ok' : 'error'} label={report.scanPublished ? '/scan publicado' : 'Falta /scan'} />
        <StatusBadge
          tone={report.imageTopics.length > 0 ? 'ok' : 'error'}
          label={report.imageTopics[0] ?? 'Sin tópico image_raw'}
        />
        <details className="topic-check__details">
          <summary>{report.topics.length} tópicos activos</summary>
          <ul>
            {report.topics.map((topic) => (
              <li key={topic}>{topic}</li>
            ))}
          </ul>
        </details>
      </div>
    )}
  </div>
);
