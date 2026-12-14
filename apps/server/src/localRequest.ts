import { isIP } from 'node:net';

/**
 * Whether a request is the server computer's own — what the local-only gates ask (the folder browser and the storage settings,
 * the AI settings, native rendering): the browser on this PC, or someone else.
 *
 * A request is local when its peer's address is loopback and no reverse proxy speaks in it. A reverse proxy on the same host is
 * another matter: every client it forwards comes from 127.0.0.1, and nginx's default configuration leaves it at that — it sets
 * Host to the upstream's own address and adds no X-Forwarded-*. To the server such a request is the local browser's, and a
 * caller from anywhere passed every local-only gate: measured through one, the server's folder listing, its AI settings, and
 * the gate of its storage settings. Nothing in the request tells the two apart, so the server has to be told.
 *
 * AIDC_TRUST_PROXY names the reverse proxies in front of the server: addresses or IPv4 ranges, comma-separated, or `loopback`
 * for whichever listens on this host. A request from one of them is not the proxy's own — its client is the last address the
 * proxy names in X-Forwarded-For (or Forwarded): the one the proxy added, after whatever the client sent (nginx's
 * $proxy_add_x_forwarded_for appends the true peer). A request the proxy names no client for is someone else's.
 */

/** What the gates need of a request. */
export type RequestLike = { ip?: string; headers?: Record<string, string | string[] | undefined> };

/** An address as IPv4 or IPv6, without a dual-stack prefix or brackets: `::ffff:127.0.0.1` and `[::1]` are 127.0.0.1 and ::1. */
export function plainAddress(address: string): string {
  const stripped = address.trim().replace(/^\[|\]$/g, '');
  return /^::ffff:/i.test(stripped) && isIP(stripped.slice(7)) === 4 ? stripped.slice(7) : stripped.toLowerCase();
}

export function isLoopbackAddress(address: string): boolean {
  const plain = plainAddress(address);
  return isIP(plain) !== 0 && (plain === '::1' || (isIP(plain) === 4 && plain.startsWith('127.')));
}

export interface ProxyTrust {
  loopback: boolean;
  addresses: Set<string>;
  /** IPv4 ranges `a.b.c.d/n`, as a base and a mask (a /0 mask is 0, and matches every address) */
  ranges: { base: number; mask: number }[];
}

const NONE: ProxyTrust = { loopback: false, addresses: new Set(), ranges: [] };
const ipv4Number = (address: string) => address.split('.').reduce((n, part) => ((n << 8) | Number(part)) >>> 0, 0);

/** AIDC_TRUST_PROXY read and checked; an invalid value is refused here, and so at the server's start. */
export function parseProxyTrust(raw: string | undefined = process.env.AIDC_TRUST_PROXY): ProxyTrust {
  const text = (raw ?? '').trim();
  if (!text) return NONE;
  const trust: ProxyTrust = { loopback: false, addresses: new Set(), ranges: [] };
  for (const part of text.split(',').map((piece) => piece.trim()).filter(Boolean)) {
    if (part.toLowerCase() === 'loopback') trust.loopback = true;
    else if (part.includes('/')) {
      const range = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(part);
      const bits = range ? Number(range[2]) : NaN;
      if (!range || isIP(range[1]) !== 4 || bits > 32) throw new Error(`AIDC_TRUST_PROXY: not an address or an IPv4 range: "${part}"`);
      trust.ranges.push({ base: ipv4Number(range[1]), mask: bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0 });
    } else if (isIP(plainAddress(part))) trust.addresses.add(plainAddress(part));
    else throw new Error(`AIDC_TRUST_PROXY: not an address or an IPv4 range: "${part}"`);
  }
  return trust;
}

export function isTrustedProxy(address: string, trust: ProxyTrust = parseProxyTrust()): boolean {
  const plain = plainAddress(address);
  if (trust.loopback && isLoopbackAddress(plain)) return true;
  if (trust.addresses.has(plain)) return true;
  return isIP(plain) === 4 && trust.ranges.some((range) => ((ipv4Number(plain) & range.mask) >>> 0) === ((range.base & range.mask) >>> 0));
}

/** The last address the proxy named — of X-Forwarded-For, else of Forwarded's `for=` — or null when it named none that is an address. */
export function namedClient(headers: RequestLike['headers']): string | null {
  const list = (value: string | string[] | undefined) => (typeof value === 'string' ? value : Array.isArray(value) ? value.join(',') : '');
  const forwardedFor = list(headers?.['x-forwarded-for']).split(',').map((piece) => piece.trim()).filter(Boolean);
  if (forwardedFor.length) {
    const named = plainAddress(forwardedFor[forwardedFor.length - 1].replace(/^"|"$/g, ''));
    return isIP(named) ? named : null;
  }
  const fors = forwardedFors(list(headers?.forwarded));
  if (!fors.length) return null;
  let last = fors[fors.length - 1].replace(/^"|"$/g, '');
  // a port: 192.0.2.1:4321, [2001:db8::1]:4321
  if (last.startsWith('[')) last = last.slice(0, last.indexOf(']') + 1);
  else if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(last)) last = last.slice(0, last.lastIndexOf(':'));
  return isIP(plainAddress(last)) ? plainAddress(last) : null;
}

/** The `for=` of every element of a Forwarded header (elements by comma, pairs by semicolon, quoted values whole), in order. */
function forwardedFors(value: string): string[] {
  const elements: string[] = [''];
  let quoted = false;
  for (const ch of value) {
    if (ch === '"') quoted = !quoted;
    if (ch === ',' && !quoted) elements.push('');
    else elements[elements.length - 1] += ch;
  }
  const fors: string[] = [];
  for (const element of elements) for (const pair of element.split(';')) {
    const match = /^\s*for\s*=\s*("[^"]*"|[^;\s]+)/i.exec(pair);
    if (match) fors.push(match[1]);
  }
  return fors;
}

/** The peer's address, plain. */
export function peerAddress(req: RequestLike): string {
  return plainAddress(String(req.ip ?? ''));
}

/** Whether the request is the server computer's own (see the top of the file). */
export function isLocalRequest(req: RequestLike): boolean {
  const peer = peerAddress(req);
  const headers = req.headers ?? {};
  if (isTrustedProxy(peer)) {
    const named = namedClient(headers);
    return named !== null && isLoopbackAddress(named);
  }
  // a direct request: local when its peer is and no proxy speaks in it
  if (headers.forwarded || headers['x-forwarded-for'] || headers['x-forwarded-host'] || headers['x-forwarded-proto']) return false;
  return isLoopbackAddress(peer);
}
