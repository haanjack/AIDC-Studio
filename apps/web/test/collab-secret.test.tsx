// @vitest-environment happy-dom
// The shared-secret handshake of the collaboration API. On a server protected by a shared secret every call gets a 401 until
// the secret is sent. Start-up fires several calls at once and all of them get that 401: the user is asked for the secret once,
// the first answer is stored, and the other calls retry with it without asking again.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { collabApi } from '../src/app/collab.ts';
import { session, setSharedSecret } from '../src/app/session.ts';

const calls: { url: string; secret?: string }[] = [];
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
/** what the user answers when asked for the secret */
let answer: string | null = 'shared-secret';

beforeEach(() => {
  calls.length = 0;
  answer = 'shared-secret';
  setSharedSecret(null);
  session.requestSecret = vi.fn(() => answer);
  vi.stubGlobal('fetch', vi.fn(async (url: string | URL, init: RequestInit) => {
    const secret = (init.headers as Record<string, string | undefined>)['x-aidc-secret'];
    calls.push({ url: String(url), secret });
    return secret === 'shared-secret' ? reply(200, { lock: null, ttlSec: 1, heartbeatSec: 1 }) : reply(401, { error: 'shared secret required' });
  }));
});
afterEach(() => { session.requestSecret = null; setSharedSecret(null); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

it('two calls that both get a 401 ask for the secret once, and both retry with it', async () => {
  const [lock, versions] = await Promise.all([collabApi.getLock('p'), collabApi.listVersions('p')]);
  expect(session.requestSecret).toHaveBeenCalledTimes(1);
  expect(lock.status).toBe(200);
  expect(versions.status).toBe(200);
  // one attempt without the secret each, one retry each — with it
  expect(calls).toHaveLength(4);
  expect(calls.slice(0, 2).every((c) => c.secret === undefined)).toBe(true);
  expect(calls.slice(2).map((c) => c.url).sort()).toEqual(['/api/projects/p/lock', '/api/projects/p/versions']);
  expect(calls.slice(2).every((c) => c.secret === 'shared-secret')).toBe(true);
});

it('nothing is asked when the secret is already known', async () => {
  setSharedSecret('shared-secret');
  expect((await collabApi.getLock('p')).status).toBe(200);
  expect(session.requestSecret).not.toHaveBeenCalled();
  expect(calls).toHaveLength(1);
});

it('a declined prompt hands the 401 to the caller without retrying', async () => {
  answer = null;
  expect((await collabApi.getLock('p')).status).toBe(401);
  expect(calls).toHaveLength(1);
  expect(session.secret).toBeNull();
});

it('a secret the server refuses again is asked for once per call, not retried in a loop', async () => {
  answer = 'wrong';
  expect((await collabApi.getLock('p')).status).toBe(401);
  expect(session.requestSecret).toHaveBeenCalledTimes(1);
  // asked, sent, refused: that is one retry
  expect(calls).toHaveLength(2);
  expect(calls[1].secret).toBe('wrong');
  // the next call does not repeat the refused answer on its own
  expect((await collabApi.getLock('p')).status).toBe(401);
  expect(session.requestSecret).toHaveBeenCalledTimes(2);
  // it was sent once more, the answer was not retried a second time
  expect(calls).toHaveLength(3);
});

it('a declined prompt with a stored (refused) secret keeps that secret and does not retry', async () => {
  setSharedSecret('wrong');
  answer = null;
  expect((await collabApi.getLock('p')).status).toBe(401);
  expect(calls).toHaveLength(1);
  expect(calls[0].secret).toBe('wrong');
  expect(session.secret).toBe('wrong');
});
