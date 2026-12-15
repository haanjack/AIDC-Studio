import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useApp, type PageId, type NavigationMode } from './store/appStore.ts';
import { useWorkspaceReview } from './app/workspaceReview.ts';
import { useRackDeviceFocus } from './app/resourceNav.ts';
import { Icon, type IconName } from './ui/icons.tsx';
import { OverviewPanel } from './panels/OverviewPanel.tsx';
import { SitePanel } from './panels/SitePanel.tsx';
import { LayoutPanel } from './panels/LayoutPanel.tsx';
import { PowerPanel } from './panels/PowerPanel.tsx';
import { CoolingPanel } from './panels/CoolingPanel.tsx';
import { NetworkPanel } from './panels/NetworkPanel.tsx';
import { WorkloadPanel } from './panels/WorkloadPanel.tsx';
import {ScalableUnitWorkspace} from './panels/ScalableUnitWorkspace.tsx';
import {SimulationWorkspace} from './panels/SimulationWorkspace.tsx';
import { DesignComparison } from './panels/DesignComparison.tsx';
import {ReportsWorkspace} from './panels/ReportsWorkspace.tsx';
import { SchedulePanel } from './panels/SchedulePanel.tsx';
import { DocsPanel } from './panels/DocsPanel.tsx';
import { CatalogPanel } from './panels/CatalogPanel.tsx';
import { DrawingsPanel } from './panels/DrawingsPanel.tsx';
import { HelpButton, HelpDrawer } from './ui/HelpDrawer.tsx';
// v2 2차 contract slots (render nothing until T5 / T8 fill them)
import { PanelCollapseButton, PanelCollapseHandle } from './ui/PanelCollapse.tsx';
import { SettingsButton, SettingsDialog } from './ui/SettingsDialog.tsx';
import { matchesShortcut, shortcutBlocked, shortcutLabel, useShortcuts } from './app/shortcuts.ts';
import { useSettings } from './app/settings.ts';
import { AssistantButton, AssistantDrawer } from './ui/AssistantDrawer.tsx';
// T8: UI i18n (namespace 'shell') + collaboration topbar (lock badge · versions · copy link)
import { applyDocumentLanguage, useT } from './i18n/index.ts';
import { CollabBadge, CollabMenuItems, CollabOverlays, ReadOnlyBanner, ReadOnlyFieldset, useReadOnly } from './ui/Collab.tsx';
import { parseDeepLink, startCollab } from './app/collab.ts';
import { HallDialogs, HallTabs } from './ui/HallMenu.tsx';
// v2-2 project management: project dropdown (<New…> · [Delete] · Recently deleted…) + dialogs
import { ProjectDialogs, ProjectMenuItems, ProjectTopbar, useProjectDialog } from './ui/ProjectMenu.tsx';
import { apiErrorInfo } from './app/projectMenu.ts';
import { useModal } from './ui/useModal.ts';
import { HomeScreen } from './ui/HomeScreen.tsx';
// r4 contract: the viewport panes (3D today; Plan · Section · Elevation · Split next) and their toolbar live in apps/web/src/viewport
import { ViewportPanes } from './viewport/ViewportPanes.tsx';
import { ViewportToolbar } from './viewport/ViewportToolbar.tsx';
import { AnalysisWindow } from './viewport/AnalysisWindow.tsx';
import { warmSurfaceMaps } from './viewer/assets/surfaceMapsWarmup.ts';
import { fmtNum } from './app/format.ts';

/** r4: 'scroll' = the panel body scrolls (today); 'fill' = the page lays out its own full-height columns (Drawings, stream D). */
type PageBodyMode = 'scroll' | 'fill';

// label/title/sub are i18n keys (apps/web/src/i18n/locales/*/shell.ts)
const PAGES: { id: PageId; label: string; icon: IconName; title: string; sub: string; bodyMode: PageBodyMode; render: () => ReactNode }[] = (
  [
    ['overview', () => <OverviewPanel />], ['architecture', () => <ScalableUnitWorkspace />], ['site', () => <SitePanel />],
    ['layout', () => <LayoutPanel />], ['workload', () => <WorkloadPanel />], ['power', () => <PowerPanel />], ['network', () => <NetworkPanel />], ['cooling', () => <CoolingPanel />],
    ['simulation', () => <SimulationWorkspace />], ['comparison', () => <DesignComparison />], ['cost', () => <ReportsWorkspace />], ['schedule', () => <SchedulePanel />], ['drawings', () => <DrawingsPanel />], ['docs', () => <DocsPanel />],
    ['catalog', () => <CatalogPanel />],
  ] as [PageId, () => ReactNode][]
).map(([id, render]) => ({ id, label: `shell.nav.${id}`, icon: (id==='simulation'?'workload':id) as IconName, title: `shell.page.${id}.title`, sub: `shell.page.${id}.sub`, bodyMode: (id === 'drawings' ? 'fill' : 'scroll') as PageBodyMode, render }));

