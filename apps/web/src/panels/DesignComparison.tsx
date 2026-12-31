import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { normalizeLoadedProject, projectIdFor, type DesignComparisonResult, type DesignComparisonRun, type DesignComparisonSummary, type Hall, type Project } from '@aidc/core';
import webPkg from '../../package.json';
import { api } from '../app/api.ts';
import { readOfflineProject, readProjectDraft } from '../app/projectDrafts.ts';
import { collabApi, type StoredVersion } from '../app/collab.ts';
import { cancelDesignComparison, startDesignComparison, updateComparisonDraft, useDesignComparison, type DesignSelection } from '../app/designComparisons.ts';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { Icon } from '../ui/icons.tsx';
import { useReadOnly } from '../ui/Collab.tsx';
import type { DesignComparisonRequest } from '../workers/designComparison.worker.ts';
import { ComparisonPlan, comparisonHallView, type ComparisonFrame, type ComparisonHallView, type ComparisonPlanMode } from './ComparisonPlan.tsx';
import './designComparison.css';

type Slot = 'A' | 'B';

const metrics = [
  { key: 'outputTokensPerSec', refs: 'workload', digits: 0, unit: 'tok/s' },
  { key: 'meanItKW', refs: 'workload', digits: 2, unit: 'kW' },
  { key: 'energyPerMillionKWh', refs: 'workload', digits: 3, unit: 'kWh' },
  { key: 'tpotMs', refs: 'workload', digits: 2, unit: 'ms' },
  { key: 'servedRequestsPerSec', refs: 'workload', digits: 1, unit: 'req/s' },
  { key: 'ttftMs', refs: 'workload', digits: 0, unit: 'ms' },
  { key: 'facilityKW', refs: 'power', digits: 1, unit: 'kW' },
  { key: 'facilityLimitKW', refs: 'power', digits: 1, unit: 'kW' },
  { key: 'liquidMarginKW', refs: 'cooling', digits: 1, unit: 'kW' },
  { key: 'fiberM', refs: 'fiber', digits: 1, unit: 'm' },
  { key: 'fabricCostUSD', refs: 'fiber', digits: 0, unit: 'USD' },
] as const;
type Metric = typeof metrics[number];

const isBrowserSource = (source: string) => source.startsWith('d/') || source.startsWith('o/');
const isLiveSource = (source: string) => source.startsWith('p/') || isBrowserSource(source);

function useDesignSource(source: string, current: Project, online: boolean, refresh: number) {
  const currentId = current.id;
  type Resolved = { source: string; refresh: number; project?: Project; revision?: string };
  const [resolved, setResolved] = useState<Resolved>();
  const cached = useRef<Resolved>(undefined);
  useEffect(() => {
    if (!source || source === 'current' || (!online && !isBrowserSource(source))) return;
    const controller = new AbortController();
    const id = source.slice(2);
    const load = async () => {
      if (source.startsWith('d/')) {
        const draft = await readProjectDraft(id);
        return { project: draft?.project, revision: draft?.savedAttempt };
      }
      if (source.startsWith('o/')) return { project: await readOfflineProject(id) ?? undefined, revision: undefined };
      if (source.startsWith('v/')) return { project: await api.inspectProjectVersion(currentId, id, controller.signal), revision: id };
      const previous = cached.current?.source === source ? cached.current : undefined;
      const snapshot = await api.inspectComparisonSource(id, previous?.revision, controller.signal);
      return { project: snapshot.project ?? previous?.project, revision: snapshot.revision };
    };
    void load().then(({ project, revision }) => {
      if (controller.signal.aborted) return;
      const next = { source, refresh, revision, project: project && normalizeLoadedProject(project) };
      cached.current = next;
      setResolved(next);
    }).catch(() => {
      if (!controller.signal.aborted) setResolved({ source, refresh });
    });
    return () => controller.abort();
  }, [source, currentId, online, refresh]);
  if (source === 'current') return { project: current, status: 'ready' as const };
  if (!source) return { status: 'empty' as const };
  if (!online && !isBrowserSource(source)) return { status: 'offline' as const };
  if (resolved?.source !== source || resolved.refresh !== refresh) return { status: 'loading' as const };
  return resolved.project ? { project: resolved.project, revision: resolved.revision, status: 'ready' as const } : { status: 'failed' as const };
}

