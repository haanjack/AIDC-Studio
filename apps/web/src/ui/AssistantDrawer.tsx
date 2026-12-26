// LLM Q&A assistant (stream T8, DECISIONS-v2-2 §B/§C, r2-platform.md §3.4): grounded on the glossary, page help, the
// current screen and a compact analysis summary; streamed from the server proxy (POST /api/chat → OpenAI-compatible
// endpoint, e.g. vLLM). The browser never calls the model. Offline (no server / no LLM) → deterministic glossary answer.
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { analysisContextBlocks, findCatalogItem, offlineAnswer, type Locale } from '@aidc/core';
import { useApp } from '../store/appStore.ts';
import { t as tNow, useI18n } from '../i18n/index.ts';
import { collabApi, type LlmSettingsPatch, type LlmSettingsView, type LlmStatus } from '../app/collab.ts';
import { assistantScreenTargets, citationPage, revealAssistantTarget } from '../app/assistantNav.ts';
import { designAnswer, draftIntent, applyProposal, type Proposal } from '../app/designAssistant.ts';
import { currentSuPlan } from '../app/suDraft.ts';
import { suSummary } from '../app/suSummary.ts';
import { commonHeaders } from '../app/session.ts';
import { Markdown } from './markdown.tsx';
import { openHelpTerm, useHelp } from './HelpDrawer.tsx';
import { useSettings } from '../app/settings.ts';
import { Icon } from './icons.tsx';

interface Msg {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  mode?: 'live' | 'offline' | 'app';
  proposal?: Proposal;
  model?: string;
  streaming?: boolean;
  citations?: string[];
  invalid?: string[];
  labels?: Record<string, string>;
  error?: string;
}

interface AssistantState {
  messages: Msg[];
  projectId: string | null;
  contextConsent: { projectId: string; connectionId: string } | null;
  connection: LlmSettingsView | null;
  status: LlmStatus | null;
  statusLoading: boolean;
  push(m: Msg): void;
  patch(id: number, p: Partial<Msg> | ((m: Msg) => Partial<Msg>)): void;
  clear(): void;
  setIncludePage(v: boolean): void;
  selectProject(projectId: string): void;
  setConnection(connection: LlmSettingsView | null): void;
  refreshStatus(): Promise<void>;
}

let nextId = 1;
let controller: AbortController | null = null;
let statusRequest = 0;

export const useAssistant = create<AssistantState>((set, get) => ({
  messages: [],
  projectId: null,
  contextConsent: null,
  connection: null,
  status: null,
  statusLoading: false,
  push: (m) => set({ messages: [...get().messages, m] }),
  patch(id, update) {
    const messages = get().messages.map((message) => message.id === id
      ? { ...message, ...(typeof update === 'function' ? update(message) : update) }
      : message);
    set({ messages });
  },
  clear() {
    controller?.abort();
    set({ messages: [] });
  },
  setIncludePage(v) {
    const { connection, projectId } = get();
    const connectionId = connection?.connectionId;
    get().clear();
    set({ contextConsent: v && projectId && connectionId ? { projectId, connectionId } : null });
  },
  selectProject(projectId) {
    if (projectId === get().projectId) return;
    get().clear();
    set({ projectId, contextConsent: null });
  },
  setConnection(connection) {
    if ((connection?.connectionId ?? null) === (get().connection?.connectionId ?? null)) {
      set({ connection });
      return;
    }
    get().clear();
    set({ connection, contextConsent: null, status: null });
  },
  async refreshStatus() {
    const request = ++statusRequest;
    if (!useApp.getState().serverOnline) {
      get().setConnection(null);
      set({ status: null, statusLoading: false });
      return;
    }
    set({ statusLoading: true });
    let status: LlmStatus | null = null;
    try {
      const r = await collabApi.llmStatus();
      if (r.status === 200) status = r.body;
    } catch {
      // The local glossary remains available when the app server cannot be reached.
    }
    if (request !== statusRequest) return;
    get().setConnection(status);
    set({ status, statusLoading: false });
  },
}));

