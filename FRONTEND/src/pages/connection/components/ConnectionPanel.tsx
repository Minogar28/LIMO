import { Alert, Button, Card, StatusBadge, type StatusTone } from '@/components';
import type { ConnectionState } from '@/types';
import { useLimoConnection } from '../hooks/useLimoConnection';
import { ConnectionForm } from './ConnectionForm';
import '../connection.scss';

const STATE_MAP: Record<ConnectionState, { tone: StatusTone; label: string }> = {
  connected: { tone: 'ok', label: 'Conectado' },
  connecting: { tone: 'warn', label: 'Conectando…' },
  disconnected: { tone: 'idle', label: 'Desconectado' },
  error: { tone: 'error', label: 'Error' },
};

export const ConnectionPanel = () => {
  const { status, defaults, form, setField, connect, disconnect, isConnected, isBusy, pending, error, clearError } =
    useLimoConnection();
  const badge = STATE_MAP[status.state];

  return (
    <Card
      title="Conexión SSH"
      step="Paso 0"
      actions={<StatusBadge tone={badge.tone} label={badge.label} pulse={status.state === 'connecting'} />}
    >
      {isConnected ? (
        <div className="connection-panel__info">
          <dl>
            <dt>Host</dt>
            <dd>
              {status.username}@{status.host}:{status.port}
            </dd>
            {status.robot && (
              <>
                <dt>Robot</dt>
                <dd>{status.robot.hostname}</dd>
                <dt>Sistema</dt>
                <dd>{status.robot.os}</dd>
                <dt>Kernel</dt>
                <dd>{status.robot.kernel}</dd>
              </>
            )}
            {status.connectedAt && (
              <>
                <dt>Desde</dt>
                <dd>{new Date(status.connectedAt).toLocaleTimeString()}</dd>
              </>
            )}
          </dl>
          <Button variant="ghost" loading={pending === 'disconnect'} onClick={() => void disconnect()}>
            Desconectar
          </Button>
          <p className="connection-panel__note">
            Al desconectar, los nodos ROS lanzados siguen corriendo en el robot.
          </p>
        </div>
      ) : (
        <ConnectionForm
          form={form}
          hasStoredPassword={defaults?.hasPassword ?? false}
          hasPrivateKey={defaults?.hasPrivateKey ?? false}
          disabled={isBusy}
          loading={pending === 'connect' || status.state === 'connecting'}
          onChange={setField}
          onSubmit={() => void connect()}
        />
      )}

      {status.state === 'error' && status.lastError && !error && <Alert tone="warn">{status.lastError}</Alert>}
      {error && <Alert onClose={clearError}>{error}</Alert>}
    </Card>
  );
};
