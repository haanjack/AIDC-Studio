// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LlmSettingsView } from '../src/app/collab.ts';
import { assistantScreenTargets, revealAssistantTarget } from '../src/app/assistantNav.ts';
import { useSettings } from '../src/app/settings.ts';
import { useApp } from '../src/store/appStore.ts';
import { askAssistant, useAssistant } from '../src/ui/AssistantDrawer.tsx';

const project = useApp.getState().project;
const local: LlmSettingsView = {
  connectionId: 'local-fixture',
  baseUrl: 'http://127.0.0.1:11434/v1',
  host: '127.0.0.1:11434',
  locality: 'loopback',
  model: 'fixture',
  hasApiKey: false,
  source: { baseUrl: 'settings', model: 'settings', apiKey: 'none' },
};
const remote: LlmSettingsView = {
  ...local,
  connectionId: 'remote-fixture',
  baseUrl: 'https://model.example/v1',
  host: 'model.example',
  locality: 'remote',
};

function captureChat() {
  const sent: {
    connectionId: string;
    projectId: string;
    includePage: boolean;
    pageContext?: string;
    history: { role: string; content: string }[];
  }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    expect(url).toBe('/api/chat');
    const body = JSON.parse(String(init.body)) as typeof sent[number];
    sent.push(body);
    const text = body.includePage ? 'This answer includes the private project scope.' : 'General reply.';
    return new Response('event: done\ndata: ' + JSON.stringify({ mode: 'live', text }) + '\n\n');
  }));
  return sent;
}

