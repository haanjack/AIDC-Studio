import { commitSetting, designControls, hallJobs } from './designControls.ts';
import { selectSuPlatform } from './computePlatforms.ts';
import { designFields, parseDesignEdit, previewDesignEdit, type DesignEdit, designRequest, suIntentCandidate, changeSuQuantity, previewSuChange, type SuChange as Change, findCatalogItem, scalableUnitLayout, SU_LIMITS, validSuQuantity, type ScalableUnitPlan } from '@aidc/core';
import { storeHooks, useApp, type AppState } from '../store/appStore.ts';
import { formatNumber, translate, type TParams } from '../i18n/index.ts';
import { currentStudies } from './mcp.ts';
import { activeSuDraft, currentSuPlan, editSuPlan } from './suDraft.ts';
import { hallUnitPlans, suSummary } from './suSummary.ts';

export type Proposal = UnitProposal | { source: string; edit: DesignEdit; projectEdit: boolean };
interface UnitProposal {
  source: string;
  change: Change;
}
interface Answer { text: string; proposal?: Proposal }

const plainName = (s: string) => s.replace(/[\r\n]/g,' ').replace(/[\\*_`<>[\]|]/g, '\\$&');

function signature(app: AppState, plan: ScalableUnitPlan) {
  return JSON.stringify([app.project.id, app.hallId, app.libraryVersion, plan, app.project.network.scaleOut,
    app.project.halls.find(h => h.id === app.hallId)?.coolingPlacement, app.project.cooling]);
}

const locked = (app: AppState) => app.previewProject || storeHooks.isReadOnly?.();
const ambiguous = (app: AppState) => !activeSuDraft(app) && (app.project.scalableUnits?.filter(s => s.hallId === app.hallId).length ?? 0) > 1;

function unitAnswer(app: AppState, edit: {change: Change | undefined} | undefined): Answer {
  const t = (key: string, params?: TParams) => translate(app.uiLocale, 'shell.assistant.' + key, params);
  if (ambiguous(app)) return { text: t('choose') };
  const plan = currentSuPlan(app);
  const item = findCatalogItem(plan.platformId);
  if (!item?.compute) return { text: t('missing') };
  const f = (n: number) => formatNumber(app.uiLocale, n);
  const summary = (p: ScalableUnitPlan) => {
    const s = suSummary(p);
    return t('quantities', { count: f(s.count), per: f(s.racksPerUnit), racks: f(s.racks),
      gpus: f(s.plannedGpus!), storage: f(s.storage.total), cpu: f(s.cpu.total), management: f(s.management.total) });
  };
  const title = t('plan', { name: plainName(plan.name), model: item.model ?? plan.platformId });
  const current = title + '\n\n' + summary(plan);
  if (!edit) return { text: current + '\n\n' + t('basis') };
  if (locked(app)) return { text: t('locked') };
  const { change } = edit;
  if (!change) return { text: t('clarify') };
  const limits = 'role' in change ? SU_LIMITS.serviceRacks : SU_LIMITS[change.field];
  if (!validSuQuantity(change.value, limits)) return { text: t('range', { ...limits }) };
  let preview;
  try {
    preview = previewSuChange(plan, change, item.compute.gpus);
    scalableUnitLayout(app.project, preview.next);
  } catch (error) {
    const code = (error as Error).message;
    return { text: code.startsWith('su-') ? translate(app.uiLocale, 'workflow.su.error.' + code) : t('missing') };
  }
  const { previous, before: a, after: b } = preview;
  if (previous === change.value) return { text: current + '\n\n' + t('same') };
  const label = (field: string) => translate(app.uiLocale, 'workflow.su.' + field);
  const field = 'role' in change ? label(change.role) + ' · ' + label(change.field) : label(change.field === 'count' ? 'count' : 'racks');
  const row = (name: string, before: number, after: number) =>
    '| ' + name + ' | ' + f(before) + ' | ' + (before === after ? f(after) : '**' + f(after) + '**') + ' |';
  const comparison = [
    '| ' + t('quantity') + ' | ' + t('before') + ' | ' + t('after') + ' |',
    '| --- | --- | --- |',
    row('GPU', a.plannedGpus, b.plannedGpus), row(t('compute'), a.racks, b.racks),
    ...(['storage', 'cpu', 'management'] as const).map(role => row(label(role), a[role], b[role])),
  ].join('\n');
  return {
    text: [title, '**' + field + '  ' + f(previous) + ' → ' + f(change.value) + '**',
      comparison].join('\n\n'),
    proposal: { source: signature(app, plan), change },
  };
}

const revisions = new WeakMap<AppState['project'], number>();
let revision = 0;
function settingPreview(app: AppState, edit: DesignEdit) {
  const plan = edit.setting === 'gpu' ? currentSuPlan(app) : undefined;
  const controls = designControls(app, plan ? [plan] : []);
  if (plan) {
    const plans = hallUnitPlans(app.project, app.hallId);
    const control = controls.find(c => c.setting === 'gpu');
    if (control) control.index = plans.length ? plans.findIndex(p => p.id === plan.id) : 0;
  }
  const result = previewDesignEdit(controls, edit);
  if (!revisions.has(app.project)) revisions.set(app.project, ++revision);
  const source = JSON.stringify([revisions.get(app.project), app.hallId, app.libraryVersion, plan, result]);
  return { result, source, plan };
}

function settingAnswer(app: AppState, edit: DesignEdit | 'clarify'): Answer {
  const ko = app.uiLocale === 'ko';
  if (locked(app)) return { text: translate(app.uiLocale, 'shell.assistant.locked') };
  if (edit === 'clarify') return { text: translate(app.uiLocale, 'shell.assistant.single') };
  if (edit.setting === 'gpu' && ambiguous(app)) return { text: translate(app.uiLocale, 'shell.assistant.choose') };
  const { result: r, source, plan } = settingPreview(app, edit);
  const [en, kr, unit] = designFields[edit.setting];
  const label = ko ? kr : en;
  if (r.status === 'select-target') return { text: translate(app.uiLocale, 'shell.assistant.pickJob') };
  if (r.status !== 'preview' && r.status !== 'unchanged' && r.status !== 'invalid') return { text: label + ' · ' + translate(app.uiLocale, 'shell.assistant.unavailable') };
  if (r.status === 'invalid') {
    const range = [r.min != null && (r.exclusiveMin ? '> ' : '≥ ') + r.min, r.max != null && '≤ ' + r.max, unit, r.integer && translate(app.uiLocale, 'shell.assistant.integer')].filter(Boolean).join(' ');
    return { text: label + ' · ' + (r.choices?.join(', ') ?? range) };
  }
  const target = plan?.name ?? (r.scope === 'hall' ? app.project.halls.find(h => h.id === app.hallId)!.name :
    r.scope === 'workload' ? '#' + (r.index! + 1) + ' ' + hallJobs(app)[r.index!].job.name : app.project.name);
  const context = plainName(target) + ' · ' + label;
  if (r.status === 'unchanged') return { text: context + ' · ' + translate(app.uiLocale, 'shell.assistant.same') };
  const value = (v: number | string) => v + (unit ? ' ' + unit : '');
  const details = [r.option?.rack, r.option?.gpus && r.option.gpus + ' GPU', r.option?.template, r.option?.topology,
    r.option?.switchId, edit.setting === 'fabric' && translate(app.uiLocale, 'shell.assistant.switchReset')].filter(Boolean).join(' · ');
  return { text: context + '\n\n**' + value(r.before) + ' → ' + value(r.after) + '**' + (details ? '\n\n' + details : ''),
    proposal: { source, edit: { ...edit, index: r.index }, projectEdit: !plan } };
}

export function applyProposal(proposal: Proposal) {
  if ('change' in proposal) return applyUnit(proposal);
  const app = useApp.getState();
  if (locked(app)) return translate(app.uiLocale, 'shell.assistant.locked');
  if (app.atHome || app.projectLoading || (proposal.edit.setting === 'gpu' && ambiguous(app))) return translate(app.uiLocale, 'shell.assistant.stale');
  try {
    const { result, source, plan } = settingPreview(app, proposal.edit);
    if (source !== proposal.source || result.status !== 'preview') return translate(app.uiLocale, 'shell.assistant.stale');
    if (!plan) return commitSetting(app, proposal.edit) ? translate(app.uiLocale, 'shell.assistant.settingApplied') : translate(app.uiLocale, 'shell.assistant.stale');
    const next = selectSuPlatform(app.project, plan, result.option!.rack!);
    scalableUnitLayout(app.project, next);
    app.setPage('architecture');
    editSuPlan(next);
    return translate(app.uiLocale, 'shell.assistant.applied');
  } catch { return translate(app.uiLocale, 'shell.assistant.stale'); }
}

function applyUnit({ source, change }: UnitProposal) {
  const app = useApp.getState();
  const t = (key: string) => translate(app.uiLocale, 'shell.assistant.' + key);
  if (locked(app)) return t('locked');
  if (app.atHome || app.projectLoading || ambiguous(app)) return t('stale');
  try {
    const plan = currentSuPlan(app);
    if (signature(app, plan) !== source) return t('stale');
    const next = changeSuQuantity(plan, change);
    scalableUnitLayout(app.project, next);
    app.setPage('architecture');
    editSuPlan(next);
  } catch {
    return t('stale');
  }
  requestAnimationFrame(() => {
    const row = document.querySelector('role' in change ? '[data-su-service="' + change.role + '"]' : '[data-su-definition]');
    const panel = row?.closest('.panel-body');
    if (row && panel) panel.scrollTop += row.getBoundingClientRect().top - panel.getBoundingClientRect().top - panel.clientHeight / 3;
  });
  return t('applied');
}

/** A classifier can confirm a candidate, never supply a new change or apply it. */
export function draftIntent(app: AppState, question: string) {
  if (app.atHome || app.projectLoading || locked(app) || ambiguous(app)) return;
  if (parseDesignEdit(question)) return;
  const direct = designRequest(question);
  if (direct && (direct.kind !== 'edit' || direct.change)) return;
  const candidate = suIntentCandidate(question);
  if (!candidate) return;
  try {
    const source = signature(app, currentSuPlan(app));
    return (matched: boolean): Answer => {
      const now = useApp.getState();
      if (!matched) return { text: translate(now.uiLocale, 'shell.assistant.clarify') };
      try {
        if (now.atHome || now.projectLoading || signature(now, currentSuPlan(now)) !== source) return { text: translate(now.uiLocale, 'shell.assistant.stale') };
        return unitAnswer(now, candidate);
      } catch { return { text: translate(now.uiLocale, 'shell.assistant.missing') }; }
    };
  } catch { return; }
}

// Only direct questions about this design use app data. General explanations
// and comparisons still go to help or to the configured model.
export function designAnswer(app: AppState, question: string): Answer | undefined {
  if (app.atHome || app.projectLoading || !app.project.halls.some(h => h.id === app.hallId)) return;
  const edit = parseDesignEdit(question);
  if (edit) {
    try { return settingAnswer(app, edit); }
    catch { return { text: translate(app.uiLocale, 'shell.assistant.missing') }; }
  }
  const request = designRequest(question);
  if (!request) return;
  const t = (key: string, params?: TParams) => translate(app.uiLocale, 'shell.assistant.' + key, params);
  if (request.kind === 'edit' || request.kind === 'units') {
    try { return unitAnswer(app, request.kind === 'edit' ? request : undefined); }
    catch { return { text: t('missing') }; }
  }
  const f = (n: number) => formatNumber(app.uiLocale, n, 2);
  const study = currentStudies(app);
  const unavailable = { text: t('noResult') };
  if (request.kind === 'thermal') return study.thermal ? { text: t('thermal', { avg: f(study.thermal.avgInletC), max: f(study.thermal.maxInletC) }) } : unavailable;
  if (request.kind === 'water') return study.hydraulics ? { text: t('water', { flow: f(study.hydraulics.totalFlowLpm), power: f(study.hydraulics.estimatedPumpKW) }) } : unavailable;
  if (request.kind === 'energy') return study.energy ? { text: t('energy', { it: f(study.energy.summary.itKWh), facility: f(study.energy.summary.facilityKWh) }) } : unavailable;
  const a = app.analysis;
  if (!a || app.analysisError || app.analysisPending) return unavailable;
  if (request.kind === 'network') return { text: t('network', { fabrics: f(a.network.fabrics.length),
    power: f(a.power.networkKW), unconnected: f(a.network.unconnectedLinks ?? 0) }) };
  if (request.kind === 'workload') {
    const lines = a.workloads.flatMap(w => {
      const job = app.project.workloads.find(x => x.id === w.workloadId);
      if (!job || (w.computeHallIds?.length ? !w.computeHallIds.includes(app.hallId) : app.project.halls.length > 1)) return [];
      return [t('workload', { name: plainName(job.name), gpus: f(w.gpus), power: f(w.avgPowerKW),
        output: w.outputTokensPerSec != null ? f(w.outputTokensPerSec) + ' tok/s' : '—' })
        + (w.ttftMs != null && w.tpotMs != null ? ' TTFT ' + f(w.ttftMs) + ' ms · TPOT ' + f(w.tpotMs) + ' ms.' : '')];
    });
    return lines.length ? { text: lines.join('\n\n') } : unavailable;
  }
  const hall = a.space.find(s => s.hallId === app.hallId);
  const power = a.power.perHall.find(h => h.hallId === app.hallId);
  return hall && power ? { text: t('installed', { gpus: f(hall.gpuCount), racks: f(hall.rackCount), power: f(power.itKW),
    pue: a.summary.pue == null ? '—' : f(a.summary.pue) }) } : unavailable;
}
