// Home (start) screen. What there is to reopen decides the order:
//  · first run (nothing saved yet) — the start section leads, with the tutorial as the guided path;
//  · returning — the recent projects lead, and starting something else is one quiet row.
// Reached on a first visit and through the brand button; a loaded project stays loaded underneath, so leaving home is instant.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useApp } from '../store/appStore.ts';
import { formatRelative, useI18n } from '../i18n/index.ts';
import { useProjectDialog } from './ProjectMenu.tsx';
import { localProjectOptions } from '../app/projectDrafts.ts';
import { matchesShortcut } from '../app/shortcuts.ts';
import { openTutorial } from './HelpDrawer.tsx';
import { HomeHallPlan } from './HomeHallPlan.tsx';
import { SearchField } from './controls.tsx';
import { Icon } from './icons.tsx';
import type { ProjectListItem } from '../app/api.ts';

/** Rows the recent list shows before "View all projects…" — the same eight the recent record keeps. */
const RECENT_LIMIT = 8;
/** Once there are more projects than the first screen has room for, the list leads with fewer rows and hands the rest to
 *  the full list, so the way to start something else stays in the first screen. */
const RECENT_WHEN_MANY = 5;
/** …and a window this short has room for five: on it eight rows end at 954px (measured), under the start row's place. */
const SHORT_SCREEN = '(max-height: 959px)';
/** Rows drawn at a time in the full list, so a server with thousands of projects stays quick to open and to search. */
const ALL_STEP = 50;

