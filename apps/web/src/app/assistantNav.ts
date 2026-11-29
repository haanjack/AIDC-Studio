import { HELP_PAGE_IDS, SCREEN_GUIDES, isScreenGuideId, type ScreenGuideId } from '@aidc/core';
import { useApp, type PageId } from '../store/appStore.ts';
import { openCatalogSearch } from './catalogNav.ts';
import { useSettings } from './settings.ts';
import { openPowerStudy } from './simulationNav.ts';

interface ScreenTarget {
  page: PageId;
  labelKey: string;
  region?: string;
  open?: () => void;
  settings?: 'project';
  focus?: string;
}

const guides: Record<ScreenGuideId, Omit<ScreenTarget, 'page' | 'region'>> = {
  'output-language': { labelKey: 'settings.outputLanguage', settings: 'project', focus: 'select:not(:disabled)' },
  'catalog-search': { labelKey: 'catalog.filter.searchLabel', open: openCatalogSearch, focus: 'input[type="search"]:not(:disabled)' },
  'power-failure': { labelKey: 'workflow.sim.circuit', open: () => openPowerStudy('circuit') },
  'maintenance-rehearsal': { labelKey: 'maintenance.title', open: () => openPowerStudy('maintenance') },
};

const analysisPages = new Map<string, PageId>([
  ['summary', 'overview'], ['issues', 'overview'], ['power', 'power'], ['cooling', 'cooling'],
  ['network', 'network'], ['workload', 'workload'], ['schedule', 'schedule'],
]);

export function citationPage(citation: string): PageId | undefined {
  const [kind, id, extra] = citation.split(':');
  if (!id || extra !== undefined) return;
  if (kind === 'analysis') return analysisPages.get(id);
  if (kind === 'help' && isScreenGuideId(id)) return SCREEN_GUIDES[id].page;
  if ((kind === 'help' || kind === 'page') && HELP_PAGE_IDS.includes(id as PageId)) return id as PageId;
}

/** Map validated citation IDs to app-owned routes and regions. */
export function assistantScreenTargets(citations: readonly string[]): ScreenTarget[] {
  const targets: ScreenTarget[] = [];
  for (const citation of citations) {
    const page = citationPage(citation);
    if (!page) continue;
    const id = citation.slice(5);
    if (citation.startsWith('help:') && isScreenGuideId(id)) {
      targets.push({ page, region: id, ...guides[id] });
    } else if (citation === 'analysis:summary') {
      targets.push({ page, region: 'design-metrics', labelKey: 'shell.assistant.metrics' });
    } else if (citation === 'analysis:power') {
      targets.push({ page, region: 'power-load', labelKey: 'power.load.title' });
    } else {
      targets.push({ page, labelKey: `shell.nav.${page}` });
    }
  }

  const precisePages = new Set(targets.filter(target => target.region).map(target => target.page));
  const visible = targets.filter(target => target.region || !precisePages.has(target.page));
  return [...new Map(visible.map(target => [target.region ?? target.page, target])).values()];
}

const TARGET_WAIT_MS = 1_200;
const HIGHLIGHT_MS = 6_000;
let clearActiveHighlight: (() => void) | undefined;

export function revealAssistantTarget(target: ScreenTarget): void {
  const app = useApp.getState();
  if (app.atHome || app.projectLoading) return;
  const projectId = app.project.id;
  clearActiveHighlight?.();
  app.setAssistantOpen(false);
  if (target.settings) {
    useSettings.getState().show(target.settings);
  } else {
    app.setPanelCollapsed(false);
    if (target.open) target.open();
    else app.setPage(target.page);
  }

  const inScope = () => {
    const state = useApp.getState();
    if (state.project.id !== projectId || state.projectLoading || state.atHome || state.assistantOpen) return false;
    const settings = useSettings.getState();
    return target.settings ? settings.open && settings.tab === target.settings : state.page === target.page && !state.panelCollapsed && !settings.open;
  };
  const unsubscribeApp = useApp.subscribe(() => { if (!inScope()) stop(); });
  const unsubscribeSettings = useSettings.subscribe(() => { if (!inScope()) stop(); });
  let frame = 0;
  let timer = 0;
  let element: HTMLElement | null = null;
  let temporaryTabStop = false;

  function stop() {
    cancelAnimationFrame(frame);
    window.clearTimeout(timer);
    unsubscribeApp();
    unsubscribeSettings();
    if (element) {
      delete element.dataset.assistantHighlight;
      if (temporaryTabStop) element.removeAttribute('tabindex');
    }
    if (clearActiveHighlight === stop) clearActiveHighlight = undefined;
  }

  const pageSelector = target.settings ? `[data-settings-content="${target.settings}"]` : `[data-assistant-region="page-${target.page}"]`;
  const selector = target.region ? `[data-assistant-region="${target.region}"]` : pageSelector;
  const deadline = performance.now() + TARGET_WAIT_MS;
  const visible = (query: string) => {
    const node = document.querySelector<HTMLElement>(query);
    return node?.getClientRects().length ? node : null;
  };
  function reveal() {
    if (!inScope()) return stop();
    element = visible(selector);
    if (!element && performance.now() < deadline) {
      frame = requestAnimationFrame(reveal);
      return;
    }
    element ??= visible(pageSelector);
    if (!element) return stop();
    element.dataset.assistantHighlight = '';
    element.scrollIntoView({ block: element.offsetHeight > window.innerHeight / 2 ? 'start' : 'center', inline: 'nearest' });
    const control = target.focus ? element.querySelector<HTMLElement>(target.focus) : null;
    if (!control && !element.hasAttribute('tabindex')) {
      element.tabIndex = -1;
      temporaryTabStop = true;
    }
    timer = window.setTimeout(stop, HIGHLIGHT_MS);
    (control ?? element).focus({ preventScroll: true });
  }

  clearActiveHighlight = stop;
  frame = requestAnimationFrame(reveal);
}
