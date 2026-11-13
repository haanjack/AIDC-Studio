import { afterEach, expect, it, vi } from 'vitest';
import { createReferenceProject } from '../../../packages/core/src/index.ts';
import { api } from '../../web/src/app/api.ts';
import { recordRev, session, setLockToken } from '../../web/src/app/session.ts';

afterEach(() => { vi.unstubAllGlobals(); session.lockAcquisitions = {}; session.lockTokens = {}; session.baseRev = {}; });

it('waits for first-edit acquisition before capturing the save token and base revision', async () => {
  const project = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false }).project;
  recordRev(project);
  let finish!: (ok: boolean) => void;
  session.lockAcquisitions[project.id] = new Promise(resolve => { finish = resolve; });
  const fetch = vi.fn(async () => new Response(JSON.stringify(project), { status: 200, headers: { 'content-type': 'application/json' } }));
  vi.stubGlobal('fetch', fetch);
  const saved = api.saveProject(project);
  await Promise.resolve(); expect(fetch).not.toHaveBeenCalled();
  setLockToken(project.id, 'owned-token'); finish(true);
  await saved;
  const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  expect(init.headers).toMatchObject({ 'x-aidc-lock': 'owned-token', 'if-match': `"${project.updatedAt}"` });
  expect(fetch).toHaveBeenCalledTimes(1);
});