const PAGE_ORDER = PAGES.map(({ id }) => id);
const NAV_WIDTH: Record<NavigationMode, number> = { detailed: 208, compact: 88 };
const NARROW_NAV_LABELS: PageId[] = ['architecture', 'site', 'power', 'network', 'cooling', 'comparison', 'cost', 'docs', 'catalog'];
const NAV_GROUPS: Partial<Record<PageId, string>> = { overview: 'overview', architecture: 'configuration', simulation: 'simulation', cost: 'results', catalog: 'library' };
const PANEL_SCOPE: Partial<Record<PageId, 'site' | 'hall' | 'draft' | 'mixed' | 'comparison'>> = { site: 'site', layout: 'hall', architecture: 'draft', cooling: 'mixed', comparison: 'comparison' };

// Remember panel width and 2D visibility per page.
const PANEL_W_KEY = (p: PageId) => `aidc:panelW:${p}`;
const PANEL_WIDE_KEY = (p: PageId) => `aidc:panelWide:${p}`;
function readPanelLocal(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writePanelLocal(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage blocked: defaults next time */
  }
}
function readPanelWidth(p: PageId): number | null {
  const n = Number(readPanelLocal(PANEL_W_KEY(p)));
  return Number.isFinite(n) && n >= 380 ? n : null;
}
/** QA r4 panel: the Drawings list sits left of the sheet from 960 px of panel content (`drawings/model.ts layoutForWidth`). Its
 *  non-wide default is wide enough for two columns when the 2D view keeps ≥ 380 px; otherwise use 600 px. */
const DRAWINGS_TWO_COL_PANEL_W = 964;
function defaultPanelWidth(p: PageId, navigationWidth: number): number {
  if (p !== 'drawings' || typeof window === 'undefined') return 600;
  const room = window.innerWidth - navigationWidth - DRAWINGS_TWO_COL_PANEL_W;
  return room >= 380 && DRAWINGS_TWO_COL_PANEL_W <= window.innerWidth * 0.7 ? DRAWINGS_TWO_COL_PANEL_W : 600;
}
function readPanelWide(p: PageId): boolean | null {
  const v = readPanelLocal(PANEL_WIDE_KEY(p));
  return v === '1' ? true : v === '0' ? false : null;
}

