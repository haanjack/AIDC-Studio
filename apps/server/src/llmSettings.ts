import { createHmac, randomBytes } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { isIP } from 'node:net';
import { dirname } from 'node:path';
import { writeFileAtomically } from './storage.ts';

export interface LlmConfig {
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}

export function normalizeBaseUrl(url: string): string | undefined {
  try {
    const parsed = new URL(url.trim());
    if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || /[?#]/.test(parsed.href)) return undefined;
    return parsed.href.replace(/\/+$/, '');
  } catch {
    return undefined;
  }
}

/**
 * The API key travels in a header and the model id in the request body: both are one line. A value with a line break, tab or
 * NUL inside cannot be sent — and the error that says so quotes the whole value, which must never be echoed to a caller. Such
 * a value (not the surrounding whitespace a secret file ends with) is not taken.
 */
export function singleLine(value: string | null | undefined): string | undefined {
  const trimmed = value?.trim();
  return trimmed && !/[\u0000-\u001F\u007F]/.test(trimmed) ? trimmed : undefined;
}

export function llmConfigFromEnv(env: NodeJS.ProcessEnv = process.env): LlmConfig {
  return {
    baseUrl: env.LLM_BASE_URL ? normalizeBaseUrl(env.LLM_BASE_URL) : undefined,
    model: singleLine(env.LLM_MODEL),
    apiKey: singleLine(env.LLM_API_KEY),
  };
}

export type Locality = 'loopback' | 'lan' | 'remote' | 'invalid';

function ipOrHost(host: string): string {
  const address = host.replace(/^\[|\]$/g, '').toLowerCase();
  const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(address);
  if (mapped) {
    const high = parseInt(mapped[1], 16);
    const low = parseInt(mapped[2], 16);
    return [high >> 8, high & 255, low >> 8, low & 255].join('.');
  }
  return address.startsWith('::ffff:') && isIP(address.slice(7)) === 4 ? address.slice(7) : address;
}

const METADATA_HOSTS = new Set(['metadata.google.internal', 'metadata.goog', 'metadata.azure.com', 'instance-data', 'metadata']);

export function isBlockedHost(host: string): boolean {
  const address = ipOrHost(host);
  if (!address || address === '0.0.0.0' || address === '::' || address === '0:0:0:0:0:0:0:0') return true;
  if (METADATA_HOSTS.has(address) || address.endsWith('.metadata.google.internal')) return true;
  const version = isIP(address);
  if (version === 4 && (address.startsWith('169.254.') || address.startsWith('0.'))) return true;
  if (version === 6 && address === 'fd00:ec2::254') return true;
  return false;
}

export function isLoopbackHost(host: string): boolean {
  const address = ipOrHost(host);
  return address === 'localhost' || address === '::1' || (isIP(address) === 4 && address.startsWith('127.'));
}

export function endpointLocality(baseUrl: string | undefined): Locality {
  if (!baseUrl) return 'invalid';
  let host: string;
  try {
    host = ipOrHost(new URL(baseUrl).hostname.replace(/\.$/, ''));
  } catch {
    return 'invalid';
  }
  if (isBlockedHost(host)) return 'invalid';
  if (isLoopbackHost(host)) return 'loopback';
  const version = isIP(host);
  if (version === 4) return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(host) ? 'lan' : 'remote';
  if (version === 6) return /^(?:f[cd][0-9a-f]{2}|fe[89ab][0-9a-f]):/.test(host) ? 'lan' : 'remote';
  return !host.includes('.') || /\.(local|lan|internal)$/.test(host) ? 'lan' : 'remote';
}

interface SettingsFile extends Omit<LlmConfig, 'apiKey'> {
  /** The URL these overrides were entered for. Older files with a URL already have this association. */
  profileBaseUrl?: string;
  apiKey?: string | null;
  updatedAt?: string;
}

function resolveSettings(file: SettingsFile, env: LlmConfig) {
  const baseUrl = file.baseUrl ?? env.baseUrl;
  const useProfile = !!baseUrl && baseUrl === (file.profileBaseUrl ?? file.baseUrl);
  const useEnv = !!baseUrl && baseUrl === env.baseUrl;
  const model = (useProfile ? file.model : undefined) ?? (useEnv ? env.model : undefined);
  // A null override explicitly clears the key for this endpoint, including a deployment default.
  const apiKey = useProfile && file.apiKey !== undefined ? file.apiKey ?? undefined : useEnv ? env.apiKey : undefined;
  return {
    cfg: { baseUrl, model, apiKey },
    source: {
      baseUrl: file.baseUrl ? 'settings' : env.baseUrl ? 'env' : 'none',
      model: useProfile && file.model ? 'settings' : model ? 'env' : 'auto',
      apiKey: useProfile && file.apiKey ? 'settings' : apiKey ? 'env' : 'none',
    },
  };
}

export function endpointError(cfg: LlmConfig, env: LlmConfig): string | undefined {
  if (!cfg.baseUrl) return undefined;
  const locality = endpointLocality(cfg.baseUrl);
  if (locality === 'invalid') return 'Endpoint address is not allowed';
  if (locality !== 'remote') return undefined;
  if (!cfg.baseUrl.startsWith('https://')) return 'External model endpoints require HTTPS';
  if (cfg.baseUrl !== env.baseUrl && process.env.LLM_ALLOW_REMOTE !== '1') {
    return 'External model endpoints are disabled. Set LLM_ALLOW_REMOTE=1 on the AIDC server to enable them.';
  }
}

export class LlmSettings {
  private readonly connectionSecret = randomBytes(32);

  constructor(readonly file: string) {}

  async read(): Promise<SettingsFile> {
    try {
      const raw = JSON.parse(await readFile(this.file, 'utf8')) as Partial<SettingsFile> | null;
      const baseUrl = typeof raw?.baseUrl === 'string' ? normalizeBaseUrl(raw.baseUrl) : undefined;
      return {
        baseUrl,
        profileBaseUrl: typeof raw?.profileBaseUrl === 'string' ? normalizeBaseUrl(raw.profileBaseUrl) : baseUrl,
        // a key or model id with a control character inside (a file written by hand or by an older version) is not used
        model: singleLine(raw?.model),
        apiKey: singleLine(raw?.apiKey) ?? (raw?.apiKey === null ? null : undefined),
        updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
      };
    } catch {
      return {};
    }
  }

  async write(file: SettingsFile): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    await writeFileAtomically(this.file, JSON.stringify({ ...file, updatedAt: new Date().toISOString() }, null, 2), 0o600);
  }

  resolve(file: SettingsFile, env: LlmConfig) {
    const { cfg, source } = resolveSettings(file, env);
    const baseUrl = cfg.baseUrl ?? null;
    const connectionId = baseUrl ? createHmac('sha256', this.connectionSecret)
      .update(JSON.stringify([baseUrl, cfg.model, cfg.apiKey])).digest('base64url') : null;
    const view = {
      baseUrl,
      host: baseUrl ? new URL(baseUrl).host : '',
      locality: endpointLocality(cfg.baseUrl),
      model: cfg.model ?? null,
      hasApiKey: !!cfg.apiKey,
      source,
      connectionId,
    };
    return { cfg, view, error: endpointError(cfg, env) };
  }

  candidate(file: SettingsFile, env: LlmConfig, input: Record<string, unknown>): SettingsFile | string {
    for (const field of ['baseUrl', 'model', 'apiKey'] as const) {
      const value = input[field];
      if (value !== undefined && value !== null && (typeof value !== 'string' || value.length > 1000)) {
        return `${field} must be a string (≤ 1000 chars) or null`;
      }
      if (field !== 'baseUrl' && typeof value === 'string' && singleLine(value) === undefined && value.trim()) {
        return `${field} must be a single line without control characters`;
      }
    }
    const urlInput = (input.baseUrl as string | null | undefined)?.trim();
    const baseUrl = input.baseUrl === undefined ? file.baseUrl : urlInput ? normalizeBaseUrl(urlInput) : undefined;
    if (urlInput && !baseUrl) return 'Enter an HTTP(S) base URL with no credentials, query, or fragment';
    const profileBaseUrl = baseUrl ?? env.baseUrl;
    const sameProfile = !!profileBaseUrl && profileBaseUrl === (file.profileBaseUrl ?? file.baseUrl);
    const model = input.model === undefined ? (sameProfile ? file.model : undefined) : (input.model as string | null)?.trim() || undefined;
    const apiKey = input.apiKey === undefined ? (sameProfile ? file.apiKey : undefined) : (input.apiKey as string | null)?.trim() || null;
    if (apiKey && !profileBaseUrl) return 'Set a model server address before entering its API key';
    return { baseUrl, profileBaseUrl, model, apiKey };
  }
}