/** Text description of the active screen (sent only with "include current screen"). */
function pageContextText(locale: Locale): string {
  const s = useApp.getState();
  const hall = s.project.halls.find((h) => h.id === s.hallId);
  const lines = [
    `page: ${s.page} — ${tNow(`shell.page.${s.page}.title`)}`,
    `project: ${s.project.name}`,
    hall ? `hall: ${hall.name} (${hall.width.toFixed(1)} × ${hall.depth.toFixed(1)} m, IT budget ${Math.round(hall.itPowerBudgetKW)} kW)` : '',
    `equipment in hall: ${s.project.equipment.filter((e) => e.hallId === s.hallId).length}`,
  ];
  if (s.selection.length) {
    const sel = s.selection.slice(0, 10).map((id) => {
      const e = s.project.equipment.find((x) => x.id === id);
      const item = e ? findCatalogItem(e.catalogId) : undefined;
      return e ? `${e.tag} = ${item?.name ?? e.catalogId} (${item?.category ?? '?'}) at (${e.position.x.toFixed(1)}, ${e.position.y.toFixed(1)}) m` : id;
    });
    lines.push(`selected: ${sel.join('; ')}${s.selection.length > 10 ? ` … +${s.selection.length - 10}` : ''}`);
  }
  if (s.thermal.metrics) lines.push(`thermal run: status ${s.thermal.status}, max rack inlet ${s.thermal.metrics.maxInletC.toFixed(1)} °C`);
  if (s.page === 'architecture' && hall) {
    lines.push('SU editor (planned quantities, distinct from installed): ' + JSON.stringify(suSummary(currentSuPlan(s))));
  }
  lines.push(`view: color mode ${s.colorMode}, camera ${s.cameraPreset}${s.editMode ? ', edit mode' : ''}`);
  lines.push(`answer language: ${locale}`);
  return lines.filter(Boolean).join('\n');
}

function parseSseBlock(block: string): { event: string; data: Record<string, unknown> } | null {
  const ev = /^event: ?(.*)$/m.exec(block)?.[1]?.trim() ?? 'message';
  const dataLines = block.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart());
  if (!dataLines.length) return null;
  try {
    return { event: ev, data: JSON.parse(dataLines.join('\n')) as Record<string, unknown> };
  } catch {
    return null;
  }
}