export function App() {
  const s = useApp(useShallow((st) => ({
    project: st.project,
    hallId: st.hallId,
    page: st.page,
    panelWide: st.panelWide,
    panelCollapsed: st.panelCollapsed,
    analysis3dOpen: st.analysis3dOpen,
    analysis: st.analysis,
    analysisPending: st.analysisPending,
    analysisError: st.analysisError,
    toast: st.toast,
    theme: st.theme,
    uiLocale: st.uiLocale,
    navigationMode: st.navigationMode,
    bootStatus: st.bootStatus,
    atHome: st.atHome,
    workspaceOpened: st.workspaceOpened,
    projectLoading: st.projectLoading,
    saveStatus: st.saveStatus,
    saveOriginPendingCreation: st.saveOrigin.pendingCreation,
    dirty: st.dirty,
    savedAt: st.savedAt,
    serverOnline: st.serverOnline,
    projectAdmin: st.projectAdmin,
    dataDirSettings: st.dataDirSettings,
    browserProjects: st.browserProjects,
    trashCount: st.trash.length,
    canUndo: st.past.length > 0,
    canRedo: st.future.length > 0,
    init: st.init,
    setPage: st.setPage,
    setPanelWide: st.setPanelWide,
    setPanelCollapsed: st.setPanelCollapsed,
    setHome: st.setHome,
    save: st.save,
    undo: st.undo,
    redo: st.redo,
    runAnalysis: st.runAnalysis,
  })));
  const t = useT();
  const readOnly = useReadOnly();
  const bindings = useShortcuts((state) => state.overrides);
  const [actionsOpen, setActionsOpen] = useState(false);
  const moreActions = useRef<HTMLButtonElement>(null);
  const actionsPanel = useRef<HTMLDivElement>(null);
  const [resetConfirm, setResetConfirm] = useState(false);
  const [savePulse, setSavePulse] = useState(false);
  useEffect(() => {
    if (!savePulse) return;
    const id = setTimeout(() => setSavePulse(false), 1000);
    return () => clearTimeout(id);
  }, [savePulse]);
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width:600px)').matches);
  useEffect(() => {
    const media = window.matchMedia('(max-width:600px)');
    const change = () => setNarrow(media.matches);
    media.addEventListener('change', change);
    return () => media.removeEventListener('change', change);
  }, []);
  useEffect(() => {
    if (!actionsOpen) return;
    const outside = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!moreActions.current?.contains(target) && !actionsPanel.current?.contains(target)) setActionsOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setActionsOpen(false);
      moreActions.current?.focus();
    };
    const compactHeader = window.matchMedia('(max-width:1150px)');
    const resize = () => { if (!compactHeader.matches) setActionsOpen(false); };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', escape, true);
    compactHeader.addEventListener('change', resize);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', escape, true);
      compactHeader.removeEventListener('change', resize);
    };
  }, [actionsOpen]);
  const {
    project, hallId, page, panelWide, analysis3dOpen, analysis, toast, theme,
  } = s;
  const navigationWidth = narrow ? 64 : NAV_WIDTH[s.navigationMode];
  const navigationWidthRef = useRef(navigationWidth);
  navigationWidthRef.current = navigationWidth;
  const [panelWidths, setPanelWidths] = useState<Partial<Record<PageId, number>>>({});
  const panelWidth = panelWidths[page] ?? readPanelWidth(page) ?? defaultPanelWidth(page, navigationWidth);
  const pageRef = useRef(page);
  pageRef.current = page;
  const lastWidth = useRef(0);
  const dragging = useRef(false);
  const current = PAGES.find((p) => p.id === page) ?? PAGES[0];
  const comparingDesigns = page === 'comparison';
  const review = useWorkspaceReview(project.id, page, s.bootStatus === 'ready' && !s.atHome && !s.projectLoading, PAGE_ORDER);
  const goToWorkspace = (destination: PageId, focusHeading = false) => {
    s.setPage(destination);
    if (narrow) s.setPanelCollapsed(false);
    const savedWide = readPanelWide(destination);
    if (savedWide !== null) s.setPanelWide(savedWide);
    if (focusHeading) requestAnimationFrame(() => document.querySelector<HTMLElement>('.panel-head h2')?.focus({ preventScroll: true }));
  };

  const activeHallIndex = Math.max(0, project.halls.findIndex((hall) => hall.id === hallId));

  useEffect(() => { useApp.getState().view2d.set({ theme: theme === 'dark' ? 'dark' : 'paper' }); }, [theme]);

  useEffect(() => {
    const link = parseDeepLink();
    // the collab hooks (secret prompt, read-only guard, save-conflict handler) must exist before init() fires its first API calls
    startCollab();
    void s.init(link.projectId, link.invalidProjectId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The 3D view's surface maps are made in the background before the view opens (surfaceMapsWarmup.ts): made by the view
  // itself when it first drew with them, they held the page for up to a second a kind.
  useEffect(() => {
    const start = () => { void warmSurfaceMaps(); };
    const handle = typeof window.requestIdleCallback === 'function' ? window.requestIdleCallback(start) : window.setTimeout(start, 1500);
    return () => { if (typeof window.cancelIdleCallback === 'function') window.cancelIdleCallback(handle); else window.clearTimeout(handle); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shortcutBlocked(e) || useSettings.getState().open) return;
      const st = useApp.getState();
      if (st.bootStatus !== 'ready' || st.projectLoading) return;
      if (matchesShortcut('settings', e)) {
        e.preventDefault();
        useSettings.getState().show();
        return;
      }
      if (st.atHome) return;
      const deviceFocus = useRackDeviceFocus.getState();
      const internalSelection = !!deviceFocus.key && deviceFocus.projectId === st.project.id
        && st.selection.length === 1 && st.selection[0] === deviceFocus.rackId;
      const walking = st.analysis3dOpen && st.cameraMode === 'fly';
      if (matchesShortcut('undo', e)) {
        e.preventDefault();
        st.undo();
      } else if (matchesShortcut('redo', e)) {
        e.preventDefault();
        st.redo();
      } else if (matchesShortcut('save', e)) {
        e.preventDefault();
        void st.save('manual');
      } else if (e.key === 'Escape' && !st.analysis3dOpen) {
        st.select(null);
        st.setEditMode(false);
      } else if (matchesShortcut('delete', e) && !internalSelection && st.selection.length && st.page === 'layout') {
        e.preventDefault();
        const ids = st.selection;
        st.update((d) => { d.equipment = d.equipment.filter((x) => !ids.includes(x.id)); });
        st.select(null);
      } else if (matchesShortcut('rotate', e) && !walking && !internalSelection && st.selection.length && st.editMode) {
        e.preventDefault();
        const ids = st.selection;
        st.update((d) => { d.equipment.filter((x) => ids.includes(x.id)).forEach((x) => { x.rotationDeg = ((x.rotationDeg + 90) % 360) as 0 | 90 | 180 | 270; }); });
      } else if (matchesShortcut('focus', e) && !walking && st.selection.length === 1) {
        e.preventDefault();
        if (st.viewerApi) st.viewerApi.focusEquipment(st.selection[0]);
        else if (!st.panelWide || st.panelCollapsed) st.view2d.requestFrame({ space: st.view2d.mode, hallId: st.hallId, rect: null, selection: true });
        else st.openAnalysis3D({ focus: { equipmentId: st.selection[0] } });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const move = (e: PointerEvent) => {
      if (!dragging.current) return;
      const w = Math.round(Math.max(380, Math.min(window.innerWidth * 0.7, e.clientX - navigationWidthRef.current)));
      lastWidth.current = w;
      setPanelWidths((m) => ({ ...m, [pageRef.current]: w }));
    };
    const up = () => {
      if (!dragging.current) return;
      dragging.current = false;
      delete document.body.dataset.panelResizing;
      if (lastWidth.current) writePanelLocal(PANEL_W_KEY(pageRef.current), String(lastWidth.current));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); };
  }, []);

  // A saved 2D visibility choice takes precedence over the page default.
  useLayoutEffect(() => {
    const w = readPanelWide(page);
    if (w !== null && w !== useApp.getState().panelWide) useApp.getState().setPanelWide(w);
  }, [page]);

  // Keep browser-native controls and the CSS variable palette in sync before the page paints.
  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
    applyDocumentLanguage(s.uiLocale);
  }, [theme, s.uiLocale]);

  // Leaving home for a workspace takes focus with the view, so the keyboard continues from the workspace instead of the page top.
  const workspace = useRef<HTMLDivElement>(null);
  const wasHome = useRef(s.atHome);
  useLayoutEffect(() => {
    if (wasHome.current && !s.atHome) workspace.current?.focus();
    wasHome.current = s.atHome;
  }, [s.atHome]);

  const summary = s.projectLoading ? undefined : analysis?.summary;
  const saveLabel = s.saveStatus === 'browser' ? 'savedLocal' : s.saveStatus === 'failed' ? 'saveFailed'
    : s.dirty ? 'savePending' : s.savedAt ? 'saved' : s.serverOnline ? 'server' : 'local';
  const saveTone = s.saveStatus === 'failed' ? 'bad' : s.dirty || !s.serverOnline ? 'warn' : 'good';
  const pillLabel = s.atHome ? (s.serverOnline ? 'homeConnected' : 'local') : saveLabel;
  const browserCopyOpen = s.browserProjects.some((p) => p.id === (s.projectLoading?.id ?? s.project.id));
  const serverOnline = s.serverOnline;
  const projectAdmin = s.projectAdmin;
  const dataDirSettings = s.dataDirSettings;
  const openDialog = useProjectDialog((s2) => s2.open);
  const analysisInfo = s.analysisError ? apiErrorInfo(s.analysisError) : null;
  const designPueLabel = summary ? t('shell.topbar.designPue', {
    value: analysis?.cooling.dryChwTemperatureLimit ? t('energy.pueUnavailable') : summary.pue.toFixed(2),
  }) : '';
  const kpiText = summary ? `${fmtNum(summary.gpus)} GPU · ${summary.itMW.toFixed(1)} MW IT · ${designPueLabel}` : '';

  if (s.bootStatus !== 'ready') return <div className="startup-status" role="status"><strong>AIDC Studio</strong><p>{t('shell.loading.startup')}</p></div>;

  // The brand is a control only when it leads somewhere: back to the loaded workspace from home, or to home from a workspace.
  const brandLabel = s.atHome ? t('shell.topbar.backToWork', { name: s.project.name }) : t('shell.topbar.home');

  return (
    <div className="app" data-navigation={s.navigationMode} style={{ '--navigation-width': `${navigationWidth}px` } as CSSProperties}>
      <header className="topbar" data-home={s.atHome ? '' : undefined} data-readonly={readOnly ? '' : undefined}>
        {/* On a first visit only the built-in default sits under the home screen, so the brand is not a control there. */}
        {s.atHome && !s.workspaceOpened
          ? <div className="brand" aria-current="page"><div className="brand-mark" aria-hidden="true">AI</div>AIDC Studio <small>{t('shell.topbar.brandSub')}</small></div>
          : <button type="button" className="brand" aria-label={brandLabel} title={brandLabel} onClick={() => s.setHome(!s.atHome)}>
            <div className="brand-mark" aria-hidden="true">AI</div>AIDC Studio <small>{t('shell.topbar.brandSub')}</small>
          </button>}
        <ProjectTopbar />
        <span className={`pill topbar-save-status ${saveTone}${savePulse ? ' save-ack' : ''}`} role="status" data-save-status={saveLabel}
          title={s.serverOnline ? t('shell.topbar.serverConnected') : t('shell.topbar.offlineMode')}>
          <span className="dot" />{t(`shell.topbar.${pillLabel}`)}
        </span>
        <button type="button" className="btn sm topbar-save" data-project-save onClick={() => { void s.save('manual'); setSavePulse(true); }}
          disabled={s.projectLoading !== null || (readOnly && !s.saveOriginPendingCreation)} aria-label={t('settings.action.save')}
          title={`${t('settings.action.save')} (${shortcutLabel('save', bindings)})`}><Icon name="save" size={14} /></button>
        <button type="button" className="btn ghost sm topbar-undo" data-menu-undo aria-label={t('settings.action.undo')} aria-disabled={readOnly || !s.canUndo} title={`${t('settings.action.undo')} (${shortcutLabel('undo', bindings)})`} onClick={() => { if (!readOnly && s.canUndo) s.undo(); }}><Icon name="undo" size={15} /></button>
        <button type="button" className="btn ghost sm topbar-redo" data-menu-redo aria-label={t('settings.action.redo')} aria-disabled={readOnly || !s.canRedo} title={`${t('settings.action.redo')} (${shortcutLabel('redo', bindings)})`} onClick={() => { if (!readOnly && s.canRedo) s.redo(); }}><Icon name="redo" size={15} /></button>
        <span className="spacer" />
        {s.analysisPending && !s.projectLoading && <span className="pill" role="status">{t('shell.loading.analysis')}</span>}
        {s.analysisError && <button className="pill bad" title={analysisInfo?.suggestion ?? analysisInfo?.message} onClick={s.runAnalysis}><span className="dot" />{t('shell.loading.retry')}</button>}
        {summary && (
          <button className={`pill ${summary.errors ? 'bad' : summary.warnings ? 'warn' : 'good'}`} data-interactive data-open-design-review aria-haspopup="dialog"
            onClick={() => useProjectDialog.getState().open({ kind: 'validation', projectId: project.id })} title={t('overview.review.title')}>
            <span className="dot" />{summary.errors ? t('shell.topbar.errors', { n: summary.errors }) : ''}{summary.errors && summary.warnings ? ' · ' : ''}{summary.warnings ? t('shell.topbar.warnings', { n: summary.warnings }) : ''}{!summary.errors && !summary.warnings ? t('shell.topbar.validated') : ''}
            <Icon name="chevron" size={12} />
          </button>
        )}
        {summary && <span className="pill kpi-pill" title={kpiText}><span className="dot" style={{ background: 'var(--accent)' }} /><span className="kpi-gpus">{fmtNum(summary.gpus)} GPU · </span><span className="kpi-mw">{summary.itMW.toFixed(1)} MW IT · </span>{designPueLabel}</span>}
        <CollabBadge />
        <button type="button" className="btn ghost sm topbar-more" ref={moreActions} onClick={() => setActionsOpen(open => !open)}
          aria-expanded={actionsOpen} aria-controls="project-actions" aria-label={t('shell.topbar.more')} title={t('shell.topbar.more')}>
          <Icon name="more" size={18} />
          {summary && (summary.errors || summary.warnings) ? <span className="menu-alert-dot" data-alert={summary.errors ? 'bad' : 'warn'} /> : null}
        </button>
        <div id="project-actions" className="topbar-secondary" ref={actionsPanel} data-open={actionsOpen ? '' : undefined}
          onClick={event => {
            if (actionsOpen && (event.target as Element).closest('button, a')) {
              setActionsOpen(false);
              moreActions.current?.focus();
            }
          }}>
        <span className="panel-label" data-panel-label="project">{t('shell.topbar.menuProject')}</span>
        {serverOnline && projectAdmin && <button className="btn ghost sm" data-menu-new onClick={() => { setActionsOpen(false); openDialog({ kind: 'new' }); }}><Icon name="plus" size={14} />{t('project.menu.new')}</button>}
        {serverOnline && projectAdmin && !s.projectLoading && !s.atHome && <button className="btn ghost sm" data-menu-save-as onClick={() => { setActionsOpen(false); openDialog({ kind: 'saveAs' }); }}><Icon name="saveAs" size={14} />{t('project.menu.saveAs')}</button>}
        {serverOnline && projectAdmin && !s.atHome && <button className="btn ghost sm danger panel-danger-row" data-menu-delete disabled={browserCopyOpen} title={browserCopyOpen ? t('project.browserCopy') : t('project.option.deleteTitle')} onClick={() => { setActionsOpen(false); openDialog({ kind: 'delete' }); }}>{t('project.menu.delete')}</button>}
        {serverOnline && projectAdmin && s.trashCount > 0 && <button className="btn ghost sm" data-menu-trash onClick={() => { setActionsOpen(false); void useApp.getState().refreshTrash(); openDialog({ kind: 'trash' }); }}>{t('project.option.trash', { n: s.trashCount })}</button>}
        {serverOnline && dataDirSettings && <button className="btn ghost sm" data-menu-storage onClick={() => { setActionsOpen(false); openDialog({ kind: 'storage' }); }}>{t('project.option.storage')}</button>}
        <button className="btn ghost sm" data-menu-browser onClick={() => { setActionsOpen(false); openDialog({ kind: 'browser' }); }}>{t('project.browser.title')}</button>
        <span className="panel-label" data-panel-label="collab">{t('shell.topbar.menuCollab')}</span>
        <CollabMenuItems />
        <span className="panel-label" data-panel-label="app">{t('shell.topbar.menuApp')}</span>
        <SettingsButton />
        <AssistantButton />
        <HelpButton />
        {!s.atHome && <button className="btn ghost sm danger panel-danger-row" data-menu-reset data-compact-label={t('shell.topbar.resetLabel')} aria-label={t('shell.topbar.resetLabel')} title={t('shell.topbar.reset')} disabled={readOnly} onClick={() => setResetConfirm(true)}><Icon name="refresh" size={15} /></button>}
        </div>
      </header>

      <ProjectLoadingNotice />
      {s.atHome ? <HomeScreen /> : (
      <div ref={workspace} className={`main ${comparingDesigns || (panelWide && !s.panelCollapsed) ? 'wide' : ''} ${!comparingDesigns && s.panelCollapsed ? 'collapsed' : ''}`} tabIndex={-1} role="main">
        {!comparingDesigns && <PanelCollapseHandle />}
        <nav className="nav" aria-label={t('shell.nav.aria')}>
          {PAGES.map((p) => <Fragment key={p.id}>
            {NAV_GROUPS[p.id] && <div className="nav-group" data-nav-group={NAV_GROUPS[p.id]}>{t(`shell.nav.group.${NAV_GROUPS[p.id]}`)}</div>}
            <button data-nav-page={p.id} className={page === p.id ? 'active' : ''} aria-current={page === p.id ? 'page' : undefined}
              aria-label={t(p.label)} aria-describedby={`nav-hint-${p.id} nav-review-${p.id}`}
              data-review-state={review.pages[p.id]}
              onClick={() => goToWorkspace(p.id)}
              title={`${t(p.label)} — ${t(`shell.nav.hint.${p.id}`)} · ${t(`shell.journey.${review.pages[p.id] ?? 'unopened'}`)}`}>
              <Icon name={p.icon} size={22} />
              <span className="workspace-review-mark" aria-hidden="true">{review.pages[p.id] === 'reviewed' && <Icon name="check" size={13} />}</span>
              <span id={`nav-review-${p.id}`} hidden>{t(`shell.journey.${review.pages[p.id] ?? 'unopened'}`)}</span>
              <span className="nav-copy"><span className="nav-label">{t(narrow && NARROW_NAV_LABELS.includes(p.id) ? `shell.nav.short.${p.id}` : p.label)}</span><span className="nav-hint" id={`nav-hint-${p.id}`}>{t(`shell.nav.hint.${p.id}`)}</span></span>
            </button>
          </Fragment>)}
        </nav>

        <HallTabs />
        <div className="hall-workspace-content" id="hall-workspace-content" role="tabpanel" aria-labelledby={`hall-tab-${activeHallIndex}`}>
          <section className="panel" style={panelWide || comparingDesigns ? undefined : { width: panelWidth }}>
            <div className="panel-head" data-assistant-region={`page-${page}`}>
              <div style={{ minWidth: 0 }}>
                <h1 className="visually-hidden">AIDC Studio: {project.name}</h1>
                <h2 tabIndex={-1}>{t(current.title)}</h2>
                {!comparingDesigns && page !== 'overview' && <div className="sub">{t(current.sub)}</div>}
                {page !== 'overview' && <div className="panel-scope">{t(`shell.scope.${PANEL_SCOPE[page] ?? 'project'}`, { name: project.halls[activeHallIndex]?.name ?? '' })}</div>}
              </div>
              <span className="spacer" style={{ flex: 1 }} />
              {!comparingDesigns && <>{(!narrow || page !== 'overview') && <PanelCollapseButton />}
              <button className="btn ghost sm" onClick={() => { if (narrow) { s.setPanelCollapsed(true); return; } writePanelLocal(PANEL_WIDE_KEY(page), panelWide ? '0' : '1'); s.setPanelWide(!panelWide); }} title={t(narrow || panelWide ? 'shell.panel.show2d' : 'shell.panel.hide2d')}>
                <Icon name={narrow || panelWide ? 'layout' : 'expand'} size={15} />{t(narrow || panelWide ? 'shell.panel.show2d' : 'shell.panel.hide2d')}
              </button></>}
            </div>
            <nav className="workspace-journey" aria-label={t('shell.journey.label')}>
              <details key={`${project.id}/${page}`} className="workspace-journey-menu" onKeyDown={event => {
                if (event.key !== 'Escape' || !event.currentTarget.open) return;
                event.preventDefault();
                event.stopPropagation();
                event.currentTarget.open = false;
                event.currentTarget.querySelector('summary')?.focus();
              }}>
                <summary className="workspace-journey-status">
                  <span role="status">{t('shell.journey.position', { n: review.position, total: PAGES.length })} · {t('shell.journey.count', { n: review.reviewed, total: PAGES.length })}</span>
                </summary>
                <ol aria-label={t('shell.journey.label')}>
                  {PAGES.map(item => <li key={item.id}>
                    <button type="button" aria-current={item.id === page ? 'step' : undefined} onClick={event => {
                      const menu = event.currentTarget.closest('details');
                      if (menu) menu.open = false;
                      goToWorkspace(item.id, true);
                    }}>
                      <span>{t(item.label)}</span>
                      <span className="workspace-journey-page-state">{t(`shell.journey.${review.pages[item.id] ?? 'unopened'}`)}</span>
                    </button>
                  </li>)}
                </ol>
              </details>
              <div className="workspace-journey-actions">
                <button type="button" className="btn ghost sm" aria-pressed={review.pages[page] === 'reviewed'} onClick={review.toggleReviewed}>
                  {review.pages[page] === 'reviewed' && <Icon name="check" size={14} />}
                  {t('shell.journey.mark')}
                </button>
                {review.resume && review.resume !== review.next && <button type="button" className="btn ghost sm" onClick={() => goToWorkspace(review.resume!, true)}>
                  {t('shell.journey.resume', { name: t(`shell.nav.${review.resume}`) })}
                </button>}
                {review.next && <button type="button" className="btn sm" onClick={() => goToWorkspace(review.next!, true)}>
                  {t('shell.journey.next', { name: t(`shell.nav.${review.next}`) })}
                </button>}
              </div>
            </nav>
            {/* polish v2 2차: read-only while another holder has the edit lock — navigation, view toggles, downloads and the assistant stay usable */}
            <div key={page} className="panel-body" data-fill={current.bodyMode === 'fill' ? '' : undefined}>
              <ReadOnlyBanner />
              <ReadOnlyFieldset readOnly={readOnly && page !== 'drawings'}>{current.render()}</ReadOnlyFieldset>
            </div>
            {!comparingDesigns && <div
              className="panel-resize"
              onPointerDown={(e) => {
                if (e.button !== 0) return;
                // no text selection while dragging (QA halls-ipmap O5): preventDefault + body[data-panel-resizing] user-select none
                e.preventDefault();
                window.getSelection()?.removeAllRanges();
                dragging.current = true;
                lastWidth.current = 0;
                document.body.dataset.panelResizing = '';
              }}
            />}
          </section>

          {!comparingDesigns && !analysis3dOpen && (!panelWide || s.panelCollapsed) && (
            <section className="viewport" data-workspace-plan>
              <ViewportPanes field={null} fieldAnchor={undefined} />
              <ViewportToolbar />
            </section>
          )}
        </div>
      </div>
      )}

      <HelpDrawer page={page} />
      <AssistantDrawer />
      <CollabOverlays />
      <HallDialogs />
      <ProjectDialogs />
      {resetConfirm && <ResetConfirmDialog name={project.name} onClose={() => setResetConfirm(false)} />}
      <SettingsDialog />
      {analysis3dOpen && <AnalysisWindow />}

      {toast && !analysis3dOpen && (
        <div className={`toast ${toast.kind}`} role="status">
          <Icon name={toast.kind === 'error' ? 'error' : toast.kind === 'ok' ? 'check' : 'info'} />
          {toast.text}
        </div>
      )}
    </div>
  );
}

