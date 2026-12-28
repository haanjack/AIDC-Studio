// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { analyzeEnergy, analyzeProject, scalableUnitDraft, type Project } from '@aidc/core';
import fixture from '../../../examples/architecture/rail-tp8-ep8.aidc.json';
import { snapshotSchema, type McpSettingsView } from '../../server/src/mcpSnapshot.ts';
import { useApp } from '../src/store/appStore.ts';
import { collabApi } from '../src/app/collab.ts';
import { useEnergy } from '../src/app/energy.ts';
import { projectSnapshot, shareSnapshot, useMcp } from '../src/app/mcp.ts';
import { McpSettings } from '../src/ui/McpSettings.tsx';

const project = fixture as unknown as Project;
const analysis = analyzeProject(project);
const initial = useApp.getState();
const enabled: McpSettingsView = {
  chatgpt: '[mcp_servers.aidc_studio]', claude: '{"mcpServers":{}}', restoreFailed: false,
  share: { id: 'one', project: project.name, hall: project.halls[0].name, expiresAt: null, publishedAt: Date.now(), studies: [] },
};
const off = { ...enabled, share: null };

beforeEach(() => {
  useApp.setState({ project, hallId: project.halls[0].id, analysis, analysisError: null, analysisPending: false,
    atHome: false, projectLoading: false, serverOnline: true, dirty: true, uiLocale: 'ko' });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useMcp.setState({ config: null, unavailable: false });
  useEnergy.getState().cancel();
  useApp.setState(initial);
});

it('shares derived or defined SU quantities separately from the installed inventory', () => {
  const app = useApp.getState();
  const s = scalableUnitDraft(app.project, app.hallId);
  expect(projectSnapshot(app).hall.scalableUnits).toMatchObject([{
    source: 'derived', plannedGpus: 512, rules: { baseRacks: expect.any(Number), rowsPerPod: expect.any(Number) },
  }]);
  s.count = 4;
  s.services.storage.perUnit = 1;
  const published = projectSnapshot({...app, project: {...app.project, scalableUnits: [s]}});
  expect(snapshotSchema.parse(published).hall).toMatchObject({gpuCount:512, scalableUnits:[{
    source: 'definition', count: 4, racksPerUnit: 8, plannedGpus: 2048,
    rules: { baseRacks: expect.any(Number), splitAisles: false },
    storage: { perUnit: 1, shared: 1, total: 5 },
  }]});
});

it('matches the MI355X panels and excludes unrelated data, stale studies and pending calculations', () => {
  const app = useApp.getState();
  const state = projectSnapshot(app);
  expect(snapshotSchema.parse(JSON.parse(JSON.stringify(state)))).toMatchObject({
    project: { gpus: 512, unsaved: true }, hall: { gpuCount: 512 }, energy: null, hydraulics: null, thermal: null,
    workloads: [{ name: 'DeepSeek-R1', gpus: 96, outputTokensPerSec: analysis.workloads[0].outputTokensPerSec }],
  });
  expect(state.project).not.toHaveProperty('client');
  expect(state.project).not.toHaveProperty('description');
  expect(state.equipment).toHaveLength(23);
  expect(state.links).toHaveLength(60);
  const energy = analyzeEnergy(project);
  useEnergy.setState({ status: 'done', result: energy, source: project, sourceLibrary: app.libraryVersion,
    sourceBenchmark: app.benchmarkBaseline });
  const copy = snapshotSchema.parse(JSON.parse(JSON.stringify(projectSnapshot(app))));
  expect(copy.energy?.facilityKWh).toBe(energy.summary.facilityKWh);
  expect(projectSnapshot({ ...app, libraryVersion: app.libraryVersion + 1 }).energy).toBeNull();
  expect(projectSnapshot({ ...app, project: { ...project } }).energy).toBeNull();
  expect(() => projectSnapshot({ ...app, analysisPending: true })).toThrow();
});

it('copies each non-editable configuration and keeps an explicit permanent share pinned until stopped', async () => {
  let view: McpSettingsView = off;
  vi.spyOn(collabApi, 'mcpStatus').mockImplementation(async () => ({ status: 200, body: view }));
  const share = vi.spyOn(collabApi, 'shareMcp').mockImplementation(async () => ({ status: 200, body: view = enabled }));
  const stop = vi.spyOn(collabApi, 'stopMcp').mockImplementation(async () => ({ status: 200, body: view = off }));
  const clip = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
  const requests = vi.fn();
  vi.stubGlobal('fetch', requests);
  const { container } = render(<McpSettings />);
  const find = (name: string) => container.querySelector<HTMLElement>('[data-mcp-' + name + ']')!;
  await waitFor(() => expect(find('config')).toBeTruthy());
  expect(find('config').tagName).toBe('PRE');
  expect(find('config').isContentEditable).toBeFalsy();
  for (const client of ['chatgpt', 'claude'] as const) {
    fireEvent.click(find('client=' + client));
    expect(find('config').textContent).toBe(enabled[client]);
    await act(async () => { fireEvent.click(find('copy')); });
    expect(clip).toHaveBeenLastCalledWith(enabled[client]);
  }
  expect((find('duration') as HTMLSelectElement).value).toBe('temporary');
  fireEvent.change(find('duration'), { target: { value: 'persistent' } });
  expect(share).not.toHaveBeenCalled();
  await act(async () => { fireEvent.click(find('publish')); });
  expect(share).toHaveBeenCalledWith(expect.objectContaining({ hall: expect.objectContaining({ gpuCount: 512 }) }), true);
  act(() => useApp.setState({ atHome: true }));
  window.dispatchEvent(new Event('pagehide'));
  expect(requests).not.toHaveBeenCalled();
  expect(find('status').textContent).toContain('영구');
  await act(async () => { fireEvent.click(find('stop')); });
  expect(stop).toHaveBeenCalledWith('one');
  expect(find('stop')).toBeNull();
});

it('revokes only the temporary share when leaving the hall', async () => {
  const share = { ...enabled.share!, expiresAt: Date.now() + 30 * 60_000 };
  vi.spyOn(collabApi, 'shareMcp').mockResolvedValue({ status: 200, body: { ...enabled, share } });
  vi.spyOn(collabApi, 'mcpStatus').mockResolvedValue({ status: 200, body: off });
  const requests = vi.fn().mockResolvedValue(new Response('{}'));
  vi.stubGlobal('fetch', requests);
  await shareSnapshot(false);
  useApp.setState({ hallId: 'next' });
  window.dispatchEvent(new Event('pagehide'));
  expect(requests).toHaveBeenCalledTimes(1);
  expect(requests).toHaveBeenCalledWith('/api/mcp/one', expect.objectContaining({ method: 'DELETE', keepalive: true }));
});
