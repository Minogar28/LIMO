import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AppError } from '../models/AppError';
import type { ScriptCreateDto, ScriptInfo, ScriptUpdateDto } from '../models/script.types';

/** Tamaño máximo de un script subido (texto plano). */
export const MAX_SCRIPT_BYTES = 1024 * 1024;

/** Argumentos ROS permitidos: `_param:=valor`, rutas, números, comas. Se citan uno por uno al ejecutar. */
export const SCRIPT_ARGS_REGEX = /^[\w:=.,/~+ -]*$/;

const ID_REGEX = /^[a-z0-9][a-z0-9-]{0,48}$/;
const INDEX_FILE = 'scripts.json';

export interface SeedScript {
  localPath: string;
  name: string;
  description: string;
  defaultArgs: string;
}

/**
 * Biblioteca de scripts Python guardada en la PC (no en el robot):
 *   <dir>/scripts.json  → metadatos (nombre, descripción, argumentos por defecto)
 *   <dir>/<id>.py       → código
 * Al ejecutar, ScriptRunnerService sube el .py al robot por SFTP.
 */
export class ScriptLibraryService {
  private scripts: ScriptInfo[] = [];
  private ready: Promise<void> | null = null;
  /** Serializa escrituras para no corromper scripts.json con peticiones simultáneas. */
  private writeChain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly dir: string,
    private readonly seeds: readonly SeedScript[] = [],
  ) {}

  async list(): Promise<ScriptInfo[]> {
    await this.init();
    return [...this.scripts].sort((a, b) => a.name.localeCompare(b.name, 'es'));
  }

  async get(id: string): Promise<ScriptInfo> {
    await this.init();
    const found = this.scripts.find((item) => item.id === id);
    if (!found) throw AppError.notFound(`No existe el script "${id}".`);
    return found;
  }

  async getContent(id: string): Promise<string> {
    await this.get(id);
    return readFile(this.localPath(id), 'utf8');
  }

  /** Ruta local (PC) del .py; la usa el runner para subirlo al robot. */
  localPath(id: string): string {
    if (!ID_REGEX.test(id)) throw AppError.badRequest('Identificador de script inválido.');
    return path.join(this.dir, `${id}.py`);
  }

  async create(dto: ScriptCreateDto): Promise<ScriptInfo> {
    await this.init();
    validateContent(dto.content);
    validateArgs(dto.defaultArgs);
    return this.serialize(async () => {
      const now = new Date().toISOString();
      const id = this.uniqueId(dto.name);
      await writeFile(this.localPath(id), normalizeNewlines(dto.content), 'utf8');
      const info: ScriptInfo = {
        id,
        name: dto.name.trim(),
        description: dto.description.trim(),
        fileName: dto.fileName.trim(),
        defaultArgs: dto.defaultArgs.trim(),
        sizeBytes: Buffer.byteLength(normalizeNewlines(dto.content), 'utf8'),
        createdAt: now,
        updatedAt: now,
      };
      this.scripts.push(info);
      await this.persist();
      return info;
    });
  }

  async update(id: string, dto: ScriptUpdateDto): Promise<ScriptInfo> {
    const current = await this.get(id);
    if (dto.content !== undefined) validateContent(dto.content);
    if (dto.defaultArgs !== undefined) validateArgs(dto.defaultArgs);
    return this.serialize(async () => {
      if (dto.content !== undefined) {
        await writeFile(this.localPath(id), normalizeNewlines(dto.content), 'utf8');
      }
      const next: ScriptInfo = {
        ...current,
        name: dto.name?.trim() ?? current.name,
        description: dto.description?.trim() ?? current.description,
        defaultArgs: dto.defaultArgs?.trim() ?? current.defaultArgs,
        fileName: dto.fileName?.trim() ?? current.fileName,
        sizeBytes: dto.content !== undefined ? Buffer.byteLength(normalizeNewlines(dto.content), 'utf8') : current.sizeBytes,
        updatedAt: new Date().toISOString(),
      };
      this.scripts = this.scripts.map((item) => (item.id === id ? next : item));
      await this.persist();
      return next;
    });
  }

  async remove(id: string): Promise<void> {
    await this.get(id);
    await this.serialize(async () => {
      this.scripts = this.scripts.filter((item) => item.id !== id);
      await rm(this.localPath(id), { force: true });
      await this.persist();
    });
  }

  private init(): Promise<void> {
    if (!this.ready) {
      this.ready = this.load().catch((error: unknown) => {
        this.ready = null;
        throw error;
      });
    }
    return this.ready;
  }

  private async load(): Promise<void> {
    await mkdir(this.dir, { recursive: true });
    const indexPath = path.join(this.dir, INDEX_FILE);
    if (existsSync(indexPath)) {
      const parsed: unknown = JSON.parse(await readFile(indexPath, 'utf8'));
      const list = Array.isArray(parsed) ? (parsed as ScriptInfo[]) : [];
      // Descarta entradas cuyo .py se borró a mano.
      this.scripts = list.filter((item) => ID_REGEX.test(item.id) && existsSync(this.localPath(item.id)));
      return;
    }
    // Primera ejecución: precarga los scripts de ejemplo de BACKEND/assets.
    for (const seed of this.seeds) {
      if (!existsSync(seed.localPath)) continue;
      const content = await readFile(seed.localPath, 'utf8');
      const now = new Date().toISOString();
      const id = this.uniqueId(seed.name);
      await writeFile(this.localPath(id), normalizeNewlines(content), 'utf8');
      const { size } = await stat(this.localPath(id));
      this.scripts.push({
        id,
        name: seed.name,
        description: seed.description,
        fileName: path.basename(seed.localPath),
        defaultArgs: seed.defaultArgs,
        sizeBytes: size,
        createdAt: now,
        updatedAt: now,
      });
    }
    await this.persist();
  }

  private async persist(): Promise<void> {
    await writeFile(path.join(this.dir, INDEX_FILE), `${JSON.stringify(this.scripts, null, 2)}\n`, 'utf8');
  }

  private serialize<T>(task: () => Promise<T>): Promise<T> {
    const run = this.writeChain.then(task, task);
    this.writeChain = run.catch(() => undefined);
    return run;
  }

  private uniqueId(name: string): string {
    const slug =
      name
        .normalize('NFD')
        .replace(/[̀-ͯ]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36) || 'script';
    let id = `${slug}-${randomBytes(3).toString('hex')}`;
    while (this.scripts.some((item) => item.id === id)) {
      id = `${slug}-${randomBytes(3).toString('hex')}`;
    }
    return id;
  }
}

const validateContent = (content: string): void => {
  if (content.trim().length === 0) throw AppError.badRequest('El archivo está vacío.');
  if (Buffer.byteLength(content, 'utf8') > MAX_SCRIPT_BYTES) {
    throw AppError.payloadTooLarge(`El script supera ${MAX_SCRIPT_BYTES / 1024} KB.`);
  }
  if (content.includes('\u0000')) throw AppError.badRequest('El archivo no parece texto (contiene bytes nulos).');
};

const validateArgs = (args: string): void => {
  if (!SCRIPT_ARGS_REGEX.test(args)) {
    throw AppError.badRequest('Argumentos inválidos. Usa el formato _param:=valor separado por espacios.');
  }
};

/** Archivos editados en Windows (CRLF) rompen el shebang en Linux. */
const normalizeNewlines = (content: string): string => content.replace(/\r\n?/g, '\n');