/** A project that takes a while to open says how long it has taken and can be called off; what was open stays. */
/** Reset confirm in the app's own modal (F11) — the topbar button opens it, Undo can bring the hall back. */
function ResetConfirmDialog({ name, onClose }: { name: string; onClose: () => void }) {
  const t = useT();
  const resetDialogRef = useRef<HTMLFormElement>(null);
  useModal(resetDialogRef, onClose);
  const resetProjectToTemplate = useApp((s) => s.resetProjectToTemplate);
  return (
    <div className="modal-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form className="modal" role="alertdialog" aria-label={t('shell.topbar.resetLabel')} style={{ width: 440 }} ref={resetDialogRef}
        onSubmit={(e) => { e.preventDefault(); onClose(); void resetProjectToTemplate('reference'); }}>
        <h2>{t('shell.topbar.resetLabel')}</h2>
        <div className="hint">{t('shell.topbar.resetConfirm', { name })}</div>
        <div className="row" style={{ gap: 6 }}>
          <span className="grow" />
          <button type="button" className="btn sm" data-autofocus onClick={onClose}>{t('halls.cancel')}</button>
          <button type="submit" className="btn sm danger" data-reset-confirm>{t('shell.topbar.resetLabel')}</button>
        </div>
      </form>
    </div>
  );
}

function ProjectLoadingNotice() {
  const t = useT();
  const loading = useApp((s) => s.projectLoading);
  const cancelProjectOpen = useApp((s) => s.cancelProjectOpen);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    if (!loading) {
      setSeconds(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 250);
    return () => window.clearInterval(timer);
  }, [loading]);
  if (!loading) return null;
  return (
    <div className="project-loading" data-project-loading>
      {/* The status region holds only the announcement; the seconds tick outside it so they are not read out every second. */}
      <div role="status"><strong>{t('shell.loading.project', { name: loading.name })}</strong><span>{t('shell.loading.wait')}</span></div>
      <span className="project-loading-elapsed" data-project-loading-seconds={seconds}>{seconds >= 2 ? t('shell.loading.elapsed', { s: seconds }) : ''}</span>
      <button type="button" className="btn sm" data-project-loading-cancel onClick={cancelProjectOpen}>{t('shell.loading.cancel')}</button>
    </div>
  );
}