export function HomeScreen() {
  const { t, date, num, locale } = useI18n();
  const projects = useApp((s) => s.projects);
  const browserProjects = useApp((s) => s.browserProjects);
  const online = useApp((s) => s.serverOnline);
  const linkedProjectMissing = useApp((s) => s.linkedProjectMissing);
  const recentIds = useApp((s) => s.recentProjectIds);
  const openProject = useApp((s) => s.openProject);
  // the project that sits under the home screen: the figure's first source when it is the one shown
  const open = useApp((s) => s.project);
  const openDialog = useProjectDialog((s) => s.open);
  const home = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const allTrigger = useRef<HTMLButtonElement>(null);

  // The full list: opened from the end of the recent list, searched by name or by who saved it last.
  const [showAll, setShowAll] = useState(false);
  const [query, setQuery] = useState('');
  const [visible, setVisible] = useState(ALL_STEP);
  // The row that holds the list's tab stop; the arrow keys move it.
  const [cursor, setCursor] = useState<string | null>(null);

  const openOrder = useMemo(() => new Map(recentIds.map((id, index) => [id, index])), [recentIds]);
  const browserCopies = useMemo(() => localProjectOptions(browserProjects, online), [browserProjects, online]);
  const browserIds = useMemo(() => new Set(browserCopies.map((p) => p.id)), [browserCopies]);
  // A browser entry is named by its kind, with the same words as the project menu and the Browser storage dialog.
  const browserKindLabel = (id: string) => {
    const entry = browserCopies.find((p) => p.id === id);
    return entry?.kind ? t(`project.browser.kind.${entry.kind}`) : '';
  };
  // Last opened first, then last saved: the order of both the recent list and the full list.
  const all = useMemo(() => [...browserCopies, ...(online ? projects.filter((p) => !browserIds.has(p.id)) : [])].sort((a, b) =>
    (openOrder.get(a.id) ?? recentIds.length) - (openOrder.get(b.id) ?? recentIds.length) ||
    (b.savedAt ?? b.updatedAt ?? '').localeCompare(a.savedAt ?? a.updatedAt ?? ''),
  ), [browserCopies, projects, online, browserIds, openOrder, recentIds.length]);
  const total = all.length;
  const firstRun = total === 0;
  // Read at the first render, so a short window never shows the longer list for a moment; it follows the window after.
  const [shortScreen, setShortScreen] = useState(() => window.matchMedia(SHORT_SCREEN).matches);
  useEffect(() => {
    const media = window.matchMedia(SHORT_SCREEN);
    const change = () => setShortScreen(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  const recentLimit = total > RECENT_LIMIT || shortScreen ? RECENT_WHEN_MANY : RECENT_LIMIT;

  const q = query.trim().toLowerCase();
  const filtered = useMemo(() => (q ? all.filter((p) => p.name.toLowerCase().includes(q) || (p.savedBy ?? '').toLowerCase().includes(q)) : all), [all, q]);
  const rows = showAll ? filtered.slice(0, visible) : all.slice(0, recentLimit);
  const more = showAll ? filtered.length - rows.length : total - rows.length;
  const selected = rows.find(p => p.id === cursor) ?? rows[0];
  const tabStop = selected?.id;
  // A row can leave the list while it holds the focus: the window got shorter, or the list was read again. The focus
  // would fall to the page, so it goes to the row that took over the tab stop.
  const focusInList = useRef(false);
  const cursorLeft = cursor !== null && !rows.some((p) => p.id === cursor);
  useEffect(() => {
    if (!cursorLeft || !focusInList.current) return;
    focusInList.current = false; // focusing the row below raises it again
    setCursor(tabStop ?? null);
    list.current?.querySelector<HTMLButtonElement>('[data-home-recent][tabindex="0"]')?.focus();
  }, [cursorLeft]);

  const expandAll = () => { setQuery(''); setVisible(ALL_STEP); setShowAll(true); };
  const collapseAll = () => { setShowAll(false); setQuery(''); };
  // Opening the full list puts the cursor in its search field; closing it returns focus to the row that opened it.
  const fullListWasOpen = useRef(false);
  useEffect(() => {
    if (showAll) document.querySelector<HTMLInputElement>('[data-home-search] input')?.focus();
    else if (fullListWasOpen.current) allTrigger.current?.focus();
    fullListWasOpen.current = showAll;
  }, [showAll]);

  const pickFile = () => fileRef.current?.click();
  // Shortcuts of the home scope (listed with the others in Settings): N starts a project, O opens a file.
  useEffect(() => {
    const onKey = (e: globalThis.KeyboardEvent) => {
      const target = e.target as Node | null;
      if (!home.current || !(target === document.body || home.current.contains(target))) return;
      if (online && matchesShortcut('home.new', e)) { e.preventDefault(); openDialog({ kind: 'newWith', start: 'empty' }); }
      else if (matchesShortcut('home.openFile', e)) { e.preventDefault(); pickFile(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [openDialog]);
  // Arrow keys walk the project rows, which share one tab stop.
  const onListKeyDown = (e: KeyboardEvent<HTMLUListElement>) => {
    const index = rows.findIndex((p) => p.id === tabStop);
    let next = index;
    if (e.key === 'ArrowDown') next = Math.min(rows.length - 1, index + 1);
    else if (e.key === 'ArrowUp') next = Math.max(0, index - 1);
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = rows.length - 1;
    else return;
    e.preventDefault();
    const id = rows[next]?.id;
    if (!id) return;
    setCursor(id);
    [...(list.current?.querySelectorAll<HTMLButtonElement>('[data-home-recent]') ?? [])].find((button) => button.dataset.homeRecent === id)?.focus();
  };

  // A row says how long ago its project was saved, and that reading goes stale: it is taken again every minute.
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // The exact time stays with the row for assistive technology and for the pointer; the eye reads "how long ago".
  const when = (iso?: string) => (iso ? date(iso) : '');
  const ago = (iso?: string) => (iso ? formatRelative(locale, iso, now) : '');
  // Counts an engineer scans a row for; each part is left out when the project carries nothing for it.
  const hintOf = (p: ProjectListItem) => {
    const parts = [t('project.unit.halls', { n: p.halls ?? 0 })];
    if (p.gpus) parts.push(t('project.unit.accelerators', { n: num(p.gpus) }));
    if (p.itBudgetKW) parts.push(p.itBudgetKW >= 1000
      ? t('project.unit.itLimitMW', { v: num(p.itBudgetKW / 1000, p.itBudgetKW % 1000 ? 1 : 0) })
      : t('project.unit.itLimitKW', { v: num(p.itBudgetKW) }));
    if (p.client) parts.push(p.client);
    if (p.site) parts.push(p.site);
    if (p.savedBy) parts.push(p.savedBy);
    return parts.join(' · ');
  };

  const projectRow = (p: ProjectListItem) => {
    const fromBrowser = browserIds.has(p.id);
    const hint = hintOf(p);
    const savedOn = when(p.savedAt ?? p.updatedAt);
    return (
      <li key={p.id}>
        <button type="button" className="home-recent-item" data-home-recent={p.id} data-browser-copy={fromBrowser || undefined}
          tabIndex={p.id === tabStop ? 0 : -1} aria-pressed={p.id === tabStop} onClick={() => setCursor(p.id)}
          aria-label={t('shell.home.rowLabel', { name: p.name, details: [hint, fromBrowser ? browserKindLabel(p.id) : '', savedOn].filter(Boolean).join(' · ') })}>
          <Icon name="layout" size={20} className="home-project-icon" />
          <span className="home-project-copy">
            <strong>{p.name}{fromBrowser && <span className="badge home-badge">{browserKindLabel(p.id)}</span>}</strong>
            <span className="hint" aria-hidden="true">{hint}</span>
          </span>
          <time className="home-project-date" dateTime={p.savedAt ?? p.updatedAt} title={savedOn} aria-hidden="true">{ago(p.savedAt ?? p.updatedAt)}</time>
        </button>
      </li>
    );
  };

  const recentSection = total > 0 && (
    <section className="home-section" aria-labelledby="home-recent" data-home-section="recent"
      onKeyDown={(e) => { if (e.key === 'Escape' && showAll && !query) { e.preventDefault(); e.stopPropagation(); collapseAll(); } }}>
      <div className="home-section-head">
        <h2 id="home-recent">{showAll ? t('shell.home.allTitle', { n: total }) : t('shell.home.recent')}</h2>
        {showAll
          ? <button type="button" className="btn ghost" data-home-recent-only onClick={collapseAll}>{t('shell.home.recentOnly')}</button>
          // A file holds a design that already exists, so the way in sits with the projects to reopen.
          : <button type="button" className="btn ghost" onClick={pickFile}><Icon name="upload" size={15} />{t('shell.home.openFile')}</button>}
      </div>
      {showAll && (
        <div className="home-search" data-home-search>
          <SearchField label={t('shell.home.search')} placeholder={t('shell.home.searchPlaceholder')} value={query} onChange={(value) => { setQuery(value); setVisible(ALL_STEP); }} />
        </div>
      )}
      {rows.length > 0 ? (
        <ul className="home-recent" ref={list} aria-label={t('shell.home.listLabel', { n: rows.length })} onKeyDown={onListKeyDown}
          onFocus={() => { focusInList.current = true; }} onBlur={() => { focusInList.current = false; }}>
          {rows.map(projectRow)}
          {!showAll && more > 0 && (
            <li>
              <button ref={allTrigger} type="button" className="home-all" data-home-all onClick={expandAll}>
                {t('shell.home.all', { n: total })}<Icon name="chevron" size={16} />
              </button>
            </li>
          )}
          {showAll && more > 0 && (
            <li>
              <button type="button" className="home-all" data-home-more onClick={() => setVisible((count) => count + ALL_STEP)}>{t('shell.home.showMore', { n: more })}</button>
            </li>
          )}
        </ul>
      ) : (
        <p className="home-empty" role="status">{t('shell.home.searchEmpty', { q })}</p>
      )}
      <div className="home-open">
        <strong id="home-selected">{selected?.name}</strong>
        <button type="button" className="btn primary" data-home-open={selected?.id ?? ''} disabled={!selected}
          aria-describedby="home-selected" onClick={() => selected && void openProject(selected.id, { name: selected.name })}>
          {t('shell.home.open')}
        </button>
      </div>
    </section>
  );

  // Starting a project writes it to the server, so without the server those two wait; a file and the tutorial still work.
  const needsServer = !online;
  const startSection = (
    <section className="home-section" aria-labelledby="home-start" data-home-section="start">
      <div className="home-section-head">
        <h2 id="home-start">{t('shell.home.start')}</h2>
        {/* With nothing to reopen yet, the way in from a file sits here instead of beside the recent list. */}
        {firstRun && <button type="button" className="btn ghost" onClick={pickFile}><Icon name="upload" size={15} />{t('shell.home.openFile')}</button>}
      </div>
      {firstRun ? (
        // First run: each way in explains itself, and the tutorial is the guided path.
        <div className="home-cards">
          <button type="button" className="home-card" data-home-card="tutorial" onClick={openTutorial}>
            <Icon name="play" size={20} className="home-card-icon" />
            <span className="home-card-copy"><strong>{t('shell.tutorial.title')}</strong><span className="hint">{t('shell.tutorial.home')}</span></span>
            <Icon name="chevron" size={16} className="home-card-arrow" />
          </button>
          <button type="button" className="home-card" data-home-card="empty" disabled={needsServer} aria-describedby={needsServer ? 'home-offline' : undefined} onClick={() => openDialog({ kind: 'newWith', start: 'empty' })}>
            <Icon name="plus" size={20} className="home-card-icon" />
            <span className="home-card-copy"><strong>{t('shell.home.card.empty')}</strong><span className="hint">{t('shell.home.card.emptyHint')}</span></span>
            <Icon name="chevron" size={16} className="home-card-arrow" />
          </button>
          <button type="button" className="home-card" data-home-card="example" disabled={needsServer} aria-describedby={needsServer ? 'home-offline' : undefined} onClick={() => openDialog({ kind: 'newWith', start: 'example' })}>
            <Icon name="layout" size={20} className="home-card-icon" />
            <span className="home-card-copy"><strong>{t('shell.home.card.reference')}</strong><span className="hint">{t('shell.home.card.referenceHint')}</span></span>
            <Icon name="chevron" size={16} className="home-card-arrow" />
          </button>
        </div>
      ) : (
        <div className="home-actions">
          <button type="button" className="btn" data-home-action="empty" disabled={needsServer} aria-describedby={needsServer ? 'home-offline' : undefined} onClick={() => openDialog({ kind: 'newWith', start: 'empty' })}><Icon name="plus" size={16} />{t('shell.home.newProject')}</button>
          <button type="button" className="btn" data-home-action="example" disabled={needsServer} aria-describedby={needsServer ? 'home-offline' : undefined} onClick={() => openDialog({ kind: 'newWith', start: 'example' })}><Icon name="layout" size={16} />{t('shell.home.example')}</button>
          <button type="button" className="btn ghost" data-home-action="tutorial" onClick={openTutorial}>{t('shell.tutorial.title')}</button>
        </div>
      )}
    </section>
  );

  return (
    <main ref={home} className="home" data-home-screen data-home-state={firstRun ? 'first-run' : 'returning'} data-keyscope="home" aria-labelledby="home-title">
      <div className="home-inner">
        <header className="home-head">
          <h1 id="home-title">AIDC Studio</h1>
          <p className="home-tagline">{t('shell.home.tagline')}</p>
        </header>
        <div className="home-main">
          {!online && (
            <div className="home-banner" id="home-offline" role="status" data-home-offline>
              <Icon name="warning" size={16} />
              <p>{t('shell.home.offline')}</p>
            </div>
          )}
          {linkedProjectMissing && (
            <div className="home-empty home-alert" role="alert">
              {/* The cause depends on connectivity: only a reachable server can say the project is gone. */}
              <p>{t('shell.loading.linkUnavailable')} {t(online ? 'shell.loading.linkMissing' : 'shell.loading.linkOffline')}</p>
              <span className="home-alert-actions">
                {online && <button type="button" className="btn sm" onClick={() => { void useApp.getState().refreshTrash(); openDialog({ kind: 'trash' }); }}>{t('shell.home.trash')}</button>}
                <button type="button" className="btn sm ghost" onClick={pickFile}>{t('shell.home.openFile')}</button>
              </span>
            </div>
          )}

          {firstRun ? (
            <>
              {startSection}
              {online && <p className="home-empty home-first-run">{t('shell.home.firstRunHint')}</p>}
            </>
          ) : (
            <>
              {recentSection}
              {startSection}
            </>
          )}

          <footer className="home-links">
            <button type="button" className="btn ghost" onClick={() => openDialog({ kind: 'browser' })}><Icon name="copy" size={15} />{t('shell.home.browser')}</button>
            {online && <button type="button" className="btn ghost" onClick={() => { void useApp.getState().refreshTrash(); openDialog({ kind: 'trash' }); }}><Icon name="trash" size={15} />{t('shell.home.trash')}</button>}
            <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={(e) => { const file = e.target.files?.[0]; if (file) openDialog({ kind: 'import', file }); e.target.value = ''; }} />
          </footer>
        </div>
        {(firstRun || selected) && <HomeHallPlan target={selected ?? null} inBrowser={!!selected && browserIds.has(selected.id)} fallback={open} />}
      </div>
    </main>
  );
}
