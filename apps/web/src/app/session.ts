// Per-browser collaboration session (stream T8, r2-platform.md §4): display name, clientId, optional LAN shared secret,
// and lock tokens. No imports — api.ts depends on this module (no import cycle).

const NAME_KEY = 'aidc:displayName';
const CLIENT_KEY = 'aidc:clientId';
const SECRET_KEY = 'aidc:sharedSecret';
const TOKENS_KEY = 'aidc:lockTokens'; // sessionStorage (per tab)

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

/** Safe UUID generator that works in non-secure HTTP LAN origins where `crypto.randomUUID` is absent. */
export function randomUuid(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (typeof c?.randomUUID === 'function') return c.randomUUID();
  if (typeof c?.getRandomValues === 'function') {
    const b = new Uint8Array(16);
    c.getRandomValues(b);
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const hex = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random().toString(36).slice(2, 10)}`;
}

function randomId(): string {
  return randomUuid().replace(/-/g, '');
}

function loadClientId(): string {
  const existing = safe(() => localStorage.getItem(CLIENT_KEY), null);
  if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) return existing;
  const id = randomId();
  safe(() => localStorage.setItem(CLIENT_KEY, id), undefined);
  return id;
}

export const session = {
  clientId: loadClientId(),
  displayName: safe(() => localStorage.getItem(NAME_KEY), null) as string | null,
  secret: safe(() => localStorage.getItem(SECRET_KEY), null) as string | null,
  lockTokens: safe(() => JSON.parse(sessionStorage.getItem(TOKENS_KEY) ?? '{}') as Record<string, string>, {}),
  /** First-edit acquisition must finish before an autosave takes its token snapshot. */
  lockAcquisitions: {} as Record<string, Promise<boolean>>,
  /** set by the collab module: asks the user for the shared secret (returns null when cancelled) */
  requestSecret: null as null | (() => string | null),
};

export function setDisplayName(name: string | null): void {
  const clean = name?.trim().slice(0, 60) || null;
  session.displayName = clean;
  safe(() => (clean ? localStorage.setItem(NAME_KEY, clean) : localStorage.removeItem(NAME_KEY)), undefined);
}

export function setSharedSecret(secret: string | null): void {
  session.secret = secret || null;
  safe(() => (secret ? localStorage.setItem(SECRET_KEY, secret) : localStorage.removeItem(SECRET_KEY)), undefined);
}

export function setLockToken(projectId: string, token: string | null): void {
  if (token) session.lockTokens[projectId] = token;
  else delete session.lockTokens[projectId];
  safe(() => sessionStorage.setItem(TOKENS_KEY, JSON.stringify(session.lockTokens)), undefined);
}

/** Headers for every API call: shared secret + display name. */
export function commonHeaders(): Record<string, string> {
  return {
    ...(session.secret ? { 'x-aidc-secret': session.secret } : {}),
    ...(session.displayName ? { 'x-aidc-user': encodeURIComponent(session.displayName) } : {}),
  };
}

/** Headers for a project save: base revision (If-Match) + lock token. */
export function saveHeaders(projectId: string, rev: string | null): Record<string, string> {
  const token = session.lockTokens[projectId];
  return { ...(rev ? { 'if-match': `"${rev}"` } : {}), ...(token ? { 'x-aidc-lock': token } : {}) };
}
