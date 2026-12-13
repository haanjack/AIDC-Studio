import { existsSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SERVER_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(SERVER_DIR, '../..');

const defaultDataBase = process.env.AIDC_DEFAULT_DATA_DIR && isAbsolute(process.env.AIDC_DEFAULT_DATA_DIR)
  ? process.env.AIDC_DEFAULT_DATA_DIR
  : undefined;

/** Server-wide settings live beside the DEFAULT data root (data/settings) — a fixed location, so the
 *  data-dir override itself cannot move the file that stores it (contrast llm.json, which travels with the data). */
export const SETTINGS_DIR = defaultDataBase ? resolve(defaultDataBase, '..', 'settings') : resolve(REPO_ROOT, 'data', 'settings');
export const DATA_DIR_OVERRIDE_FILE = join(SETTINGS_DIR, 'data-dir.json');

/** Read the persisted data-dir override ({ dataDir: "/abs/path" }); invalid or absent files are ignored. */
export function readDataDirOverride(file: string = DATA_DIR_OVERRIDE_FILE): string | undefined {
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8')) as { dataDir?: unknown };
    if (typeof raw?.dataDir === 'string' && isAbsolute(raw.dataDir) && !/^(\\\\|\/\/)/.test(raw.dataDir) && !raw.dataDir.includes('\0') && raw.dataDir.length <= 4096) return raw.dataDir;
  } catch { /* absent or invalid — fall through to the default */ }
  return undefined;
}

/** Where the effective data dir came from: explicit env beats the stored setting beats the default. */
export const DATA_DIR_SOURCE: 'env' | 'file' | 'default' = process.env.AIDC_DATA_DIR
  ? 'env'
  : readDataDirOverride() !== undefined
    ? 'file'
    : 'default';

/** The deployment default, independent of env/override (shown by the settings UI as the reset target). */
export const DEFAULT_DATA_DIR = defaultDataBase ?? resolve(REPO_ROOT, 'data/projects');

/** Release packages ship apps/web/dist only (no public/): fall back to the dist assets in that layout. */
function defaultPublicAssets(): string {
  const dev = resolve(REPO_ROOT, 'apps/web/public/assets');
  return existsSync(dev) ? dev : resolve(REPO_ROOT, 'apps/web/dist/assets');
}

export const DEFAULTS = {
  // precedence: explicit env (docker / installers pin the folder on purpose) → stored setting → deployment default
  dataDir: process.env.AIDC_DATA_DIR ?? readDataDirOverride() ?? DEFAULT_DATA_DIR,
  webDist: process.env.AIDC_WEB_DIST ?? resolve(REPO_ROOT, 'apps/web/dist'),
  publicAssets: process.env.AIDC_PUBLIC_ASSETS ?? defaultPublicAssets(),
  templatesRoot: resolve(REPO_ROOT, 'engines'),
  thermalModule: resolve(REPO_ROOT, 'packages/thermal/src/index.ts'),
};