export function DesignComparison() {
  const active = useApp(state => state.project);
  return <ComparisonStudy key={active.id} active={active} />;
}

function ComparisonStudy({ active }: { active: Project }) {
  const { t, num, date } = useI18n();
  const activeHallId = useApp(state => state.hallId);
  const online = useApp(state => state.serverOnline);
  const loadingProject = useApp(state => !!state.projectLoading);
  const dirty = useApp(state => state.dirty);
  const projects = useApp(state => state.projects);
  const browserProjects = useApp(state => state.browserProjects);
  const benchmark = useApp(state => state.benchmarkBaseline);
  const benchmarkRevision = useApp(state => state.benchmarkRevision);
  const libraryVersion = useApp(state => state.libraryVersion);
  const readOnly = useReadOnly();
  const { draft, job } = useDesignComparison(active.id);
  const { a, b, scenario: scenarioChoice, workloadKey, rateOverride, outdoorOverride, recordId } = draft;
  const changeDraft = (patch: Parameters<typeof updateComparisonDraft>[1]) => updateComparisonDraft(active.id, patch);
  const [versions, setVersions] = useState<StoredVersion[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [sourceRefresh, setSourceRefresh] = useState<{ count: number; selection?: [string, string] }>({ count: 0 });
  const mode: ComparisonPlanMode = draft.mode ?? 'plan';
  const visible = draft.visibleSlot ?? 'A';
  const metric = metrics.find(row => row.key === (draft.metricKey ?? 'fiberM'))!;
  const [saveName, setSaveName] = useState('');
  const refreshFor = (source: string) => refresh + (isLiveSource(source) ? sourceRefresh.count : 0);
  const aSource = useDesignSource(a.source, active, online, refreshFor(a.source));
  const alternateSource = useDesignSource(a.source === b.source ? '' : b.source, active, online, refreshFor(b.source));
  const bSource = a.source === b.source ? aSource : alternateSource;
  const pA = aSource.project, pB = bSource.project;

  useEffect(() => {
    if (!online) return;
    let mounted = true;
    void collabApi.listVersions(active.id).then(response => {
      if (mounted && response.status === 200 && Array.isArray(response.body)) setVersions(response.body);
    }).catch(() => undefined);
    return () => { mounted = false; };
  }, [active.id, online, refresh]);

  const selectedHallA = pA?.halls.find(hall => hall.id === a.hallId);
  const selectedHallB = pB?.halls.find(hall => hall.id === b.hallId);
  const missingHallA = !!(pA && a.hallId && !selectedHallA);
  const missingHallB = !!(pB && b.hallId && !selectedHallB);
  const hallA = missingHallA ? undefined : selectedHallA ?? pA?.halls.find(hall => hall.id === activeHallId) ?? pA?.halls[0];
  const hallB = missingHallB ? undefined : selectedHallB ?? pB?.halls.find(hall => hall.id === hallA?.id)
    ?? pB?.halls.find(hall => hall.name === hallA?.name) ?? pB?.halls[0];
  const library = useMemo(() => ({ items: libraryCache.items, cables: libraryCache.cables }), [libraryVersion]);
  const viewA = useMemo(() => pA && hallA ? comparisonHallView(pA, hallA, library) : undefined, [pA, hallA, library]);
  const viewB = useMemo(() => pB && hallB ? comparisonHallView(pB, hallB, library) : undefined, [pB, hallB, library]);
  const chosenCduA = viewA?.cdus.find(cdu => cdu.id === a.cduId);
  const chosenCduB = viewB?.cdus.find(cdu => cdu.id === b.cduId);
  const missingCduA = !!(scenarioChoice === 'maintenance' && viewA && a.cduId && !chosenCduA);
  const missingCduB = !!(scenarioChoice === 'maintenance' && viewB && b.cduId && !chosenCduB);
  const cduA = missingCduA ? undefined : chosenCduA ?? viewA?.cdus[0];
  const cduB = missingCduB ? undefined : chosenCduB ?? viewB?.cdus.find(cdu => cdu.id === cduA?.id) ?? viewB?.cdus[0];
  const templateWorkloads = pA?.workloads.filter(workload => workload.kind === 'llm-inference' && workload.inference) ?? [];
  const workload = workloadKey === undefined ? templateWorkloads[0] : templateWorkloads.find(job => job.id === workloadKey);
  const missingWorkload = !!(pA && workloadKey && !workload);
  const scenario = scenarioChoice === 'peak' && !workload ? 'normal' : scenarioChoice;
  const rateKey = `${scenario}:${a.source}:${workload?.id}`;
  const defaultRate = (workload?.inference?.requestsPerSec ?? 0) * (scenario === 'peak' ? 2 : 1);
  const rate = rateOverride?.key === rateKey ? rateOverride.value : String(defaultRate);
  const outdoor = outdoorOverride ?? String(Math.max(-40, Math.min(55, pA?.site.climate.designDryBulbC ?? 32)));
  const limit = draft.limit ?? '';
  const validRate = !workload || (rate !== '' && Number.isFinite(Number(rate)) && Number(rate) > 0);
  const validOutdoor = outdoor !== '' && Number.isFinite(Number(outdoor)) && Number(outdoor) >= -40 && Number(outdoor) <= 55;
  const validLimit = limit === '' || (Number.isFinite(Number(limit)) && Number(limit) >= 0);
  const maintenanceReady = scenario !== 'maintenance' || (!!cduA && !!cduB);
  const valid = validRate && validOutdoor && validLimit && maintenanceReady && !missingWorkload;

  const input = useMemo<DesignComparisonRequest | undefined>(() => {
    if (!pA || !pB || !hallA || !hallB || !valid || loadingProject) return;
    return {
      sides: [
        { project: pA, hallId: hallA.id, offlineCduId: scenario === 'maintenance' ? cduA?.id : undefined },
        { project: pB, hallId: hallB.id, offlineCduId: scenario === 'maintenance' ? cduB?.id : undefined },
      ],
      conditions: { outdoorC: Number(outdoor), facilityLimitKW: limit ? Number(limit) : undefined,
        workload, requestsPerSec: workload ? Number(rate) : undefined },
      library, benchmark,
    };
  }, [pA, pB, hallA, hallB, cduA?.id, cduB?.id, scenario, outdoor, limit, workload, rate, valid, loadingProject, library, benchmark, benchmarkRevision]);
  const inputKey = input && JSON.stringify({
    sources: [a.source, b.source],
    revisions: [aSource.revision, bSource.revision],
    sides: input.sides.map(side => [side.project.id, side.project.updatedAt, side.hallId, side.offlineCduId]),
    scenario, conditions: input.conditions, libraryVersion, benchmarkRevision,
  });
  const currentProject = dirty && (a.source === 'current' || b.source === 'current') ? active : undefined;
  const waitingForSources = !!sourceRefresh.selection;
  const matches = !!job && !waitingForSources && job.key === inputKey && job.currentProject === currentProject;
  const response = matches ? job.response : undefined;
  const results = response && 'results' in response ? response.results : undefined;
  const error = response && 'error' in response ? response.error : undefined;
  const running = matches && (!response || 'completed' in response);
  useEffect(() => {
    if (inputKey && job && !matches && (!job.response || 'completed' in job.response)) cancelDesignComparison(active.id);
  }, [active.id, inputKey, job, matches]);
  const start = useCallback((request: DesignComparisonRequest, key: string) => {
    updateComparisonDraft(active.id, {
      a: { ...a, hallId: request.sides[0].hallId, cduId: request.sides[0].offlineCduId ?? a.cduId },
      b: { ...b, hallId: request.sides[1].hallId, cduId: request.sides[1].offlineCduId ?? b.cduId },
      workloadKey: request.conditions.workload?.id ?? '',
    });
    startDesignComparison(active.id, key, request, currentProject);
  }, [active.id, a, b, currentProject]);
  useEffect(() => {
    const selection = sourceRefresh.selection;
    if (!selection) return;
    const sameSources = selection[0] === a.source && selection[1] === b.source;
    if (sameSources && (aSource.status === 'loading' || bSource.status === 'loading')) return;
    setSourceRefresh(state => ({ count: state.count }));
    if (sameSources && input && inputKey) start(input, inputKey);
  }, [sourceRefresh.selection, a.source, b.source, aSource.status, bSource.status, input, inputKey, start]);
  const run = () => {
    if (!input || !inputKey) return;
    if ([a.source, b.source].some(isLiveSource)) {
      setSourceRefresh(state => ({ count: state.count + 1, selection: [a.source, b.source] }));
    } else start(input, inputKey);
  };
  const cancel = () => {
    setSourceRefresh(state => ({ count: state.count }));
    cancelDesignComparison(active.id);
  };
  const records = Array.isArray(active.designComparisonRuns) ? active.designComparisonRuns.filter(record =>
    typeof record?.id === 'string' && typeof record.name === 'string' && record.conditions
    && Array.isArray(record.sides) && record.sides.length === 2 && record.sides.every(Boolean)
    && Array.isArray(record.results) && record.results.length === 2 && record.results.every(Boolean)) : [];
  const record = recordId === undefined && !results ? records.at(-1) : records.find(entry => entry.id === recordId);
  const displayedResults = record?.results ?? results;
  const displayedBenchmark = record ? record.benchmarkRevision : workload ? benchmarkRevision : undefined;
  const saveComparison = () => {
    const name = saveName.trim();
    if (!input || !hallA || !hallB || !results || !name || readOnly) return;
    const source = (index: 0 | 1, selection: DesignSelection, hall: Hall, cduName?: string) => {
      const { project, offlineCduId } = input.sides[index];
      return {
        projectId: project.id, projectName: project.name, projectUpdatedAt: project.updatedAt,
        source: selection.source === 'current' ? 'current' as const : selection.source.startsWith('v/') ? 'version' as const
          : isBrowserSource(selection.source) ? 'browser' as const : 'project' as const,
        versionId: selection.source.startsWith('v/') ? selection.source.slice(2) : undefined,
        hallId: hall.id, hallName: hall.name, offlineCduId, offlineCduName: offlineCduId ? cduName : undefined,
      };
    };
    const summary = ({ refs, fiberPaths, omittedFiberBundles, offlineCduId, ...values }: DesignComparisonResult): DesignComparisonSummary => values;
    const saved: DesignComparisonRun = {
      id: projectIdFor('comparison'), name, createdAt: new Date().toISOString(), appVersion: webPkg.version,
      benchmarkRevision: workload ? benchmarkRevision : undefined, scenario, conditions: input.conditions,
      sides: [source(0, a, hallA, cduA?.tag), source(1, b, hallB, cduB?.tag)],
      results: [summary(results[0]), summary(results[1])],
    };
    if (!useApp.getState().update(project => {
      project.designComparisonRuns = [...(Array.isArray(project.designComparisonRuns) ? project.designComparisonRuns : []), saved];
    })) return;
    setSaveName('');
    changeDraft({ recordId: saved.id });
    void useApp.getState().save();
  };
  const frame = useMemo<ComparisonFrame>(() => {
    const views = [viewA, viewB].filter((view): view is ComparisonHallView => !!view);
    const reference = views[0]?.hall;
    return {
      width: Math.max(1, ...views.map(view => view.hall.width)),
      depth: Math.max(1, ...views.map(view => view.hall.depth)),
      height: Math.max(2, ...views.map(view => Math.max(view.hall.trayHeight + .8, ...view.objects.map(object => object.elevation + object.height)))),
      turned: !!reference && reference.depth > reference.width,
    };
  }, [viewA, viewB]);

  const sourceOptions = <>
    <option value="">{t('comparison.selectDesign')}</option>
    <option value="current">{t('comparison.current', { name: active.name })}</option>
    {online && projects.length > 0 && <optgroup label={t('comparison.savedProjects')}>
      {projects.map(project => <option key={project.id} value={`p/${project.id}`}>{project.name}</option>)}
    </optgroup>}
    {online && versions.length > 0 && <optgroup label={t('comparison.versions')}>
      {versions.map(version => <option key={version.id} value={`v/${version.id}`}>
        {version.note ? `${version.note} · ` : ''}{date(version.savedAt)}
      </option>)}
    </optgroup>}
    {browserProjects.length > 0 && <optgroup label={t('project.browser.title')}>
      {browserProjects.map(project => {
        const value = `${project.kind === 'offline' ? 'o' : 'd'}/${project.id}`;
        return <option key={value} value={value}>{project.name} · {t(`project.browser.kind.${project.kind}`)}</option>;
      })}
    </optgroup>}
  </>;

  const side = (slot: Slot, selection: DesignSelection, setSelection: (value: DesignSelection) => void, source: ReturnType<typeof useDesignSource>,
    hall: Hall | undefined, view: ComparisonHallView | undefined, cduId: string | undefined, result: DesignComparisonResult | undefined,
    missingHall: boolean, missingCdu: boolean) =>
    <article className="comparison-side" data-comparison-slot={slot} aria-label={t('comparison.design', { slot })}>
      <div className="comparison-side-head">
        <span className="comparison-letter" aria-hidden="true">{slot}</span>
        <select aria-label={t('comparison.design', { slot })} value={selection.source} onChange={event => setSelection({ source: event.target.value })}>
          {sourceOptions}
        </select>
        {!!source.project && (missingHall || source.project.halls.length > 1) && <select aria-label={t('comparison.hall', { slot })} value={hall?.id ?? ''} aria-invalid={missingHall || undefined}
          onChange={event => setSelection({ ...selection, hallId: event.target.value, cduId: undefined })}>
          {missingHall && <option value="" disabled>{t('comparison.selectHall')}</option>}
          {source.project.halls.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
        </select>}
      </div>
      {scenario === 'maintenance' && !!view?.cdus.length && <label className="comparison-cdu">
        <span>{t('comparison.cdu')}</span><select value={cduId ?? ''} aria-invalid={missingCdu || undefined} onChange={event => setSelection({ ...selection, cduId: event.target.value })} aria-label={t('comparison.cduSide', { slot })}>
          {missingCdu && <option value="" disabled>{t('comparison.selectCdu')}</option>}
          {view.cdus.map(cdu => <option key={cdu.id} value={cdu.id}>{cdu.tag}</option>)}
        </select>
      </label>}
      {view ? <ComparisonPlan view={view} frame={frame} mode={mode} label={t('comparison.preview', { slot, hall: view.hall.name })}
        marked={result?.refs[metric.refs]} paths={metric.refs === 'fiber' ? result?.fiberPaths : undefined}
        offlineId={scenario === 'maintenance' ? cduId : undefined} />
        : <p className="comparison-empty hint" role={missingHall ? 'alert' : 'status'}>{t(missingHall ? 'comparison.missingHall' : `comparison.source.${source.status}`)}</p>}
      {missingCdu && <p className="hint comparison-error" role="alert">{t('comparison.missingCdu')}</p>}
      {view && <div className="comparison-side-foot hint"><span>{view.hall.name} · {num(view.hall.width, 1)} × {num(view.hall.depth, 1)} m</span>
        <span>{t('comparison.gpuCount', { count: num(view.gpuCount) })}</span>
      </div>}
    </article>;

  const setup = <>
    <section className="comparison-conditions" aria-labelledby="comparison-conditions-title">
      <div className="comparison-section-head">
        <h2 id="comparison-conditions-title">{t('comparison.conditions')}</h2>
        <div className="row wrap">
          {online && <button type="button" className="btn sm" title={t('comparison.refresh')}
            onClick={() => { void useApp.getState().refreshProjects(); setRefresh(value => value + 1); }}>
            <Icon name="refresh" size={14}/>{t('comparison.refresh')}
          </button>}
          {running || waitingForSources ? <button type="button" className="btn sm" onClick={cancel}>{t('comparison.cancel')}</button>
            : <button type="button" className="btn sm primary" disabled={!input} onClick={run}>{t('comparison.run')}</button>}
        </div>
      </div>
      <div className="comparison-condition-fields">
        <label><span>{t('comparison.workload')}</span><select value={missingWorkload ? '__missing' : workload?.id ?? ''} aria-invalid={missingWorkload || undefined} onChange={event => changeDraft({ workloadKey: event.target.value })}>
          {missingWorkload && <option value="__missing" disabled>{t('comparison.selectWorkload')}</option>}
          <option value="">{t('comparison.designLoad')}</option>
          {templateWorkloads.map(job => <option key={job.id} value={job.id}>{job.name}</option>)}
        </select></label>
        {workload && <label><span>{t('comparison.demand')}</span><input type="number" min="0" step="any" value={rate} aria-invalid={!validRate}
          onChange={event => changeDraft({ rateOverride: { key: rateKey, value: event.target.value } })} /></label>}
        <label><span>{t('comparison.outdoor')}</span><input type="number" min="-40" max="55" step="any" value={outdoor} aria-invalid={!validOutdoor}
          onChange={event => changeDraft({ outdoorOverride: event.target.value })} /></label>
        <label><span>{t('comparison.facilityLimit')}</span><input type="number" min="0" step="any" value={limit} aria-invalid={!validLimit}
          placeholder={t('comparison.noLimit')} onChange={event => changeDraft({ limit: event.target.value })} /></label>
        <label><span>{t('comparison.scenario')}</span><select value={scenario} onChange={event => {
          const next = event.target.value as typeof scenario;
          changeDraft({ scenario: next, metricKey: next === 'maintenance' ? 'liquidMarginKW' : metric.key });
        }}>
          <option value="normal">{t('comparison.normal')}</option><option value="peak" disabled={!workload}>{t('comparison.peak')}</option>
          <option value="maintenance">{t('comparison.maintenance')}</option>
        </select></label>
      </div>
      {scenario === 'maintenance' && !maintenanceReady && pA && pB && <p className="hint" role="status">{t('comparison.cduRequired')}</p>}
      {missingWorkload && <p className="hint comparison-error" role="alert">{t('comparison.missingWorkload')}</p>}
      {(!validRate || !validOutdoor || !validLimit) && <p className="hint" role="status">{t('comparison.invalidConditions')}</p>}
    </section>

    <section aria-labelledby="comparison-layout-title">
      <div className="comparison-section-head">
        <div><h2 id="comparison-layout-title">{t('comparison.layout')}</h2><span className="hint comparison-aligned">{t('comparison.aligned')}</span></div>
        <div className="row wrap comparison-layout-actions">
          <div className="seg comparison-narrow-tabs" role="group" aria-label={t('comparison.visibleDesign')}>
            {(['A', 'B'] as const).map(slot => <button type="button" key={slot} aria-label={t('comparison.showDesign', { slot })}
              aria-pressed={visible === slot} onClick={() => changeDraft({ visibleSlot: slot })}>{slot}</button>)}
          </div>
          <div className="seg" role="group" aria-label={t('comparison.view')}>
            {(['plan', 'volume'] as const).map(view => <button type="button" key={view} aria-pressed={mode === view}
              onClick={() => changeDraft({ mode: view })}>{t(`comparison.${view}`)}</button>)}
          </div>
        </div>
      </div>
      <div className="comparison-plans" data-visible={visible}>
        {side('A', a, value => changeDraft({ a: value, ...(value.source !== a.source ? { workloadKey: undefined, rateOverride: undefined } : {}) }), aSource, hallA, viewA, cduA?.id, !record ? results?.[0] : undefined, missingHallA, missingCduA)}
        {side('B', b, value => changeDraft({ b: value }), bSource, hallB, viewB, cduB?.id, !record ? results?.[1] : undefined, missingHallB, missingCduB)}
      </div>
      <div className="comparison-legend hint">
        <span><i data-kind="gpu" />{t('comparison.gpuRack')}</span>
        <span><i data-kind="cooling" />{t('comparison.coolingUnit')}</span>
        {!!results && !record && <span><i data-kind="mark" />{t('comparison.highlight')}</span>}
        {scenario === 'maintenance' && <span><i data-kind="offline" />{t('comparison.offlineCdu')}</span>}
        {!!results && !record && metric.refs === 'fiber' && <span><i data-kind="fiber" />{t('comparison.optical')}</span>}
      </div>
      {!!results && !record && <div className="comparison-finding hint" role="status">
        <strong>{t(`comparison.metric.${metric.key}`)}</strong> {t(`comparison.finding.${metric.refs}`)}
        {metric.refs === 'fiber' && results.some(result => result.omittedFiberBundles > 0) && <> {t('comparison.omittedRoutes')}</>}
      </div>}
    </section>
  </>;

  return <div className="design-comparison" data-design-comparison data-ro-allow>
    <div><a className="btn sm" href="./mi355x-cooling.html">
      {t('comparison.mi355xCooling')}
    </a></div>
    {!record && setup}
    <section className="comparison-results" aria-labelledby="comparison-results-title">
      <div className="comparison-section-head">
        <h2 id="comparison-results-title">{t('comparison.results')}</h2>
        {records.length > 0 && <label className="comparison-record-select">
          <span>{t('comparison.records')}</span>
          <select value={record?.id ?? ''} onChange={event => changeDraft({ recordId: event.target.value })}>
            <option value="">{t('comparison.currentResult')}</option>
            {[...records].reverse().map(entry => <option key={entry.id} value={entry.id}>{entry.name}</option>)}
          </select>
        </label>}
        {!record && results && <span className="hint">{t('comparison.metricHint')}</span>}
      </div>
      {waitingForSources && <p className="hint" role="status">{t('comparison.checkingSources')}</p>}
      {running && <p className="hint" role="status">{t(response ? 'comparison.runningB' : 'comparison.runningA')}</p>}
      {error && <p role="alert" className="hint comparison-error" title={error}>{t('comparison.failed')}</p>}
      {!running && !waitingForSources && !error && !displayedResults && <p className="hint">{t(input ? 'comparison.runHint' : 'comparison.readyHint')}</p>}
      {record && <ComparisonRecord record={record} />}
      {!record && input && results && <div className="comparison-record hint" aria-label={t('comparison.usedRevisions')}>
        {[a, b].map((selection, index) => {
          const project = input.sides[index].project;
          const versionId = selection.source.startsWith('v/') ? selection.source.slice(2) : undefined;
          const source = versionId ? 'version' : selection.source === 'current' ? 'current' : isBrowserSource(selection.source) ? 'browser' : 'project';
          return <div key={index}><strong>{index ? 'B' : 'A'}</strong> · {project.name} · {t(`comparison.recordSource.${source}`)}{' '}
            {versionId ? <code>{versionId}</code> : <time dateTime={project.updatedAt} title={project.updatedAt}>{date(project.updatedAt)}</time>}
          </div>;
        })}
      </div>}
      {displayedResults && <>
        <div className="table-wrap comparison-table" role="region" aria-labelledby="comparison-results-title" tabIndex={0}>
          <table className="data" aria-labelledby="comparison-results-title">
            <thead><tr><th scope="col">{t('comparison.metricLabel')}</th><th scope="col">A</th><th scope="col">B</th><th scope="col">B − A</th></tr></thead>
            <tbody>{metrics.map(row => <ResultRow key={row.key} metric={row} selected={!record && metric.key === row.key}
              onSelect={record || row.key === 'facilityLimitKW' ? undefined : () => changeDraft({ metricKey: row.key })} results={displayedResults} />)}</tbody>
          </table>
        </div>
        <div className="comparison-result-notes hint">
          {displayedResults.map((result, index) => <ResultNote key={index} slot={index ? 'B' : 'A'} result={result}
            hasWorkload={!!(record ? record.conditions.workload : workload)} />)}
        </div>
        <details className="comparison-basis hint"><summary>{t('comparison.basis')}</summary><p>
          {t('comparison.basisNote')}
          {displayedBenchmark && ` ${t('comparison.revision', { revision: displayedBenchmark })}`}
        </p></details>
        {!record && !readOnly && <form className="row wrap comparison-save" onSubmit={event => { event.preventDefault(); saveComparison(); }}>
          <label><span>{t('comparison.recordName')}</span> <input value={saveName} maxLength={120} onChange={event => setSaveName(event.target.value)} /></label>
          <button type="submit" className="btn sm" disabled={!saveName.trim()}>{t('comparison.saveResult')}</button>
        </form>}
      </>}
    </section>
  </div>;
}

function ComparisonRecord({ record }: { record: DesignComparisonRun }) {
  const { t, num, date } = useI18n();
  const when = (value: string) => Number.isFinite(Date.parse(value)) ? date(value) : '—';
  const { conditions } = record;
  return <div className="comparison-record hint" data-comparison-record>
    <div>{when(record.createdAt)} · AIDC Studio {record.appVersion}</div>
    {record.sides.map((side, index) => <div key={index}>
      <strong>{index ? 'B' : 'A'}</strong> · {side.projectName} · {side.hallName} · {t(`comparison.recordSource.${side.source}`)}
      {' '}{side.versionId ? <code>{side.versionId}</code> : <time dateTime={side.projectUpdatedAt} title={side.projectUpdatedAt}>{when(side.projectUpdatedAt)}</time>}
      {side.offlineCduId && <> · {t('comparison.offlineCdu')} {side.offlineCduName ?? side.offlineCduId}</>}
    </div>)}
    <div>{t(`comparison.${record.scenario}`)} · {t('comparison.recordOutdoor', { value: num(conditions.outdoorC, 1) })}
      {' · '}{conditions.workload?.name ?? t('comparison.designLoad')}
      {conditions.requestsPerSec !== undefined && ` · ${num(conditions.requestsPerSec, 2)} req/s`}
      {conditions.facilityLimitKW !== undefined && ` · ${t('comparison.recordLimit', { value: num(conditions.facilityLimitKW, 1) })}`}
    </div>
  </div>;
}

function ResultRow({ metric, selected, onSelect, results }: {
  metric: Metric; selected: boolean; onSelect?: () => void; results: [DesignComparisonSummary, DesignComparisonSummary];
}) {
  const { t, num } = useI18n();
  const [a, b] = results.map(result => result[metric.key]);
  const fmt = (value: number, sign = '') => <><span className="comparison-number">{sign}{num(value, metric.digits)}</span> {metric.unit}</>;
  const finite = (value: number | undefined): value is number => value !== undefined && Number.isFinite(value);
  const differentBasis = (metric.key === 'ttftMs' || metric.key === 'tpotMs') && results[0].ttftP99 !== results[1].ttftP99;
  const precision = 10 ** metric.digits;
  const displayedUnits = (value: number) => Math.sign(value) * Math.round(Math.abs(value) * precision);
  const delta = finite(a) && finite(b) && !differentBasis ? (displayedUnits(b) - displayedUnits(a)) / precision : undefined;
  const changed = delta !== undefined && delta !== 0;
  const label = t(`comparison.metric.${metric.key}`);
  return <tr data-active={selected ? '' : undefined}>
    <th scope="row">{onSelect ? <button type="button" aria-pressed={selected} onClick={onSelect}>{label}<Icon name="chevron" size={13} /></button> : <span>{label}</span>}</th>
    {results.map((result, index) => {
      const value = result[metric.key];
      return <td key={index}>{finite(value) ? fmt(value) : '—'}{(metric.key === 'ttftMs' || metric.key === 'tpotMs') && result.ttftP99 && finite(value) && <small>p99</small>}</td>;
    })}
    <td className={changed ? 'comparison-delta' : 'hint'} title={differentBasis ? t('comparison.latencyBasis') : undefined}>
      {changed ? fmt(Math.abs(delta), delta > 0 ? '+' : '−') : '—'}
    </td>
  </tr>;
}

function ResultNote({ result, slot, hasWorkload }: { result: DesignComparisonSummary; slot: Slot; hasWorkload: boolean }) {
  const { t, num } = useI18n();
  const notes: ReactNode[] = [];
  if (result.pool) notes.push(`${result.pool.name} · ${t('comparison.gpuCount', { count: num(result.pool.gpus) })} · ${result.pool.halls.join(', ')}`);
  if (result.evidence) notes.push(t('workload.sim.evidence.' + result.evidence));
  if (result.workloadBasis) notes.push(t(`comparison.workloadBasis.${result.workloadBasis}`));
  if (hasWorkload && !result.pool) notes.push(t('comparison.noPool'));
  if (result.networkStatus) notes.push(t(`comparison.network.${result.networkStatus}`));
  if (result.coolingConverged === false) notes.push(t('comparison.coolingNotConverged'));
  if (result.coolingLimitedRacks) notes.push(t('comparison.coolingLimited', { count: num(result.coolingLimitedRacks) }));
  if ((result.unremovedHeatKW ?? 0) > .05) notes.push(t('comparison.unremoved', { value: num(result.unremovedHeatKW!, 1) }));
  const limit = result.facilityLimitKW;
  if (limit !== undefined && result.facilityKW !== undefined && result.facilityKW > limit) notes.push(t('comparison.overLimit', { value: num(result.facilityKW - limit, 1) }));
  return notes.length ? <p><strong>{slot}</strong> · {notes.map((note, index) => <span key={index}>{index > 0 && ' · '}{note}</span>)}</p> : null;
}
