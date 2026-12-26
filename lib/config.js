import {mkdir, readFile, rename, rm, writeFile} from 'node:fs/promises';
import {dirname, join} from 'node:path';
import {randomUUID} from 'node:crypto';

export const EXPOSURE_MODES = ['skill-bridge', 'mcp-on-demand'];
export const DEFAULT_UNITS = ['mm', 'm'];

export const DEFAULT_SETTINGS = Object.freeze({
  exposureMode: 'skill-bridge',
  defaultUnits: 'mm',
  rootDir: '',
});

export function normalizeSettings(input = {}, fallback = DEFAULT_SETTINGS) {
  const base = {
    exposureMode: EXPOSURE_MODES.includes(fallback?.exposureMode) ? fallback.exposureMode : DEFAULT_SETTINGS.exposureMode,
    defaultUnits: DEFAULT_UNITS.includes(fallback?.defaultUnits) ? fallback.defaultUnits : DEFAULT_SETTINGS.defaultUnits,
    rootDir: typeof fallback?.rootDir === 'string' ? fallback.rootDir.trim() : '',
  };

  if (!input || typeof input !== 'object') return base;

  const exposureMode = EXPOSURE_MODES.includes(input.exposureMode) ? input.exposureMode : base.exposureMode;
  const defaultUnits = DEFAULT_UNITS.includes(input.defaultUnits) ? input.defaultUnits : base.defaultUnits;
  const rootDir = typeof input.rootDir === 'string' ? input.rootDir.trim() : base.rootDir;

  return {exposureMode, defaultUnits, rootDir};
}

export async function atomicWriteJson(filePath, value) {
  const dir = dirname(filePath);
  await mkdir(dir, {recursive: true, mode: 0o700});
  const temp = join(dir, `.${randomUUID()}.tmp`);
  try {
    await writeFile(temp, JSON.stringify(value, null, 2) + '\n', {mode: 0o600});
    await rename(temp, filePath);
  } finally {
    await rm(temp, {force: true});
  }
}

export async function readOptionalJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'));
  } catch (error) {
    if (error?.code === 'ENOENT') return undefined;
    throw error;
  }
}

export class SettingsStore {
  constructor(settingsFile, defaults = DEFAULT_SETTINGS) {
    this.file = settingsFile;
    this.defaults = normalizeSettings(defaults);
    this.current = {...this.defaults};
    this.pending = Promise.resolve();
  }

  async init() {
    const saved = await readOptionalJson(this.file);
    if (saved && typeof saved === 'object') {
      this.current = normalizeSettings(saved, this.defaults);
    } else {
      this.current = {...this.defaults};
    }
    return this.get();
  }

  get() {
    return {...this.current};
  }

  async update(patch) {
    const task = this.pending.then(async () => {
      const next = normalizeSettings(patch, this.current);
      await atomicWriteJson(this.file, {version: 1, ...next});
      this.current = next;
      return this.get();
    });
    this.pending = task.catch(() => {});
    return task;
  }
}
