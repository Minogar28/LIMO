/** Envuelve un valor en comillas simples seguras para bash. */
export const shQuote = (value: string): string => `'${value.replace(/'/g, `'\\''`)}'`;

/**
 * Convierte una ruta validada (solo [~\w./-]) en una expresión bash.
 * `~/x` → "$HOME/x" (la tilde no se expande dentro de comillas).
 */
export const remotePath = (path: string): string => {
  if (path === '~') return '"$HOME"';
  if (path.startsWith('~/')) return `"$HOME/${path.slice(2)}"`;
  return `"${path}"`;
};

/** `abc` → `[a]bc`: evita que `pgrep -f` se detecte a sí mismo. */
export const bracketPattern = (value: string): string =>
  value.length === 0 ? value : `[${value.charAt(0)}]${value.slice(1)}`;

/** Elimina secuencias ANSI (colores de roslaunch) y retornos de carro. */
export const stripAnsi = (value: string): string =>
  // eslint-disable-next-line no-control-regex
  value.replace(/\u001b\[[0-9;?]*[A-Za-z]/g, '').replace(/\r/g, '');

export const basename = (path: string): string => {
  const parts = path.split('/');
  return parts[parts.length - 1] ?? path;
};