export async function askAssistant(question: string): Promise<boolean> {
  const app = useApp.getState();
  useAssistant.getState().selectProject(app.project.id);
  const st = useAssistant.getState();
  const locale = app.uiLocale;
  const interpret = draftIntent(app, question);
  const useModel = interpret && app.serverOnline && st.connection?.connectionId
    && (st.connection.locality === 'loopback' || st.connection.locality === 'lan');
  const local = interpret ? interpret(false) : designAnswer(app, question);
  if (local && !useModel) {
    st.push({ id: nextId++, role: 'user', text: question, mode: 'app' });
    st.push({ id: nextId++, role: 'assistant', mode: 'app', ...local });
    return true;
  }
  const history = st.messages.filter((m) => m.mode !== 'app' && !m.streaming && m.text && !m.error).slice(-8).map((m) => ({ role: m.role, content: m.text }));
  st.push({ id: nextId++, role: 'user', text: question, mode: interpret ? 'app' : undefined });
  const botId = nextId++;
  st.push({ id: botId, role: 'assistant', text: '', streaming: true });

  if (!app.serverOnline || !st.connection) {
    const ans = offlineAnswer(question, locale, app.page);
    useAssistant.getState().patch(botId, { text: ans.text, citations: ans.citations, labels: ans.labels, mode: 'offline', streaming: false });
    return true;
  }
  controller?.abort();
  const request = new AbortController();
  controller = request;
  const consent = st.contextConsent;
  const sendPage = !interpret && consent?.projectId === app.project.id && consent.connectionId === st.connection.connectionId;
  const body = interpret ? { question, connectionId: st.connection.connectionId } : {
    question,
    locale,
    page: app.page,
    projectId: app.project.id,
    connectionId: st.connection.connectionId,
    history,
    includePage: sendPage,
    ...(sendPage ? { contextConsent: consent, pageContext: pageContextText(locale), analysisBlocks: analysisContextBlocks(app.project, app.analysis, locale) } : {}),
  };
  const sentProjectId = app.project.id;
  try {
    const res = await fetch(interpret ? '/api/llm/su-intent' : '/api/chat', { method: 'POST', headers: { ...commonHeaders(), 'content-type': 'application/json' }, body: JSON.stringify(body), signal: request.signal });
    if (res.status === 409) {
      const assistant = useAssistant.getState();
      if (assistant.projectId === sentProjectId) {
        assistant.patch(botId, { streaming: false, error: tNow('shell.assistant.connectionChanged') });
        useAssistant.setState({ contextConsent: null });
        void assistant.refreshStatus();
        useApp.getState().notify(tNow('shell.assistant.connectionChanged'), 'info');
      }
      return false;
    }
    if (interpret) {
      const intent = res.ok ? await res.json() : null;
      request.signal.throwIfAborted();
      useAssistant.getState().patch(botId, {
        ...interpret(intent?.matched === true), model: intent?.model, mode: 'app', streaming: false,
      });
      return true;
    }
    if (!res.ok || !res.body) {
      const text = await res.text().catch(() => '');
      throw new Error(`${res.status} ${text.slice(0, 200)}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let pendingDelta = '';
    let rafId = 0;
    const flushDelta = () => {
      if (rafId) {
        if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(rafId);
        rafId = 0;
      }
      if (!pendingDelta) return;
      const chunk = pendingDelta;
      pendingDelta = '';
      useAssistant.getState().patch(botId, (m) => ({ text: m.text + chunk }));
    };
    const scheduleDelta = (text: string) => {
      pendingDelta += text;
      if (rafId) return;
      if (typeof requestAnimationFrame === 'function') {
        rafId = requestAnimationFrame(() => { rafId = 0; flushDelta(); });
      } else {
        flushDelta();
      }
    };
    const dispatchBlock = (block: string) => {
      const ev = parseSseBlock(block);
      if (!ev) return;
      const patch = useAssistant.getState().patch;
      if (ev.event === 'meta') patch(botId, { mode: ev.data.mode as Msg['mode'], model: ev.data.model as string | undefined, labels: ev.data.labels as Record<string, string> });
      else if (ev.event === 'delta') scheduleDelta(String(ev.data.text ?? ''));
      else if (ev.event === 'error') { flushDelta(); patch(botId, { error: String(ev.data.message ?? 'error') }); }
      else if (ev.event === 'done') {
        flushDelta();
        patch(botId, {
          text: String(ev.data.text ?? ''),
          mode: ev.data.mode as Msg['mode'],
          citations: (ev.data.citations as string[]) ?? [],
          invalid: (ev.data.invalid as string[]) ?? [],
          labels: (ev.data.labels as Record<string, string>) ?? {},
          streaming: false,
        });
      }
    };
    try {
      for (;;) {
        const r = await reader.read();
        if (r.done) {
          buf += decoder.decode();
          if (buf.trim()) dispatchBlock(buf);
          flushDelta();
          break;
        }
        buf += decoder.decode(r.value, { stream: true });
        let idx: number;
        while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
          const block = buf.slice(0, idx);
          buf = buf.slice(idx).replace(/^\r?\n\r?\n/, '');
          dispatchBlock(block);
        }
      }
    } finally {
      flushDelta();
      await reader.cancel().catch(() => undefined);
    }
    useAssistant.getState().patch(botId, { streaming: false });
  } catch (e) {
    const aborted = (e as Error).name === 'AbortError';
    useAssistant.getState().patch(botId, (m) => ({ streaming: false, error: aborted ? undefined : (e as Error).message, text: m.text || (aborted ? '…' : '') }));
  } finally {
    if (controller === request) controller = null;
  }
  return true;
}

export function openCitation(id: string): void {
  const [kind, rest] = id.split(':');
  const app = useApp.getState();
  if (kind === 'term') {
    openHelpTerm(rest);
    return;
  }
  const page = citationPage(id);
  if (!page) return;
  app.setPage(page);
  if (kind === 'help') {
    useHelp.getState().openPage();
    app.setAssistantOpen(false);
  }
}

/** Replace `[term:x]` citations by `[n]` markers (numbered by first appearance) and return the order. */
function numberCitations(text: string, verified?: string[]): { text: string; order: string[] } {
  const order: string[] = [];
  const allowed = verified && new Set(verified);
  const out = text.replace(/\[((?:term|help|page|analysis):[a-z0-9._-]+)\]/gi, (_w, id: string) => {
    const k = id.toLowerCase();
    if (allowed && !allowed.has(k)) return '';
    let n = order.indexOf(k);
    if (n < 0) n = order.push(k) - 1;
    return ` ⁽${n + 1}⁾`;
  });
  for (const c of verified ?? []) if (!order.includes(c)) order.push(c);
  return { text: out.replace(/ +⁽/g, ' ⁽'), order };
}

export function AssistantButton() {
  const open = useApp((s) => s.assistantOpen);
  const setOpen = useApp((s) => s.setAssistantOpen);
  const { t } = useI18n();
  return (
    <button className={`btn ghost sm ${open ? 'active' : ''}`} title={t('shell.assistant.button')} aria-label={t('shell.assistant.button')} data-compact-label={t('shell.assistant.short')} data-assistant-button
      onClick={() => { setOpen(!open); if (!open) useHelp.getState().close(); }}>
      <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
        <path d="M9 10.5h.01M12 10.5h.01M15 10.5h.01" />
      </svg>
    </button>
  );
}

export function AssistantDrawer() {
  const open = useApp((s) => s.assistantOpen);
  const atHome = useApp((s) => s.atHome);
  const projectId = useApp((s) => s.project.id);
  const helpOpen = useHelp((s) => s.open);

  useEffect(() => {
    useAssistant.getState().selectProject(projectId);
  }, [projectId]);

  useEffect(() => {
    if (open && helpOpen) useApp.getState().setAssistantOpen(false);
  }, [helpOpen, open]);

  useEffect(() => {
    if (atHome) controller?.abort();
  }, [atHome]);

  useEffect(() => () => { controller?.abort(); }, []);

  if (!open || atHome) return null;
  return <AssistantDrawerBody projectId={projectId} />;
}

function AssistantDrawerBody({ projectId }: { projectId: string }) {
  const serverOnline = useApp((s) => s.serverOnline);
  const projectLoading = useApp((s) => s.projectLoading !== null);
  const { t } = useI18n();
  const a = useAssistant();
  const [input, setInput] = useState('');
  const listRef = useRef<HTMLDivElement>(null);
  const streaming = a.messages.some((m) => m.streaming);
  const waiting = projectLoading || a.statusLoading;

  useEffect(() => {
    setInput('');
  }, [projectId]);

  useEffect(() => {
    void useAssistant.getState().refreshStatus();
  }, [serverOnline]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [a.messages]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        e.preventDefault();
        e.stopPropagation();
        useApp.getState().setAssistantOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const st = a.status;
  const connection = a.connection;
  const offMachine = !!connection?.baseUrl && connection.locality !== 'loopback';
  const includePage = a.contextConsent?.projectId === projectId && a.contextConsent.connectionId === connection?.connectionId;
  const live = !!st?.available;
  const statusText = !serverOnline
    ? t('shell.assistant.statusServerOffline')
    : a.statusLoading && !st
      ? t('shell.assistant.statusChecking')
      : live
        ? t('shell.assistant.statusLive', { model: st!.model ?? '?' })
        : st && !st.configured
          ? t('shell.assistant.statusNotConfigured')
          : t('shell.assistant.statusOffline');

  const send = () => {
    const q = input.trim();
    if (!q || streaming || waiting || useApp.getState().projectLoading) return;
    setInput('');
    void askAssistant(q).then((sent) => {
      if (!sent && useApp.getState().project.id === projectId) setInput((draft) => draft || q);
    });
  };

  return (
    <aside className="help-drawer assistant-drawer" role="dialog" aria-label={t('shell.assistant.title')} data-assistant-drawer>
      <div className="help-head">
        <div className={`assistant-status ${live ? 'live' : 'offline'}`} title={st?.error ?? st?.baseUrl ?? ''} data-assistant-status={live ? 'live' : 'offline'}>
          <span className="dot" /><span className="label">{statusText}</span>
        </div>
        <span className="grow" />
        <button className="btn ghost sm" onClick={() => useSettings.getState().show('ai')} title={t('shell.assistant.settings')} aria-label={t('shell.assistant.settings')} data-assistant-settings>⚙</button>
        <button className="btn ghost sm" onClick={a.clear} disabled={!a.messages.length}>{t('shell.assistant.clear')}</button>
        <button className="btn ghost sm" onClick={() => useApp.getState().setAssistantOpen(false)} aria-label={t('shell.help.close')}>✕</button>
      </div>
      {offMachine && <div className="assistant-warn" data-remote-warning>{t('shell.assistant.remoteWarning', { host: connection.host })}</div>}
      <div className="help-body" ref={listRef}>
        {!a.messages.length ? <div className="hint" style={{ lineHeight: 1.6 }}>{t('shell.assistant.empty')}</div> : (
          <div className="assistant-msgs">
            {a.messages.map((m) => <MessageView key={m.id} m={m} />)}
          </div>
        )}
      </div>
      <div className="assistant-input">
        <label className="row" style={{ fontSize: 12 }} title={t('shell.assistant.includePageTitle')}>
          <input type="checkbox" checked={includePage} disabled={!connection?.connectionId || waiting || streaming} onChange={(e) => {
            const checked = e.target.checked;
            if (!checked || !offMachine || window.confirm(t('shell.assistant.remoteConfirm', { host: connection.baseUrl ?? connection.host }))) a.setIncludePage(checked);
          }} data-include-page />
          {t('shell.assistant.includePage')}
          <span className="grow" />
        </label>
        <textarea value={input} placeholder={t('shell.assistant.placeholder')} onChange={(e) => setInput(e.target.value)} maxLength={2000} data-assistant-input
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }} />
        <div className="row">
          <span className="hint" style={{ flex: 1, fontSize: 11 }}>{t('shell.assistant.dataNote')}</span>
          {streaming
            ? <button className="btn sm" onClick={() => controller?.abort()}>{t('shell.assistant.stop')}</button>
            : <button className="btn sm primary" disabled={!input.trim() || waiting} onClick={send} data-assistant-send>{t('shell.assistant.send')}</button>}
        </div>
      </div>
    </aside>
  );
}

const MessageView = memo(function MessageView({ m }: { m: Msg }) {
  const { t } = useI18n();
  const numbered = useMemo(() => numberCitations(m.text, m.streaming ? undefined : m.citations ?? []), [m.text, m.citations, m.streaming]);
  const targets = m.streaming || m.error ? [] : assistantScreenTargets(numbered.order);
  if (m.role === 'user') return <div className="assistant-msg user">{m.text}</div>;
  return (
    <div className="assistant-msg bot" data-assistant-msg={m.mode ?? 'pending'}>
      <div className="meta">
        <strong>{t('shell.assistant.bot')}</strong>
        {m.mode && <span className="badge">{t(m.mode === 'app' && m.model ? 'shell.assistant.intentBadge' : m.mode === 'live' ? 'shell.assistant.liveBadge' : m.mode === 'app' ? 'shell.assistant.badge' : 'shell.assistant.offlineBadge')}{m.model && ` · ${m.model}`}</span>}
      </div>
      <div className="md"><Markdown source={numbered.text || (m.streaming ? '' : '…')} />{m.streaming && <span className="caret" />}</div>
      {m.proposal && <>
       <p className="hint">{t('projectEdit' in m.proposal && m.proposal.projectEdit ? 'shell.assistant.projectReview' : 'shell.assistant.review')}</p>
       <button type="button" className="btn primary" data-apply-su-draft={'change' in m.proposal || !m.proposal.projectEdit || undefined}
        data-apply-setting={'edit' in m.proposal || undefined} onClick={() => {
        if (!m.proposal) return;
        const result = applyProposal(m.proposal);
        useAssistant.getState().patch(m.id, { proposal: undefined, text: m.text + '\n\n' + result });
      }}>{t('projectEdit' in m.proposal && m.proposal.projectEdit ? 'shell.assistant.applySetting' : 'shell.assistant.apply')}</button>
      </>}
      {m.error && <div className="hint" style={{ color: 'var(--critical)' }}>{t('shell.assistant.error', { message: m.error })}</div>}
      {!m.streaming && numbered.order.length > 0 && (
        <div className="assistant-cites" data-citations>
          <span className="hint" style={{ fontSize: 11 }}>{t('shell.assistant.citations')}:</span>
          {numbered.order.map((id, i) => (
            <button key={id} className="cite-chip" onClick={() => openCitation(id)} title={id} data-cite={id}>{i + 1} · {m.labels?.[id] ?? id}</button>
          ))}
        </div>
      )}
      {!!targets.length && <div className="assistant-screen-links">
        {targets.map(target => (
          <button key={target.region ?? target.page} type="button" className="btn sm ghost assistant-screen-link" data-assistant-target={target.region ?? target.page}
            onClick={() => revealAssistantTarget(target)}>
            {t('shell.assistant.showOnScreen', { target: t(target.labelKey) })}<Icon name="chevron" size={14} />
          </button>
        ))}
      </div>}
      {!m.streaming && !!m.invalid?.length && <div className="hint" style={{ fontSize: 11 }}>{t('shell.assistant.invalidCitations', { n: m.invalid.length })}</div>}
    </div>
  );
});

function comparableBaseUrl(value: string): string {
  const text = value.trim();
  return URL.canParse(text) ? new URL(text).href.replace(/\/+$/, '') : text;
}

export function AssistantSettings() {
  const { t } = useI18n();
  const serverOnline = useApp((s) => s.serverOnline);
  const [saved, setSaved] = useState<LlmSettingsView | null>(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState<'test' | 'save' | 'clear' | 'discover' | null>(null);
  const [ollama, setOllama] = useState<string[]>([]);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!serverOnline) return;
    let current = true;
    setSaved(null);
    void collabApi.llmSettings().then((r) => {
      if (!current) return;
      if (r.status !== 200) throw new Error(String(r.status));
      setSaved(r.body);
      setBaseUrl(r.body.baseUrl ?? '');
      setModel(r.body.model ?? '');
      setApiKey('');
      setResult(null);
    }).catch((error: Error) => {
      if (current) setResult({ ok: false, text: tNow('shell.assistant.testFail', { error: error.message }) });
    });
    return () => { current = false; };
  }, [serverOnline]);

  if (!serverOnline) return <div className="assistant-settings hint">{t('shell.assistant.settingsNeedServer')}</div>;
  if (!saved) return <div className="assistant-settings hint" role="status">{result?.text ?? t('shell.assistant.statusChecking')}</div>;

  const urlChanged = comparableBaseUrl(baseUrl) !== (saved.baseUrl ?? '');
  const hasKey = saved.hasApiKey && !urlChanged;
  const patch: LlmSettingsPatch = { expectedConnectionId: saved.connectionId };
  if (urlChanged) patch.baseUrl = baseUrl.trim() || null;
  if (urlChanged || model.trim() !== (saved.model ?? '')) patch.model = model.trim() || null;
  if (apiKey.trim()) patch.apiKey = apiKey.trim();

  const discover = async () => {
    setBusy('discover');
    setResult(null);
    try {
      const { status, body } = await collabApi.localOllama();
      if (!mountedRef.current) return;
      if (status !== 200 || !body.models?.length) {
        setOllama([]);
        const message = status === 403 ? 'mcp.local' : body.error === 'No local Ollama chat model installed'
          ? 'settings.ollama.empty' : 'settings.ollama.unavailable';
        setResult({ ok: false, text: t(message) });
        return;
      }
      const ids = body.models.map(m => m.id);
      setOllama(ids);
      setBaseUrl(body.baseUrl);
      setApiKey('');
      setModel(ids.includes(model) ? model : ids[0]);
      setResult({ ok: true, text: t('settings.ollama.found', { count: ids.length }) });
    } catch {
      if (mountedRef.current) setResult({ ok: false, text: t('settings.ollama.unavailable') });
    } finally { if (mountedRef.current) setBusy(null); }
  };

  const run = async (action: 'test' | 'save' | 'clear') => {
    setBusy(action);
    setResult(null);
    try {
      if (action === 'test') {
        const r = await collabApi.testLlmSettings(patch);
        if (!mountedRef.current) return;
        setResult(r.status === 200
          ? { ok: true, text: t('shell.assistant.testOk', { model: r.body.model }) }
          : { ok: false, text: t('shell.assistant.testFail', { error: r.body.error ?? String(r.status) }) });
        return;
      }
      const r = await collabApi.saveLlmSettings(action === 'clear' ? { expectedConnectionId: saved.connectionId, apiKey: null } : patch);
      if (!mountedRef.current) return;
      if (r.status !== 200) {
        setResult({ ok: false, text: r.body.error ?? String(r.status) });
        return;
      }
      setSaved(r.body);
      if (action === 'save') {
        setBaseUrl(r.body.baseUrl ?? '');
        setModel(r.body.model ?? '');
      }
      setApiKey('');
      const assistant = useAssistant.getState();
      assistant.setConnection(r.body);
      void assistant.refreshStatus();
      useApp.getState().notify(t('shell.assistant.settingsSaved'), 'ok');
    } catch (error) {
      if (!mountedRef.current) return;
      setResult({ ok: false, text: t('shell.assistant.testFail', { error: (error as Error).message }) });
    } finally {
      if (mountedRef.current) setBusy(null);
    }
  };

  return (
    <div className="assistant-settings" data-assistant-settings-panel>
      <div className="row">
        <span className="hint">{t('settings.ollama.hint')}</span>
        <button type="button" className="btn" data-ollama-discover disabled={!!busy} onClick={() => void discover()}>
          {t(busy === 'discover' ? 'settings.ollama.checking' : 'settings.ollama.find')}
        </button>
      </div>
      <label>{t('shell.assistant.baseUrl')}<input type="text" value={baseUrl} disabled={!!busy} placeholder="http://127.0.0.1:8001/v1" onChange={(e) => {
        const next = e.target.value;
        setBaseUrl(next);
        setOllama([]);
        setResult(null);
        if (comparableBaseUrl(next) !== comparableBaseUrl(baseUrl)) {
          setApiKey('');
          if (ollama.length) setModel('');
        }
        if (comparableBaseUrl(next) !== saved.baseUrl && model === saved.model) setModel('');
      }} /></label>
      {ollama.length > 0
        ? <label>{t('settings.ollama.model')}<select data-ollama-model value={model} disabled={!!busy} onChange={e => { setModel(e.target.value); setResult(null); }}>
          {ollama.map(id => <option key={id} value={id}>{id}</option>)}
        </select></label>
        : <label>{t('shell.assistant.model')}<input type="text" value={model} disabled={!!busy} onChange={(e) => { setModel(e.target.value); setResult(null); }} /></label>}
      <label>{t('shell.assistant.apiKey')}<input type="password" value={apiKey} disabled={!!busy} autoComplete="off" placeholder={hasKey ? '••••••••' : ''} onChange={(e) => { setApiKey(e.target.value); setResult(null); }} /></label>
      {hasKey && (
        <div className="row">
          <span className="hint">{t('shell.assistant.apiKeySet')}</span>
          <button className="btn ghost" disabled={!!busy} onClick={() => void run('clear')}>{t('shell.assistant.clearKey')}</button>
        </div>
      )}
      <div className="row">
        <span className="hint">{t('shell.assistant.settingsSource', { source: `${saved.source.baseUrl} / ${saved.source.model}` })}</span>
        <button className="btn" disabled={!!busy} onClick={() => void run('test')} data-assistant-test>{t('shell.assistant.test')}</button>
        <button className="btn primary" disabled={!!busy} onClick={() => void run('save')} data-assistant-save>{t('shell.assistant.saveSettings')}</button>
      </div>
      {(busy === 'test' || result) && <div className="hint" role="status" style={{ color: result ? (result.ok ? 'var(--good)' : 'var(--critical)') : undefined }} data-assistant-test-result>
        {result?.text ?? t('shell.assistant.testRunning')}
      </div>}
    </div>
  );
}
