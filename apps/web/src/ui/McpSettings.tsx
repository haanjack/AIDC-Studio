import { useEffect, useRef, useState } from 'react';
import type { McpShare } from '../../../server/src/mcpSnapshot.ts';
import { useShallow } from 'zustand/react/shallow';
import { useApp } from '../store/appStore.ts';
import { checkSharing, currentStudies, shareSnapshot, stopSharing, useMcp } from '../app/mcp.ts';
import { useEnergy } from '../app/energy.ts';
import { useHydraulics } from '../app/hydraulics.ts';
import { formatDate, useT } from '../i18n/index.ts';
import './mcpSettings.css';

export function McpSettings() {
  const t = useT();
  const { online, hall, project, ready, dirty, locale } = useApp(useShallow(s => ({
    online: s.serverOnline, locale: s.uiLocale, hall: s.project.halls.find(h => h.id === s.hallId)?.name,
    project: s.project.name, dirty: s.dirty, ready: !s.atHome && !s.projectLoading && !!s.analysis && !s.analysisError && !s.analysisPending,
    thermal: s.thermal.status,
  })));
  useEnergy(s => s.status);
  useHydraulics(s => s.status);
  const { config, unavailable } = useMcp();
  const [duration, setDuration] = useState<'temporary' | 'persistent'>();
  const [error, setError] = useState<'' | 'mcp.large' | 'mcp.error' | 'mcp.manual'>('');
  const [busy, setBusy] = useState(false);
  const [client, setClient] = useState<'chatgpt' | 'claude'>('chatgpt');
  const [copied, setCopied] = useState(false);
  const code = useRef<HTMLPreElement>(null);
  const share = config?.share;
  const persistent = duration ? duration === 'persistent' : share?.expiresAt === null;
  useEffect(() => { if (online) void checkSharing(); }, [online]);
  if (!online || unavailable) return <p>{t('mcp.local')}</p>;
  if (!config) return <p role="status">{t('shell.assistant.statusChecking')}</p>;

  const change = async (stop = false) => {
    setBusy(true);
    setError('');
    try {
      const res = stop ? await stopSharing(share?.id ?? 'saved') : await shareSnapshot(persistent);
      if (res.status !== 200) {
        setError(res.status === 413 ? 'mcp.large' : 'mcp.error');
        void checkSharing();
      } else setDuration(undefined);
    } catch { setError('mcp.error'); void checkSharing(); }
    finally { setBusy(false); }
  };
  const copy = async () => {
    setError('');
    try {
      await navigator.clipboard.writeText(config[client]);
      setCopied(true);
    } catch {
      code.current?.focus();
      if (code.current) window.getSelection()?.selectAllChildren(code.current);
      setError('mcp.manual');
    }
  };
  const results = ready && currentStudies(useApp.getState());
  const available = (['energy', 'hydraulics', 'thermal'] as const).filter(k => results && results[k]);
  const studies = (list: McpShare['studies']) => list.map(s => t(`mcp.${s}`)).join(' · ');
  const time = (ms: number) => new Date(ms).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  const stamp = (ms: number) => formatDate(locale, ms, false) + ' ' + time(ms);
  return <div className="mcp-settings">
    <div className="row">
      <strong>{t('mcp.scope')}</strong>
      <span className={'mcp-status' + (share ? ' on' : '')} data-mcp-status>{share
        ? (share.expiresAt === null ? t('mcp.always') : t('mcp.active', { time: time(share.expiresAt) })) : t('mcp.off')}</span>
    </div>
    <p className="mcp-scope">{ready ? <>{project} · {hall}{dirty && ' ' + t('mcp.unsaved')}</> : t('mcp.needDesign')}</p>
    <p className="hint">{t('mcp.includes')}</p>
    <p className="hint">{t('mcp.studies', { studies: studies(available) || t('mcp.none') })}</p>
    <p className="mcp-privacy">{t('mcp.privacy')}</p>
    {config.restoreFailed && <p role="alert">{t('mcp.restoreFailed')}</p>}
    {share && <p role="status">{t('mcp.published', { project: share.project, hall: share.hall, time: stamp(share.publishedAt) })}
      {share.studies.length > 0 && ' · ' + studies(share.studies)}</p>}
    <div className="row mcp-actions">
      <label className="row mcp-duration">{t('mcp.duration')}
        <select data-mcp-duration disabled={busy} value={persistent ? 'persistent' : 'temporary'}
          onChange={e => setDuration(e.target.value === 'persistent' ? 'persistent' : 'temporary')}>
          <option value="temporary">{t('mcp.temporary')}</option>
          <option value="persistent">{t('mcp.persistent')}</option>
        </select>
      </label>
      {(share || config.restoreFailed) && <button type="button" className="btn danger" data-mcp-stop disabled={busy} onClick={() => void change(true)}>{t('mcp.stop')}</button>}
      <button type="button" className="btn primary" data-mcp-publish disabled={busy || !ready} onClick={() => void change()}>
        {t(share ? 'mcp.refresh' : 'mcp.share')}
      </button>
    </div>
    <p className="hint">{t(persistent ? 'mcp.persistHint' : 'mcp.tempHint')}</p>
    {error && <p role="alert">{t(error)}</p>}
    <div className="row mcp-setup">
      <strong>{t('mcp.setup')}</strong>
      <div role="group" aria-label={t('mcp.setup')}>
        {(['chatgpt', 'claude'] as const).map(c => <button type="button" className="btn" key={c} data-mcp-client={c}
          aria-pressed={client === c} onClick={() => { setClient(c); setCopied(false); setError(''); }}>{c === 'chatgpt' ? 'ChatGPT' : 'Claude Desktop'}</button>)}
      </div>
      <button type="button" className="btn" data-mcp-copy aria-live="polite" onClick={() => void copy()}>{t(copied ? 'mcp.copied' : 'mcp.copy')}</button>
    </div>
    <p className="hint">{t(`mcp.${client}`)}</p>
    <pre tabIndex={0} aria-label={t('mcp.setup')} data-mcp-config ref={code}><code>{config[client]}</code></pre>
    <p className="hint">{t('mcp.example')}</p>
  </div>;
}