beforeEach(() => {
  useApp.setState({ project: { ...project, id: 'project-a', name: 'Private project scope' }, page: 'layout', serverOnline: true });
  const assistant = useAssistant.getState();
  assistant.selectProject('project-a');
  assistant.setConnection(local);
  assistant.setIncludePage(false);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('assistant conversation boundaries', () => {
  it('sends follow-up history within one sharing scope and clears it when sharing is revoked', async () => {
    const sent = captureChat();
    useAssistant.getState().setIncludePage(true);
    await askAssistant('What is on the screen?');
    await askAssistant('Can you elaborate?');
    expect(sent[0].pageContext).toContain('Private project scope');
    expect(sent[1].history).toContainEqual({ role: 'assistant', content: 'This answer includes the private project scope.' });
    useAssistant.getState().setIncludePage(false);
    await askAssistant('What is a CDU?');
    expect(sent[2]).toMatchObject({ includePage: false, history: [] });
    expect(sent[2]).not.toHaveProperty('pageContext');
  });

  it('clears scope and history when switching either the project or the model connection', async () => {
    const sent = captureChat();
    useAssistant.getState().setIncludePage(true);
    await askAssistant('Describe this project');
    useApp.setState({ project: { ...project, id: 'project-b', name: 'Another project' } });
    await askAssistant('What is a PDU?');
    expect(sent[1]).toMatchObject({ projectId: 'project-b', connectionId: local.connectionId, includePage: false, history: [] });
    useAssistant.getState().setIncludePage(true);
    await askAssistant('Describe the new project');
    useAssistant.getState().setConnection(remote);
    await askAssistant('What is PUE?');
    expect(sent[3]).toMatchObject({ projectId: 'project-b', connectionId: remote.connectionId, includePage: false, history: [] });
  });
});

describe('assistant screen guidance', () => {
  it('keeps only app-owned destinations and prefers precise areas to their page headings', () => {
    const targets = assistantScreenTargets([
      'help:docs', 'help:output-language', 'page:docs', 'help:unknown-area', 'analysis:__proto__',
      'analysis:power', 'page:power', 'analysis:summary', 'help:layout', 'help:layout',
    ]);
    expect(targets.map(target => target.region ?? target.page)).toEqual(['output-language', 'power-load', 'design-metrics', 'layout']);
    expect(assistantScreenTargets(['term:oversubscription', 'page:missing', 'help:__proto__'])).toEqual([]);
  });

  it('opens Project settings, focuses the language control and clears the highlight on close', async () => {
    useApp.setState({ atHome: false, projectLoading: null, assistantOpen: true });
    const field = document.createElement('label');
    const select = document.createElement('select');
    field.dataset.assistantRegion = 'output-language';
    field.append(select);
    document.body.append(field);
    vi.spyOn(field, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList);
    const scroll = vi.spyOn(field, 'scrollIntoView').mockImplementation(() => {});
    try {
      revealAssistantTarget(assistantScreenTargets(['help:output-language'])[0]);
      expect(useSettings.getState()).toMatchObject({ open: true, tab: 'project' });
      expect(useApp.getState().assistantOpen).toBe(false);
      await vi.waitFor(() => expect(field.hasAttribute('data-assistant-highlight')).toBe(true));
      expect(document.activeElement).toBe(select);
      expect(scroll).toHaveBeenCalledOnce();
      useSettings.getState().close();
      expect(field.hasAttribute('data-assistant-highlight')).toBe(false);
    } finally {
      useSettings.getState().close();
      field.remove();
    }
  });
});

describe('local design actions', () => {
  const initial = useApp.getState();
  afterEach(() => { useApp.setState(initial); });

  it('checks a spoken quantity against the current design, excluding project data and refusing stale results', async () => {
    const { createGpuExampleProject } = await import('@aidc/core');
    const p = createGpuExampleProject('mi355x-amd', 512);
    useApp.setState({ project: p, hallId: p.halls[0].id, atHome: false, uiLocale: 'ko' });
    useAssistant.getState().selectProject(p.id);
    useAssistant.getState().setIncludePage(true);
    const question = 'SU는 네 개로 가자';
    const mock = vi.fn(async (_url: string, _init: RequestInit) =>
      new Response(JSON.stringify({ matched: true, model: 'muse-glimmer' })));
    vi.stubGlobal('fetch', mock);
    await askAssistant(question);
    expect(mock.mock.calls[0][0]).toBe('/api/llm/su-intent');
    expect(JSON.parse(String(mock.mock.calls[0][1].body))).toEqual({ question, connectionId: local.connectionId });
    expect(useAssistant.getState().messages.at(-1)).toMatchObject({
      mode: 'app', model: 'muse-glimmer', proposal: { change: { field: 'count', value: 4 } },
      text: expect.stringContaining('1,024'),
    });
    expect(useApp.getState().project).toBe(p);
    mock.mockImplementationOnce(async () => {
      useApp.setState({ project: { ...p, id: 'another-project' } });
      return new Response(JSON.stringify({ matched: true, model: 'muse-glimmer' }));
    });
    await askAssistant(question);
    expect(useAssistant.getState().messages.at(-1)?.proposal).toBeUndefined();
  });

  it.each(['4 SU', 'SU를 4개를 사용하도록 설정해줘', 'Please set 4 SU at the compute'])(
    'previews %s locally, uses the UI locale and does not send either turn to the model', async question => {
      const { createGpuExampleProject } = await import('@aidc/core');
      const p = createGpuExampleProject('mi355x-amd', 512);
      useApp.setState({ project: p, page: 'layout', hallId: p.halls[0].id, atHome: false, uiLocale: 'en' });
      useAssistant.getState().selectProject(p.id);
      useAssistant.getState().setConnection(local);
      const sent = captureChat();
      await askAssistant(question);
      const result = useAssistant.getState().messages.at(-1)!;
      expect(result.mode).toBe('app');
      expect(result.text).toContain('1,024');
      expect(result.text).toContain('2 → 4');
      expect(result.text).not.toMatch(/[가-힣]|context|NVIDIA/);
      expect(result.proposal).toBeDefined();
      expect(sent).toHaveLength(0);
      await askAssistant('What is a switch?');
      expect(sent).toHaveLength(1);
      expect(sent[0].history).toEqual([]);
    });
});
