import { Fragment, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useShallow } from 'zustand/react/shallow';
import { useApp, type NavigationMode } from '../store/appStore.ts';
import { useCollab } from '../app/collab.ts';
import { useSettings, type SettingsTab } from '../app/settings.ts';
import {
  eventChord, formatChord, reservedChord, SHORTCUTS, shortcutConflict, shortcutLabel, useShortcuts,
  type ShortcutId, type ShortcutScope,
} from '../app/shortcuts.ts';
import { useT } from '../i18n/index.ts';
import { AssistantSettings } from './AssistantDrawer.tsx';
import { useReadOnly } from './Collab.tsx';
import { Icon } from './icons.tsx';
import { AboutContent } from './AboutDialog.tsx';
import { checkSharing, useMcp } from '../app/mcp.ts';
import { McpSettings } from './McpSettings.tsx';
import { GraphicsSettings } from './GraphicsSettings.tsx';
import { CableColorSettings } from './CableColorSettings.tsx';
import { useProjectDialog } from './ProjectMenu.tsx';

const TABS: SettingsTab[] = ['general', 'graphics', 'keyboard', 'ai', 'mcp', 'project', 'colors', 'about'];
const SCOPES: ShortcutScope[] = ['global', 'home', 'viewport', 'view2d', 'view3d', 'drawings'];

