import type { FormEvent } from 'react';
import { Button, Field } from '@/components';
import type { ConnectionForm as ConnectionFormValues } from '../hooks/useLimoConnection';

interface ConnectionFormProps {
  form: ConnectionFormValues;
  hasStoredPassword: boolean;
  hasPrivateKey: boolean;
  disabled: boolean;
  loading: boolean;
  onChange: (field: keyof ConnectionFormValues, value: string) => void;
  onSubmit: () => void;
}

export const ConnectionForm = ({
  form,
  hasStoredPassword,
  hasPrivateKey,
  disabled,
  loading,
  onChange,
  onSubmit,
}: ConnectionFormProps) => {
  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  const passwordHint = hasPrivateKey
    ? 'Se usará la llave privada configurada en el .env'
    : hasStoredPassword
      ? 'Vacío = usar la contraseña del .env'
      : undefined;

  return (
    <form onSubmit={handleSubmit} className="connection-form">
      <Field
        label="IP del LIMO"
        placeholder="192.168.1.100"
        value={form.host}
        disabled={disabled}
        onChange={(event) => onChange('host', event.target.value)}
        required
      />
      <Field
        label="Puerto"
        type="number"
        min={1}
        max={65535}
        value={form.port}
        disabled={disabled}
        hint={form.port === '4000' ? '⚠ 4000 es NoMachine, no SSH. Usa 22.' : 'SSH usa el 22'}
        onChange={(event) => onChange('port', event.target.value)}
      />
      <Field
        label="Usuario"
        value={form.username}
        disabled={disabled}
        autoComplete="username"
        onChange={(event) => onChange('username', event.target.value)}
      />
      <Field
        label="Contraseña"
        type="password"
        value={form.password}
        disabled={disabled}
        autoComplete="current-password"
        hint={passwordHint}
        onChange={(event) => onChange('password', event.target.value)}
      />
      <div className="connection-form__submit">
        <Button type="submit" loading={loading} disabled={disabled} className="w-full">
          Conectar por SSH
        </Button>
      </div>
    </form>
  );
};