export function SettingsButton() {
  const t = useT();
  const open = useSettings((s) => s.open);
  const overrides = useShortcuts((s) => s.overrides);
  const shortcut = shortcutLabel('settings', overrides);
  const share = useMcp(s => s.config?.share);
  const online = useApp(s => s.serverOnline);
  const expiresAt = share?.expiresAt;
  useEffect(() => {
    if (!online || !['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)) return;
    void checkSharing();
    window.addEventListener('focus', checkSharing);
    return () => window.removeEventListener('focus', checkSharing);
  }, [online]);
  useEffect(() => {
    if (!expiresAt || !online) return;
    const timer = setTimeout(checkSharing, Math.max(0, expiresAt - Date.now()) + 250);
    return () => clearTimeout(timer);
  }, [expiresAt, online]);
  return <button type="button" className={`btn preferences-button${open ? ' active' : ''}`} data-settings-button aria-haspopup="dialog"
    aria-label={share ? t('settings.title') + ' · ' + t('mcp.indicator') : t('settings.title')} title={`${t('settings.title')} (${shortcut})`}
    onClick={() => useSettings.getState().show()}>
    <Icon name="settings" size={19} strokeWidth={2} /><span>{t('settings.title')}</span>
    {share ? <span className="mcp-indicator" title={share.project + ' · ' + share.hall} data-mcp-indicator>{t('mcp.indicator')}</span>
      : overrides.settings?.length !== 0 && <kbd>{shortcut}</kbd>}
  </button>;
}

export function SettingsDialog() {
  const open = useSettings((s) => s.open);
  // Unmount the body on close so unsaved text and key recording never leak into the next session.
  if (!open) return null;
  // Native modal dialogs occupy the browser top layer. Keep settings inside that layer when
  // opened from the 3D toolbar, otherwise the visible controls would be inert behind the viewer.
  const analysis = document.querySelector<HTMLElement>('[data-analysis-window][open] [data-analysis-workspace]');
  return analysis ? createPortal(<SettingsBody />, analysis) : <SettingsBody />;
}

function SettingsBody() {
  const t = useT();
  const tab = useSettings((s) => s.tab);
  const close = useSettings((s) => s.close);
  const root = useRef<HTMLDivElement>(null);
  const app = useApp(useShallow((s) => ({
    hasProject: !s.atHome && !s.projectLoading,
    uiLocale: s.uiLocale,
    setUiLocale: s.setUiLocale,
    theme: s.theme,
    setTheme: s.setTheme,
    navigationMode: s.navigationMode,
    setNavigationMode: s.setNavigationMode,
    dataDirSettings: s.dataDirSettings,
    project: s.project,
    setLocale: s.setLocale,
    update: s.update,
  })));
  const displayName = useCollab((s) => s.displayName);
  const [name, setName] = useState(displayName ?? '');
  const [recording, setRecording] = useState<ShortcutId | null>(null);
  const recordingRef = useRef(recording);
  recordingRef.current = recording;
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [query, setQuery] = useState('');
  const overrides = useShortcuts((s) => s.overrides);
  const readOnly = useReadOnly();
  const openProjectDialog = useProjectDialog((s) => s.open);
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const dialog = root.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () => [...dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], summary, [tabindex="0"]')]
      .filter((el) => !(el as HTMLButtonElement).disabled && el.getClientRects().length > 0);
    focusables()[0]?.focus();
    // Freeze the workspace while a modal is open, including keyboard movement held before opening it.
    window.dispatchEvent(new Event('blur'));
    if (document.pointerLockElement) document.exitPointerLock();
    const onKey = (e: KeyboardEvent) => {
      const translate = tRef.current;
      const id = recordingRef.current;
      if (id && e.code !== 'Tab') {
        e.preventDefault();
        e.stopPropagation();
        if (e.code === 'Escape') {
          setRecording(null);
          setMessage({ error: false, text: translate('settings.recordCancelled') });
          return;
        }
        if (e.repeat || e.isComposing) return;
        const chord = eventChord(e);
        if (!chord) {
          if (!/^(Control|Meta|Alt|Shift)/.test(e.code)) setMessage({ error: true, text: translate('settings.reserved') });
          return;
        }
        if (reservedChord(chord, SHORTCUTS[id].scope)) {
          setMessage({ error: true, text: translate('settings.reserved') });
          return;
        }
        if (SHORTCUTS[id].scope === 'view3d' && chord.includes('+')) {
          setMessage({ error: true, text: translate('settings.movementSingle') });
          return;
        }
        const conflict = shortcutConflict(id, [chord], useShortcuts.getState().overrides);
        if (conflict) {
          setMessage({ error: true, text: translate('settings.conflict', { action: translate(`settings.action.${conflict}`) }) });
          return;
        }
        if (useShortcuts.getState().assign(id, [chord])) {
          setRecording(null);
          setMessage({ error: false, text: translate('settings.assigned', { action: translate(`settings.action.${id}`), key: formatChord(chord) }) });
        }
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        close();
      } else if (e.code === 'Tab') {
        if (id) setRecording(null);
        const items = focusables();
        const first = items[0];
        const last = items.at(-1);
        if (e.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
          e.preventDefault(); last?.focus();
        } else if (!e.shiftKey && (document.activeElement === last || !dialog.contains(document.activeElement))) {
          e.preventDefault(); first?.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey, true);
    // The workspace remains mounted for a fast return, but cannot be clicked or focused behind this modal.
    const background = [...document.querySelectorAll<HTMLElement>('.app > header, .app > .main, .app > .home, .app > .settings-dock, .app > aside, .analysis-header, .analysis-body')];
    const inert = background.map((el) => el.inert);
    background.forEach((el) => { el.inert = true; });
    return () => {
      document.removeEventListener('keydown', onKey, true);
      background.forEach((el, i) => { el.inert = inert[i]; });
      if (opener?.isConnected) opener.focus();
    };
  }, [close]);

  const selectTab = (next: SettingsTab) => {
    setRecording(null);
    setMessage(null);
    useSettings.setState({ tab: next });
  };
  const restore = (id?: ShortcutId) => {
    const conflict = useShortcuts.getState().restore(id);
    setMessage(conflict
      ? { error: true, text: t('settings.conflict', { action: t(`settings.action.${conflict}`) }) }
      : { error: false, text: t('settings.restored') });
    setRecording(null);
  };
  const filtered = (Object.keys(SHORTCUTS) as ShortcutId[]).filter((id) =>
    `${t(`settings.action.${id}`)} ${t(`settings.scope.${SHORTCUTS[id].scope}`)} ${shortcutLabel(id, overrides)}`.toLowerCase().includes(query.toLowerCase().trim()));

  return <div className="modal-backdrop settings-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
    <div ref={root} className="modal settings-dialog" role="dialog" aria-modal="true" aria-labelledby="settings-title" data-settings-dialog data-keyscope="settings">
      <div className="settings-head">
        <h2 id="settings-title">{t(tab === 'project' || tab === 'colors' ? 'settings.projectTitle' : 'settings.title')}</h2>
        <button className="btn ghost" onClick={close} aria-label={t('settings.close')} data-settings-close>✕</button>
      </div>
      <div className="settings-layout">
        <nav className="settings-nav" aria-label={t('settings.sections')}>
          {TABS.map((value) => !app.hasProject && (value === 'project' || value === 'colors') ? null : <Fragment key={value}>
            {value === 'general' && <span className="settings-group-label">{t('shell.topbar.menuApp')}</span>}
            {value === 'project' && <span className="settings-group-label">{t('shell.topbar.menuProject')}</span>}
            {value === 'about' && <hr className="settings-nav-divider" />}
            <button className={tab === value ? 'active' : ''} aria-current={tab === value ? 'page' : undefined}
              data-settings-tab={value} onClick={() => selectTab(value)}>{t(`settings.${value}`)}</button>
          </Fragment>)}
        </nav>
        <div className="settings-content" data-settings-content={tab}>
          <h3>{t(`settings.${tab}`)}</h3>
          <p className="hint settings-scope">{t(`settings.${tab}Hint`)}</p>

          {tab === 'general' && <>
            <label className="settings-field">
              <span>{t('settings.uiLanguage')}</span>
              <select value={app.uiLocale} data-ui-locale-select onChange={(e) => app.setUiLocale(e.target.value as 'ko' | 'en')}>
                <option value="ko">한국어</option>{/* i18n-allow: endonym */}
                <option value="en">English</option>{/* i18n-allow: endonym */}
              </select>
              <small>{t('settings.uiLanguageHint')}</small>
            </label>
            <label className="settings-field">
              <span>{t('settings.theme')}</span>
              <select value={app.theme} data-settings-theme onChange={(e) => app.setTheme(e.target.value as 'dark' | 'light')}>
                <option value="dark">{t('shell.topbar.themeDark')}</option><option value="light">{t('shell.topbar.themeLight')}</option>
              </select>
            </label>
            <label className="settings-field">
              <span>{t('settings.navigation')}</span>
              <select value={app.navigationMode} data-settings-navigation onChange={(e) => app.setNavigationMode(e.target.value as NavigationMode)}>
                <option value="detailed">{t('settings.navigationDetailed')}</option>
                <option value="compact">{t('settings.navigationCompact')}</option>
              </select>
              <small>{t('settings.navigationHint')}</small>
            </label>
            <form className="settings-field" onSubmit={(e) => { e.preventDefault(); useCollab.getState().setDisplayName(name.trim() || null); setMessage({ error: false, text: t('settings.nameSaved') }); }}>
              <label htmlFor="settings-name">{t('shell.collab.displayName')}</label>
              <div className="settings-name"><input type="text" id="settings-name" maxLength={60} value={name} placeholder={t('shell.collab.namePlaceholder')} onChange={(e) => setName(e.target.value)} />
                <button className="btn sm" type="submit">{t('settings.apply')}</button></div>
              <small>{t('settings.nameHint')}</small>
            </form>
            {app.dataDirSettings && (
              // Where the server keeps its projects is a setting, so the way to change it lives here and not on the start screen.
              <div className="settings-field" data-settings-storage>
                <span>{t('settings.storage')}</span>
                <div><button type="button" className="btn" data-settings-storage-open onClick={() => { close(); openProjectDialog({ kind: 'storage' }); }}>{t('settings.storageButton')}</button></div>
                <small>{t('settings.storageHint')}</small>
              </div>
            )}
          </>}

          {(tab === 'project' || tab === 'colors') && <p className="settings-project-name">{app.project.name}</p>}
          {tab === 'project' && <>
            {readOnly && <p className="hint" role="status">{t('settings.readOnly')}</p>}
            <fieldset className="settings-project-fields" disabled={readOnly}>
              <label className="settings-field" data-assistant-region="output-language"><span>{t('settings.outputLanguage')}</span>
                <select value={app.project.locale ?? 'en'} data-doc-locale-select onChange={(e) => app.setLocale(e.target.value as 'ko' | 'en')}>
                  <option value="ko">한국어</option>{/* i18n-allow: endonym */}
                  <option value="en">English</option>{/* i18n-allow: endonym */}
                </select>
                <small>{t('settings.outputLanguageHint')}</small>
              </label>
              <label className="settings-field"><span>{t('settings.units')}</span>
                <select value={app.project.drawingUnits ?? 'metric'} data-settings-units onChange={(e) => app.update((draft) => { draft.drawingUnits = e.target.value as 'metric' | 'imperial'; })}>
                  <option value="metric">{t('settings.metric')}</option><option value="imperial">{t('settings.imperial')}</option>
                </select>
                <small>{t('settings.unitsHint')}</small>
              </label>
            </fieldset>
          </>}

          {tab === 'keyboard' && <>
            <div className="settings-keyboard-tools">
              <input type="search" aria-label={t('settings.search')} placeholder={t('settings.search')} value={query} onChange={(e) => { setQuery(e.target.value); setRecording(null); }} />
              <button className="btn sm" onClick={() => restore()}>{t('settings.restoreAll')}</button>
            </div>
            <p className="hint">{t('settings.recordHint')}</p>
            <div className={`settings-feedback ${message?.error ? 'error' : ''}`} role="status" aria-live="polite" data-settings-feedback>
              {recording ? t('settings.recording', { action: t(`settings.action.${recording}`) }) : message?.text ?? t('settings.keyboardReady')}
              {recording && message?.error && <span className="settings-record-error">{message.text}</span>}
            </div>
            {!filtered.length && <p className="hint">{t('settings.noResults')}</p>}
            {SCOPES.map((scope) => {
              const ids = filtered.filter((id) => SHORTCUTS[id].scope === scope);
              return ids.length ? <section key={scope} className="settings-shortcut-group">
                <h4>{t(`settings.scope.${scope}`)}</h4>
                {ids.map((id) => <div className="settings-shortcut-row" key={id}>
                  <span className="settings-action-label">{t(`settings.action.${id}`)}{Object.hasOwn(overrides, id) && <small>{t('settings.custom')}</small>}</span>
                  <button className={`btn sm settings-key ${recording === id ? 'active' : ''}`} data-shortcut-record={id} aria-pressed={recording === id}
                    aria-label={t('settings.changeKey', { action: t(`settings.action.${id}`), key: shortcutLabel(id, overrides) })}
                    onClick={() => { setRecording(recording === id ? null : id); setMessage(null); }}>
                    <kbd>{recording === id ? t('settings.pressKey') : shortcutLabel(id, overrides)}</kbd>
                  </button>
                  <button className="btn ghost sm" data-shortcut-clear={id} disabled={!(overrides[id] ?? SHORTCUTS[id].keys).length}
                    aria-label={t('settings.clearKey', { action: t(`settings.action.${id}`) })} onClick={() => { useShortcuts.getState().assign(id, []); setRecording(null); setMessage({ error: false, text: t('settings.unassigned') }); }}>{t('settings.clear')}</button>
                  <button className="btn ghost sm" disabled={!Object.hasOwn(overrides, id)} data-shortcut-restore={id}
                    aria-label={t('settings.restoreKey', { action: t(`settings.action.${id}`) })} onClick={() => restore(id)}>{t('settings.restore')}</button>
                </div>)}
              </section> : null;
            })}
            <p className="hint settings-fixed">{t('settings.fixedKeys')}</p>
          </>}

          {tab === 'graphics' && <GraphicsSettings />}
          {tab === 'colors' && <CableColorSettings />}
          {tab === 'ai' && <AssistantSettings />}
          {tab === 'mcp' && <McpSettings />}
          {tab === 'about' && <AboutContent />}
          {tab !== 'keyboard' && message && <p role="status" className={`settings-feedback ${message.error ? 'error' : ''}`}>{message.text}</p>}
        </div>
      </div>
      <div className="settings-footer">{tab !== 'about' && <span className="hint">{t(tab === 'mcp' ? 'mcp.footer' : tab === 'colors' ? 'settings.colors.saveHint' : tab === 'ai' ? 'settings.aiSaveHint' : tab === 'keyboard' ? 'settings.keyboardReady' : tab === 'project' ? 'settings.projectSaveHint' : 'settings.savedHint')}</span>}<button className="btn" onClick={close}>{t('settings.done')}</button></div>
    </div>
  </div>;
}
