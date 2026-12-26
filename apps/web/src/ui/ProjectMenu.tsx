// Project management UI (v2-2): top-bar project dropdown ('<New…>' · '[Delete]' · 'Recently deleted…' after a separator),
// the New project / Delete confirmation / Recently deleted / Save as new project dialogs, and the Site-panel project section.
// Store actions live in store/appStore.ts; pure helpers in app/projectMenu.ts; server routes in apps/server/src/projects.ts.
import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { cleanProjectName, copyProjectName, DEFAULT_NEW_PROJECT_PRESET, findGpuExample, GPU_EXAMPLES, gpuExampleSizing, PROJECT_NAME_MAX, STANDARDS_PRESET_IDS, STANDARDS_PRESETS, uniqueProjectName, type GpuExampleId, type StandardsPresetId } from '@aidc/core';
import { useApp, type ProjectActionResult } from '../store/appStore.ts';
import { intlTag, useI18n } from '../i18n/index.ts';
import { useCollab } from '../app/collab.ts';
import { api, type DataDirSettings, type ProjectListItem } from '../app/api.ts';
import { apiErrorInfo, buildProjectOptions, deleteBlockReason, projectMenuAction, projectNameError, type ProjectNameError } from '../app/projectMenu.ts';
import { localProjectOptions, readOfflineProject, readProjectDraft, type BrowserProjectSummary } from '../app/projectDrafts.ts';
import { Section, TextField } from './controls.tsx';
import { Icon } from './icons.tsx';
import { CollabMenuItems, useReadOnly } from './Collab.tsx';
import { useSettings } from '../app/settings.ts';
import { useModal } from './useModal.ts';
import { DesignReviewDialog } from './DesignReviewDialog.tsx';
import { FolderBrowser } from './FolderBrowser.tsx';
import { ProjectImportDialog } from './ProjectImportDialog.tsx';

type ExampleSelection = { id: GpuExampleId; count: number };
type ProjectDialog = { kind: 'new' } | { kind: 'delete' } | { kind: 'trash' } | { kind: 'saveAs' } | { kind: 'storage' } | { kind: 'browser' } |
  { kind: 'import'; file: File } | { kind: 'validation'; projectId: string } |
  { kind: 'newWith'; start: StartingPoint; example?: ExampleSelection; onCreated?: () => void };

export const useProjectDialog = create<{ dialog: ProjectDialog | null; open: (d: ProjectDialog) => void; close: () => void }>((set) => ({
  dialog: null,
  open: (dialog) => set({ dialog }),
  close: () => set({ dialog: null }),
}));

/** project list refresh while the tab is visible (detects projects created / deleted by other clients) */
const PROJECT_POLL_MS = 30_000;

type T = ReturnType<typeof useI18n>['t'];

function nameErrorText(t: T, err: ProjectNameError): string {
  return err === 'taken' ? t('project.name.taken') : err === 'too-long' ? t('project.name.tooLong', { max: PROJECT_NAME_MAX }) : t('project.name.empty');
}

function useTooltip() {
  const { t, num, date } = useI18n();
  return (p: ProjectListItem) => {
    const when = p.savedAt ?? p.updatedAt;
    const params = { name: p.name, halls: t('project.unit.halls', { n: num(p.halls ?? 0) }), gpus: t('project.unit.gpus', { n: num(p.gpus ?? 0) }), when: when ? date(when) : '—', who: p.savedBy ?? '' };
    return t(p.savedBy ? 'project.tooltip' : 'project.tooltipNoAuthor', params);
  };
}

// ─────────── top bar ───────────

/** The selector switches projects. Project actions live at the right end of the toolbar. */
export function ProjectTopbar() {
  const { t } = useI18n();
  const serverOnline = useApp((s) => s.serverOnline);
  const projects = useApp((s) => s.projects);
  const browserProjects = useApp((s) => s.browserProjects);
  const projectAdmin = useApp((s) => s.projectAdmin);
  const dataDirSettings = useApp((s) => s.dataDirSettings);
  const trashCount = useApp((s) => s.trash.length);
  const projectId = useApp((s) => s.projectLoading?.id ?? s.project.id);
  const projectName = useApp((s) => s.projectLoading?.name ?? s.project.name);
  const uiLocale = useApp((s) => s.uiLocale);
  const tooltip = useTooltip();

  useEffect(() => {
    if (!serverOnline) return;
    const h = setInterval(() => {
      if (document.visibilityState !== 'hidden') void useApp.getState().refreshProjects();
    }, PROJECT_POLL_MS);
    return () => clearInterval(h);
  }, [serverOnline]);

  const browserCopies = localProjectOptions(browserProjects, serverOnline);
  if (!serverOnline && !browserCopies.length) {
    return <span className="project-name" data-project-offline title={`${projectName}\n${t('project.offlineTitle')}`}>{projectName}</span>;
  }
  const browserIds = new Set(browserCopies.map(p => p.id));
  const browserKinds = new Map(browserCopies.map(p => [p.id, p.kind] as const));
  const available = [...browserCopies, ...(serverOnline ? projects.filter(p => !browserIds.has(p.id)) : [])];
  const options = buildProjectOptions({
    projects: available,
    current: { id: projectId, name: projectName },
    trashCount,
    canManage: serverOnline && projectAdmin,
    canStorage: dataDirSettings,
    locale: intlTag(uiLocale),
    labels: { tooltip },
  });
  const current = available.find(p => p.id === projectId) ?? { id: projectId, name: projectName, updatedAt: '' };
  const title = browserIds.has(projectId) ? t('project.browserCopy') : projectAdmin
    ? tooltip({ ...current, name: projectName }) : `${tooltip({ ...current, name: projectName })}\n${t('project.unsupportedTitle')}`;
  return (
    <div className="topbar-project" title={title} data-project-select>
      <select
        aria-label={t('project.select.label')}
        value={projectId}
        onChange={(e) => {
          const v = e.target.value;
          if (v !== projectId && !v.startsWith('__aidc:')) void useApp.getState().openProject(v);
        }}
      >
        {options.map((o) => {
          // A browser entry names its kind in the same words as the Browser storage dialog; the suffix alone would
          // claim "only in this browser" for an offline copy of a project the server also has.
          const browserKind = browserKinds.get(o.value);
          return <option key={o.value} value={o.value} disabled={o.disabled || (o.kind === 'delete' && browserIds.has(projectId))}
            title={browserKind ? t('project.browserCopy') : o.title} data-project-option={o.kind}>
            {browserKind ? t('project.browserCopyOption', { name: o.label, kind: t(`project.browser.kind.${browserKind}`) }) : o.label}
          </option>;
        })}
      </select>
    </div>
  );
}

/** Keep keyboard order identical to the visible order, with destructive commands last. */
export function ProjectActions({ onReset }: { onReset(): void }) {
  const { t } = useI18n();
  const readOnly = useReadOnly();
  const serverOnline = useApp(s => s.serverOnline);
  const canManage = useApp(s => s.serverOnline && s.projectAdmin);
  const storage = useApp(s => s.dataDirSettings);
  const trashCount = useApp(s => s.trash.length);
  const loading = useApp(s => !!s.projectLoading);
  const browserCopy = useApp(s => s.browserProjects.some(p => p.id === s.project.id));
  const openDialog = useProjectDialog(s => s.open);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('focusin', outside);
    document.addEventListener('keydown', escape, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('focusin', outside);
      document.removeEventListener('keydown', escape, true);
    };
  }, [open]);

  return <div className="project-actions" ref={root}>
    <button type="button" className="btn topbar-more" ref={trigger} onClick={() => setOpen(!open)}
      aria-expanded={open} aria-controls="project-actions" title={t('shell.topbar.menuHint')}>
      <Icon name="menu" size={18} strokeWidth={2} />
      <span>{t('settings.projectTitle')}</span>
      <Icon name="chevron" size={14} strokeWidth={2} className="menu-chevron" />
    </button>
    <div id="project-actions" className="topbar-secondary" hidden={!open}
      onClick={event => {
        if ((event.target as Element).closest('button')) {
          setOpen(false);
          trigger.current?.focus();
        }
      }}>
      <button type="button" className="btn ghost" data-menu-project-settings disabled={loading} aria-haspopup="dialog"
        onClick={() => useSettings.getState().show('project')}><Icon name="drawings" />{t('settings.project')}</button>
      <button type="button" className="btn ghost" data-menu-colors disabled={loading} aria-haspopup="dialog"
        onClick={() => useSettings.getState().show('colors')}><Icon name="layers" />{t('settings.colors')}</button>
      <hr />
      {canManage && <button className="btn ghost" data-menu-new onClick={() => openDialog({ kind: 'new' })}><Icon name="plus" />{t('project.menu.new')}</button>}
      {canManage && !loading && <button className="btn ghost" data-menu-save-as onClick={() => openDialog({ kind: 'saveAs' })}><Icon name="saveAs" />{t('project.menu.saveAs')}</button>}
      {serverOnline && storage && <button className="btn ghost" data-menu-storage onClick={() => openDialog({ kind: 'storage' })}>{t('project.option.storage')}</button>}
      <button className="btn ghost" data-menu-browser onClick={() => openDialog({ kind: 'browser' })}>{t('project.browser.title')}</button>
      {canManage && trashCount > 0 && <button className="btn ghost" data-menu-trash onClick={() => { void useApp.getState().refreshTrash(); openDialog({ kind: 'trash' }); }}>{t('project.option.trash', { n: trashCount })}</button>}
      <span className="panel-label">{t('shell.topbar.menuCollab')}</span>
      <CollabMenuItems />
      <hr />
      <button className="btn ghost danger" data-menu-reset title={t('shell.topbar.reset')} disabled={readOnly || loading} onClick={onReset}><Icon name="refresh" />{t('shell.topbar.resetLabel')}</button>
      {canManage && !loading && <button className="btn ghost danger" data-menu-delete disabled={browserCopy} title={browserCopy ? t('project.browserCopy') : t('project.option.deleteTitle')} onClick={() => openDialog({ kind: 'delete' })}><Icon name="trash" />{t('project.menu.delete')}</button>}
    </div>
  </div>;
}

// ─────────── dialogs ───────────

export function ProjectDialogs() {
  const dialog = useProjectDialog((s) => s.dialog);
  const close = useProjectDialog((s) => s.close);
  if (!dialog) return null;
  const content = dialog.kind === 'import'
    ? <ProjectImportDialog file={dialog.file} onClose={close} />
    : (
      <div className="modal-backdrop" data-project-backdrop onMouseDown={(e) => { if (e.target === e.currentTarget) close(); }}>
        {dialog.kind === 'new' && <NewProjectDialog onClose={close} />}
        {dialog.kind === 'newWith' && <NewProjectDialog onClose={close} initialStart={dialog.start} initialExample={dialog.example} onCreated={dialog.onCreated} />}
        {dialog.kind === 'delete' && <DeleteProjectDialog onClose={close} />}
        {dialog.kind === 'trash' && <TrashDialog onClose={close} />}
        {dialog.kind === 'saveAs' && <SaveAsNewDialog onClose={close} />}
        {dialog.kind === 'storage' && <StorageDialog onClose={close} />}
        {dialog.kind === 'browser' && <BrowserProjectsDialog onClose={close} />}
        {dialog.kind === 'validation' && <DesignReviewDialog key={dialog.projectId} projectId={dialog.projectId} onClose={close} />}
      </div>
    );
  const analysis = typeof document !== 'undefined' ? document.querySelector<HTMLElement>('[data-analysis-window][open] [data-analysis-workspace]') : null;
  return analysis ? createPortal(content, analysis) : content;
}

function Buttons({ onClose, label, disabled, danger, busy }: { onClose: () => void; label: string; disabled?: boolean; danger?: boolean; busy?: boolean }) {
  const { t } = useI18n();
  return (
    <div className="row" style={{ gap: 6 }}>
      <span className="grow" />
      <button type="button" className="btn sm" onClick={onClose} data-project-cancel>{t('project.cancel')}</button>
      <button type="submit" className={`btn sm ${danger ? 'danger' : 'primary'}`} disabled={disabled || busy} data-project-confirm>{busy ? t('project.busy') : label}</button>
    </div>
  );
}

function NameInput({ id, value, onChange, error, showEmpty, suggestion, onSuggestion }: {
  id: string; value: string; onChange: (v: string) => void; error: ProjectNameError | null; showEmpty: boolean; suggestion?: string; onSuggestion?: (v: string) => void;
}) {
  const { t } = useI18n();
  const shown = error && (error !== 'empty' || showEmpty) ? error : null;
  return (
    <div className="field">
      <label htmlFor={id}>{t('project.field.name')}</label>
      <input id={id} type="text" value={value} data-autofocus data-project-name aria-invalid={shown ? true : undefined} aria-describedby={shown ? `${id}-err` : undefined}
        onChange={(e) => onChange(e.target.value)} onFocus={(e) => e.target.select()} />
      {shown && (
        <span id={`${id}-err`} className="hint project-name-error" role="alert" data-project-name-error={shown}>
          {nameErrorText(t, shown)}
          {shown === 'taken' && suggestion && onSuggestion && (
            <button type="button" className="btn ghost sm" onClick={() => onSuggestion(suggestion)}>{t('project.name.useSuggestion', { name: suggestion })}</button>
          )}
        </span>
      )}
    </div>
  );
}

function ServerError({ result }: { result: Extract<ProjectActionResult, { ok: false }> | null }) {
  const { t } = useI18n();
  if (!result || result.code?.startsWith('name-')) return null;
  return <p className="hint project-name-error" role="alert" style={{ margin: 0 }}>{t('project.toast.failed', { msg: result.message })}</p>;
}

type StartingPoint = 'empty' | 'example';

function NewProjectDialog({ onClose, initialStart = 'empty', initialExample, onCreated }: {
  onClose: () => void;
  initialStart?: StartingPoint;
  initialExample?: ExampleSelection;
  onCreated?: () => void;
}) {
  const { t, num } = useI18n();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const projects = useApp((s) => s.projects);
  const current = useApp((s) => s.project);
  const newProject = useApp((s) => s.newProject);
  const others = useMemo(() => (projects.some((p) => p.id === current.id) ? projects : [...projects, { id: current.id, name: current.name, updatedAt: '' }]), [projects, current.id, current.name]);
  const taken = useMemo(() => others.map((p) => p.name), [others]);
  const defaultFor = (s: StartingPoint, id: GpuExampleId, count: number) => {
    const e=findGpuExample(id)!;
    const name = s === 'empty' ? t('project.new.defaultEmpty') : t(e.accelerator?'project.new.defaultOtherExample':'project.new.defaultGpuExample', { model: e.name, gpus: num(count) });
    return uniqueProjectName(name, taken);
  };
  const defaultHallFor = (s: StartingPoint) => t(s === 'empty' ? 'project.new.defaultHall' : 'project.new.defaultExampleHall');
  const [start, setStart] = useState<StartingPoint>(initialStart);
  const [gpuExampleId, setGpuExampleId] = useState<GpuExampleId>(initialExample?.id ?? GPU_EXAMPLES[0].id);
  const [gpuCount, setGpuCount] = useState(initialExample?.count ?? GPU_EXAMPLES[0].sizes[0]);
  const example = findGpuExample(gpuExampleId)!;
  const sizing = gpuExampleSizing(gpuExampleId, gpuCount);
  // stream D (P4, DO-1): an empty site starts from a standards profile preset, the high-power 21-inch OU liquid preset preselected
  const [preset, setPreset] = useState<StandardsPresetId>(DEFAULT_NEW_PROJECT_PRESET);
  const [name, setName] = useState(() => defaultFor(initialStart, gpuExampleId, gpuCount));
  const [edited, setEdited] = useState(false);
  const [hallName, setHallName] = useState(() => defaultHallFor(initialStart));
  const [hallEdited, setHallEdited] = useState(false);
  const hallNameInvalid = !hallName.trim() || hallName.trim().length > 160;
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Extract<ProjectActionResult, { ok: false }> | null>(null);
  const localErr = projectNameError(name, others);
  const err: ProjectNameError | null = localErr ?? (failed?.code === 'name-taken' ? 'taken' : null);
  const pick = (s: StartingPoint) => {
    setStart(s);
    setFailed(null);
    if (!edited) setName(defaultFor(s, gpuExampleId, gpuCount));
    if (!hallEdited) setHallName(defaultHallFor(s));
  };
  const pickExample = (value: GpuExampleId) => {
    const count = findGpuExample(value)!.sizes[0];
    setGpuExampleId(value);
    setGpuCount(count);
    setFailed(null);
    if (!edited) setName(defaultFor('example', value, count));
    if (!hallEdited) setHallName(defaultHallFor('example'));
  };
  const pickGpuCount = (count: number) => {
    setGpuCount(count);
    setFailed(null);
    if (!edited) setName(defaultFor('example', gpuExampleId, count));
  };
  const submit = async () => {
    if (err || hallNameInvalid || busy) return;
    setBusy(true);
    setFailed(null);
    const template = start === 'example' ? 'gpu-example' : start;
    const r = await newProject({
      name, template,
      ...(start === 'example' ? { gpuExampleId, gpuCount } : {}),
      hallName: hallName.trim(),
      ...(start === 'empty' ? { preset } : {}),
    });
    setBusy(false);
    if (r.ok) {
      onClose();
      onCreated?.();
    }
    else setFailed(r);
  };
  const starts: { id: StartingPoint; label: string; hint: string }[] = [
    { id: 'empty', label: t('project.new.tplEmpty'), hint: t('project.new.tplEmptyHint') },
    { id: 'example', label: t('project.new.tplReference'), hint: t('project.new.tplReferenceHint') },
  ];
  return (
    <form ref={ref} className="modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-new-title" data-project-dialog="new" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 id="project-new-title">{t('project.new.title')}</h2>
      <NameInput id="project-new-name" value={name} onChange={(v) => { setName(v); setEdited(true); setFailed(null); }} error={err} showEmpty={edited}
        suggestion={failed?.suggestion ?? uniqueProjectName(name, taken)} onSuggestion={(v) => { setName(v); setEdited(true); setFailed(null); }} />
      <fieldset className="project-start" data-project-start disabled={busy}>
        <legend>{t('project.new.start')}</legend>
        {starts.map((s) => (
          <label key={s.id} data-start={s.id}>
            <input type="radio" name="project-start" value={s.id} checked={start === s.id} onChange={() => pick(s.id)} />
            <span>{s.label}</span>
            <span className="hint">{s.hint}</span>
          </label>
        ))}
      </fieldset>
      {start === 'example' && (
        <div className="project-gpu-example">
          <div className="field" data-project-example>
            <label htmlFor="project-new-example">{t('project.new.exampleVendor')}</label>
            <select id="project-new-example" value={gpuExampleId} disabled={busy} onChange={(event) => pickExample(event.target.value as GpuExampleId)}>
              {(['architecture','planning-study','equipment-spec','other'] as const).map(group=><optgroup key={group} label={t(`project.new.exampleGroup.${group}`)}>
                {GPU_EXAMPLES.filter(item=>(item.accelerator??item.referenceKind??'architecture')===group).map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
              </optgroup>)}
            </select>
          </div>
          <div className="field" data-project-gpu-count>
            <label htmlFor="project-new-gpu-count">{t(example.accelerator?'project.new.acceleratorCount':'project.new.gpuCount')}</label>
            <select id="project-new-gpu-count" value={gpuCount} disabled={busy} onChange={(event) => pickGpuCount(Number(event.target.value))}>
              {example.sizes.map((count) => {
                const size = gpuExampleSizing(example.id, count);
                return <option key={count} value={count}>{`${num(count)} ${example.accelerator?t('project.new.acceleratorUnit'):'GPU'}${size.clusterScale ? ` · ${size.suStudy?t('project.new.heliosSuStudy'):size.clusterScale.extension?`Arista ${t('project.new.extensionLimit')}`:`Arista Fig. ${size.clusterScale.figure}`} · ${size.clusterScale.planes}×${800/size.clusterScale.planesPerNic}G` : ''}${size.scalableUnits ? ` · ${size.scalableUnits} SU` : ''}`}</option>;
              })}
            </select>
          </div>
          <p className="hint">{t(`project.new.gpuSizing.${example.nodeKind}`, { nodes: num(sizing.nodes), racks: num(sizing.racks) })}</p>
          {sizing.amd && <p className="hint" data-mi3xx-design>{t(sizing.amd.scheduled ? 'project.new.amdScheduled' : sizing.amd.scalableUnits ? 'project.new.amdChassis' : 'project.new.amdSmall', { units: num(sizing.amd.scalableUnits ?? 0) })}</p>}
          {example.id === 'mi355x' && <p className="hint">{t('project.new.mi355xPlan')}</p>}
          <details className="modal-details" data-project-reference-details>
            <summary>{t('project.new.referenceDetails')}</summary>
            <div className="modal-details-body">
              {example.companionRack&&<p className="hint" data-project-companion-hint>{t('project.new.lpxStudyHint',{racks:num(example.companionRack.racksPerDu)})}</p>}
              {sizing.racks===1&&<p className="hint" data-project-aisle-hint>{t('project.new.singleRackAisle')}</p>}
              {example.id==='helios-mi455x'&&<p className="hint" data-project-cluster-hint>{t(sizing.suStudy?'project.new.heliosSuStudyHint':'project.new.heliosClusterHint')}</p>}
              <p className="hint"><a href={example.reference.url} target="_blank" rel="noreferrer">{example.reference.title}</a>{' · '}{t('project.new.referenceChecked', { date: example.reference.checkedAt })}</p>
              <p className="hint">{t('project.new.gpuExampleHint')}</p>
            </div>
          </details>
        </div>
      )}
      {start === 'empty' && (
        <>
          <label className="field" data-project-preset>
            <span>{t('project.new.preset')}</span>
            <select value={preset} onChange={(e) => setPreset(e.target.value as StandardsPresetId)}>
              {STANDARDS_PRESET_IDS.map((id) => <option key={id} value={id}>{t(`project.new.preset.${id}`)}</option>)}
            </select>
            <span className="hint">{t('project.new.presetHint')}</span>
          </label>
          <details className="modal-details" data-project-preset-details>
            <summary>{t('standards.ui.wizard.summary')}</summary>
            <div className="modal-details-body"><PresetSummary preset={preset} heading={false} /></div>
          </details>
        </>
      )}
      {/* The first hall can be named here, but nothing depends on the name yet: it is an option, not a question. */}
      <details className="modal-details" data-project-options>
        <summary>{t('project.new.moreOptions')}</summary>
        <div className="modal-details-body">
          <div className="field">
            <label htmlFor="project-new-hall-name">{t('project.new.hallName')}</label>
            <input id="project-new-hall-name" type="text" value={hallName} maxLength={160} data-project-hall-name aria-invalid={hallNameInvalid || undefined} aria-describedby={hallNameInvalid ? 'project-new-hall-error' : undefined} onChange={e=>{setHallName(e.target.value);setHallEdited(true);}} />
            {hallNameInvalid && <span id="project-new-hall-error" className="hint project-name-error" role="alert">{t('project.new.hallNameError')}</span>}
            <span className="hint">{t('project.new.note')}</span>
          </div>
        </div>
      </details>
      <ServerError result={failed} />
      <Buttons onClose={onClose} label={t('project.new.confirm')} disabled={!!err || hallNameInvalid} busy={busy} />
    </form>
  );
}

/** stream E (P5, DO-1): what the chosen standards profile preset sets, in plain labels (no internal keys). */
function PresetSummary({ preset, heading = true }: { preset: StandardsPresetId; heading?: boolean }) {
  const { t } = useI18n();
  const p = STANDARDS_PRESETS[preset];
  const rows: [string, string][] = [
    [t('standards.ui.field.rackForm'), t(`standards.rackForm.${p.rackForm}`)],
    [t('standards.ui.field.rackPower'), t(`standards.rackPower.${p.rackPower}`)],
    [t('standards.ui.field.connector'), t(`standards.connector.${p.liquid.connector}`)],
    [t('standards.ui.field.cduClass'), t(`standards.cduClass.${p.liquid.cduClass}`)],
    [t('standards.ui.field.air'), t(`standards.air.${p.air}`)],
    [t('standards.ui.field.facilityPrecheck'), t(`standards.facilityPrecheck.${p.facilityPrecheck ?? 'off'}`)],
  ];
  return (
    <div className="hint" data-project-preset-summary={preset} style={{ margin: '-2px 0 4px' }}>
      {heading && <div>{t('standards.ui.wizard.summary')}:</div>}
      <ul style={{ margin: '2px 0', paddingLeft: 18 }}>{rows.map(([k, v]) => <li key={k}>{k}: {v}</li>)}</ul>
      <div>{t('standards.ui.wizard.defaults')}</div>
    </div>
  );
}

function DeleteProjectDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const project = useApp((s) => s.project);
  const projects = useApp((s) => s.projects);
  const online = useApp((s) => s.serverOnline);
  const admin = useApp((s) => s.projectAdmin);
  const deleteProject = useApp((s) => s.deleteProject);
  const readOnly = useReadOnly();
  const lock = useCollab((s) => s.lock);
  const [targetId] = useState(project.id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if(project.id!==targetId)onClose(); }, [project.id,targetId,onClose]);
  const count = new Set([...projects.map((p) => p.id), project.id]).size;
  const reason = deleteBlockReason({ online, admin, readOnly, projectCount: count });
  const reasonText = reason === 'locked' ? t('project.delete.reason.locked', { name: lock?.holder ?? '?' }) : reason ? t(`project.delete.reason.${reason}`) : null;

  const submit = async () => {
    if (reason || busy || project.id!==targetId) return;
    setBusy(true);
    setError(null);
    const r = await deleteProject(targetId);
    setBusy(false);
    if (r.ok) return onClose();
    setError(r.code === 'locked' ? t('project.delete.reason.locked', { name: r.holder ?? '?' }) : r.code === 'last-project' ? t('project.delete.reason.last') : t('project.toast.failed', { msg: r.message }));
  };

  return (
    <form ref={ref} className="modal project-modal" role="alertdialog" aria-modal="true" aria-labelledby="project-delete-title" aria-describedby="project-delete-recover" data-project-dialog="delete"
      onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 id="project-delete-title">{t('project.delete.title')}</h2>
      <div className="secondary" style={{ fontSize: 12.5 }}>{t('project.delete.intro')}</div>
      <div className="project-delete-name" data-project-delete-name>{project.name}</div>
      <p id="project-delete-recover" className="hint" style={{ margin: 0 }}>{t('project.delete.recover')}</p>
      {reasonText && <p className="hint project-name-error" role="alert" data-project-delete-reason={reason} style={{ margin: 0 }}>{reasonText}</p>}
      {error && <p className="hint project-name-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <Buttons onClose={onClose} label={t('project.delete.confirm')} disabled={!!reason || project.id!==targetId} busy={busy} danger />
    </form>
  );
}

function TrashDialog({ onClose }: { onClose: () => void }) {
  const { t, num, date } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onClose);
  const trash = useApp((s) => s.trash);
  const restoreProject = useApp((s) => s.restoreProject);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // backlog T3 (8): permanent removal — "Empty trash" or "older than N days", each behind an explicit confirmation step
  const purgeTrash = useApp((s) => s.purgeTrash);
  const [days, setDays] = useState(30);
  const [confirm, setConfirm] = useState<{ kind: 'all' } | { kind: 'older'; days: number; n: number } | null>(null);
  const olderCount = (d: number) => trash.filter((m) => Date.parse(m.deletedAt) < Date.now() - d * 86_400_000).length;
  const purge = async () => {
    if (!confirm) return;
    setBusy('purge');
    setError(null);
    const r = await purgeTrash(confirm.kind === 'all' ? undefined : confirm.days);
    setBusy(null);
    setConfirm(null);
    if (r.ok) useApp.getState().notify(t('project.trash.purged', { n: num(r.removed) }), 'ok');
    else setError(t('project.toast.failed', { msg: r.message }));
  };
  useEffect(() => {
    void useApp.getState().refreshTrash();
  }, []);
  const restore = async (entry: string) => {
    setBusy(entry);
    setError(null);
    const r = await restoreProject(entry);
    setBusy(null);
    if (r.ok) onClose();
    else setError(t('project.toast.failed', { msg: r.message }));
  };
  return (
    <div ref={ref} className="modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-trash-title" data-project-dialog="trash">
      <h2 id="project-trash-title">{t('project.trash.title')}</h2>
      <p className="hint" style={{ margin: 0 }}>{t('project.trash.intro')}</p>
      {trash.length === 0 ? (
        <p className="secondary" style={{ margin: 0 }}>{t('project.trash.empty')}</p>
      ) : (
        <ul className="project-trash-list">
          {trash.map((m) => (
            <li key={m.entry} data-trash-entry={m.entry}>
              <div>
                <div className="project-trash-name" title={m.name}>{m.name}</div>
                <div className="hint">{t('project.trash.stats', { halls: t('project.unit.halls', { n: num(m.halls) }), gpus: t('project.unit.gpus', { n: num(m.gpus) }), versions: t('project.unit.versions', { n: num(m.versions) }) })}</div>
                <div className="hint">{m.deletedBy ? t('project.trash.deleted', { when: date(m.deletedAt), who: m.deletedBy }) : t('project.trash.deletedNoAuthor', { when: date(m.deletedAt) })}</div>
              </div>
              <button type="button" className="btn sm" disabled={!!busy} data-trash-restore onClick={() => void restore(m.entry)}>
                <Icon name="undo" size={13} />{busy === m.entry ? t('project.busy') : t('project.trash.restore')}
              </button>
            </li>
          ))}
        </ul>
      )}
      {trash.length > 0 && !confirm && (
        <div className="row" style={{ flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }} data-trash-purge>
          <button type="button" className="btn danger sm" disabled={!!busy} data-trash-empty onClick={() => setConfirm({ kind: 'all' })}>{t('project.trash.emptyAll')}</button>
          <span className="grow" />
          <label className="field" style={{ margin: 0 }}>
            <span>{t('project.trash.olderLabel')}</span>
            <input type="number" min={0} max={3650} step={1} value={days} data-trash-days style={{ width: 90 }} onChange={(e) => setDays(Math.max(0, Math.min(3650, Math.floor(Number(e.target.value) || 0))))} />
          </label>
          <button type="button" className="btn sm" disabled={!!busy} data-trash-older onClick={() => {
            const n = olderCount(days);
            if (n === 0) setError(t('project.trash.purgeNone', { days: t('project.unit.days', { n: num(days) }) }));
            else { setError(null); setConfirm({ kind: 'older', days, n }); }
          }}>{t('project.trash.purgeOlder')}</button>
        </div>
      )}
      {confirm && (
        <div className="callout warn" role="alertdialog" aria-labelledby="project-trash-confirm" data-trash-confirm={confirm.kind}>
          <p id="project-trash-confirm" style={{ margin: 0 }}>
            {confirm.kind === 'all' ? t('project.trash.emptyConfirm', { n: num(trash.length) }) : t('project.trash.purgeConfirm', { n: num(confirm.n), days: t('project.unit.days', { n: num(confirm.days) }) })}
          </p>
          <div className="row" style={{ marginTop: 8 }}>
            <span className="grow" />
            <button type="button" className="btn sm" disabled={busy === 'purge'} onClick={() => setConfirm(null)} data-trash-confirm-cancel>{t('project.trash.cancel')}</button>
            <button type="button" className="btn danger sm" disabled={busy === 'purge'} onClick={() => void purge()} data-trash-confirm-ok>{busy === 'purge' ? t('project.busy') : t('project.trash.confirmDelete')}</button>
          </div>
        </div>
      )}
      {error && <p className="hint project-name-error" role="alert" style={{ margin: 0 }}>{error}</p>}
      <div className="row"><span className="grow" /><button type="button" className="btn sm" onClick={onClose} data-project-cancel>{t('project.close')}</button></div>
    </div>
  );
}

function BrowserProjectsDialog({ onClose }: { onClose: () => void }) {
  const { t, date, num } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  useModal(ref, onClose);
  const projects = useApp(state => state.projects);
  const browserProjects = useApp(state => state.browserProjects);
  const online = useApp(state => state.serverOnline);
  const activeId = useApp(state => state.project.id);
  const [selected, setSelected] = useState(activeId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<BrowserProjectSummary>();
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const projectId = projects.some(project => project.id === selected) ? selected : projects[0]?.id ?? '';
  const entries = [...browserProjects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const rowKey = (entry: BrowserProjectSummary) => `${entry.kind}/${entry.id}/${entry.savedAttempt ?? entry.updatedAt}`;
  const perform = async (action: () => Promise<ProjectActionResult>) => {
    setBusy(true);
    setError('');
    try {
      const result = await action();
      if (!result.ok) setError(result.message);
    } finally { setBusy(false); }
  };
  const showSize = (entry: BrowserProjectSummary) => perform(async () => {
    const project = entry.kind === 'offline' ? await readOfflineProject(entry.id) : (await readProjectDraft(entry.id))?.project;
    if (!project) return { ok: false, message: t('project.browser.unavailable') };
    const bytes = new Blob([JSON.stringify(project)]).size;
    setSizes(previous => ({ ...previous, [rowKey(entry)]: bytes }));
    return { ok: true };
  });

  return <div ref={ref} className="modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-browser-title" data-project-dialog="browser">
    <h2 id="project-browser-title">{t('project.browser.title')}</h2>
    {online && projects.length > 0 && <div className="project-browser-pin">
      <label htmlFor="project-browser-pin-select">{t('project.browser.choose')}</label>
      <div className="row">
        <select id="project-browser-pin-select" value={projectId} disabled={busy || !!confirm} onChange={event => setSelected(event.target.value)}>
          {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
        </select>
        <button type="button" className="btn sm" disabled={busy || !!confirm} data-browser-pin onClick={() => void perform(() => useApp.getState().pinBrowserProject(projectId))}>
          {t(browserProjects.some(entry => entry.id === projectId && entry.kind === 'offline') ? 'project.browser.updatePin' : 'project.browser.pin')}
        </button>
      </div>
    </div>}
    {entries.length ? <ul className="project-trash-list project-browser-list">{entries.map(entry => {
      const key = rowKey(entry);
      const bytes = sizes[key];
      return <li key={key} data-browser-entry={entry.id} data-browser-kind={entry.kind}>
        <div><div className="project-trash-name" title={entry.name}>{entry.name}</div>
          <div className="hint">{t(`project.browser.kind.${entry.kind}`)} · {date(entry.updatedAt)}</div>
          {bytes !== undefined && <div className="hint">{t('project.browser.size', { value: num(bytes / (bytes >= 1048576 ? 1048576 : 1024), 2), unit: bytes >= 1048576 ? 'MiB' : 'KiB' })}</div>}
        </div>
        <div className="row wrap">
          <button type="button" className="btn sm" disabled={busy || !!confirm} onClick={() => {
            void useApp.getState().openProject(entry.id, { name: entry.name, browser: entry.kind === 'offline' ? 'offline' : 'draft' });
            onClose();
          }}>{t('project.browser.open')}</button>
          {bytes === undefined && <button type="button" className="btn sm" disabled={busy || !!confirm} onClick={() => void showSize(entry)}>{t('project.browser.showSize')}</button>}
          <button type="button" className="btn sm" disabled={busy || !!confirm} onClick={() => { setError(''); setConfirm(entry); }}>{t('project.browser.remove')}</button>
        </div>
      </li>;
    })}</ul> : <p className="hint">{t('project.browser.empty')}</p>}
    {confirm && <div className="callout warn" role="alertdialog" aria-labelledby="project-browser-remove">
      <p id="project-browser-remove">
        {t('project.browser.confirm', { name: confirm.name })}
        <br />
        {t(confirm.kind === 'offline' ? 'project.browser.confirmOffline' : confirm.kind === 'copy' ? 'project.browser.confirmCopy' : 'project.browser.confirmDraft')}
      </p>
      <div className="row"><span className="grow" />
        <button type="button" className="btn sm" disabled={busy} onClick={() => setConfirm(undefined)}>{t('project.cancel')}</button>
        <button type="button" className="btn danger sm" disabled={busy} data-browser-confirm-remove onClick={() => void perform(async () => {
          const result = await useApp.getState().removeBrowserProject(confirm);
          setConfirm(undefined);
          return result;
        })}>{t('project.browser.remove')}</button>
      </div>
    </div>}
    {error && <p className="hint project-name-error" role="alert">{error}</p>}
    <div className="row"><span className="grow" /><button type="button" className="btn sm" disabled={busy} onClick={onClose}>{t('project.close')}</button></div>
  </div>;
}

function SaveAsNewDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const project = useApp((s) => s.project);
  const projects = useApp((s) => s.projects);
  const saveAsNewProject = useApp((s) => s.saveAsNewProject);
  const others = useMemo(() => (projects.some((p) => p.id === project.id) ? projects : [...projects, { id: project.id, name: project.name, updatedAt: '' }]), [projects, project.id, project.name]);
  const taken = useMemo(() => others.map((p) => p.name), [others]);
  const [name, setName] = useState(() => copyProjectName(project.name, taken, t('project.saveAs.copyWord')));
  const [client, setClient] = useState(project.client ?? '');
  const [description, setDescription] = useState(project.description ?? '');
  const [siteName, setSiteName] = useState(project.site.name);
  const [siteLocation, setSiteLocation] = useState(project.site.location);
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<Extract<ProjectActionResult, { ok: false }> | null>(null);
  const err: ProjectNameError | null = projectNameError(name, others) ?? (failed?.code === 'name-taken' ? 'taken' : null);
  const submit = async () => {
    if (err || busy) return;
    setBusy(true);
    setFailed(null);
    const r = await saveAsNewProject({ name, client, description, siteName, siteLocation });
    setBusy(false);
    if (r.ok) onClose();
    else setFailed(r);
  };
  const field = (id: string, label: string, value: string, set: (v: string) => void): ReactNode => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input id={id} type="text" value={value} onChange={(e) => set(e.target.value)} data-save-as-field={id} />
    </div>
  );
  return (
    <form ref={ref} className="modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-saveas-title" data-project-dialog="saveAs" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <h2 id="project-saveas-title">{t('project.saveAs.title')}</h2>
      <p className="hint" style={{ margin: 0 }}>{t('project.saveAs.help', { name: project.name })}</p>
      <NameInput id="project-saveas-name" value={name} onChange={(v) => { setName(v); setEdited(true); setFailed(null); }} error={err} showEmpty={edited}
        suggestion={failed?.suggestion ?? uniqueProjectName(name, taken)} onSuggestion={(v) => { setName(v); setFailed(null); }} />
      {field('project-saveas-client', t('project.field.client'), client, setClient)}
      {field('project-saveas-site', t('project.field.siteName'), siteName, setSiteName)}
      {field('project-saveas-location', t('project.field.location'), siteLocation, setSiteLocation)}
      {field('project-saveas-description', t('project.field.description'), description, setDescription)}
      <ServerError result={failed} />
      <Buttons onClose={onClose} label={t('project.saveAs.confirm')} disabled={!!err} busy={busy} />
    </form>
  );
}

// ─────────── storage settings (project folder) ───────────

/** Show / change the project storage folder (GET/PUT /api/settings/data-dir). The setting applies on the next
 *  server start: the desktop shell watches the file and restarts + reloads automatically (autoRestart), the
 *  plain server edition shows the restart steps. Existing projects are never moved. */
function StorageDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const ref = useRef<HTMLFormElement>(null);
  useModal(ref, onClose);
  const [phase, setPhase] = useState<'loading' | 'editing' | 'busy' | 'applied'>('loading');
  const [info, setInfo] = useState<DataDirSettings | null>(null);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState(false);
  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const s = await api.getDataDirSettings();
        if (!active) return;
        setInfo(s);
        setValue(s.override ?? s.dataDir);
      } catch (e) {
        if (!active) return;
        setError(apiErrorInfo(e).message);
      }
      if (active) setPhase('editing');
    })();
    return () => { active = false; };
  }, []);
  const dirty = !!info && value.trim() !== (info.override ?? info.dataDir);
  const apply = async (dir: string | null) => {
    if (phase === 'busy') return;
    setPhase('busy');
    setError(null);
    try {
      await api.setDataDirSettings(dir);
      setPhase('applied');
    } catch (e) {
      setError(apiErrorInfo(e).message);
      setPhase('editing');
    }
  };
  const sourceHint = info ? t(`project.storage.source.${info.source === 'option' ? 'default' : info.source}`) : '';
  return (
    <>
      <form ref={ref} className="modal project-modal storage-modal" role="dialog" aria-modal="true" aria-labelledby="project-storage-title" data-project-dialog="storage"
        onSubmit={(e) => { e.preventDefault(); if (phase === 'applied') onClose(); else if (dirty) void apply(value.trim()); }}>
        <h2 id="project-storage-title">{t('project.storage.title')}</h2>
        {phase === 'applied' ? (
          <>
            <p style={{ margin: 0 }}>{info?.autoRestart ? t('project.storage.restarting') : t('project.storage.restart')}</p>
            {info?.envSet && !info?.autoRestart && <p className="hint" style={{ margin: 0 }}>{t('project.storage.envPrecedence')}</p>}
            <div className="row" style={{ gap: 6 }}>
              <span className="grow" />
              <button type="button" className="btn sm primary" data-project-confirm onClick={onClose}>{t('project.close')}</button>
            </div>
          </>
        ) : (
          <>
            {info && (
              <div className="field">
                <label>{t('project.storage.current')}</label>
                <code className="project-storage-path" data-storage-current>{info.dataDir}</code>
                <span className="hint">{sourceHint}</span>
              </div>
            )}
            <div className="field">
              <label htmlFor="project-storage-dir">{t('project.storage.field')}</label>
              <div className="row">
                <input id="project-storage-dir" type="text" value={value} spellCheck={false} data-storage-dir disabled={phase === 'loading'}
                  onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.target.select()} />
                <button type="button" className="btn sm" style={{ flexShrink: 0 }} disabled={phase === 'loading'} title={t('project.storage.browse.title')} onClick={() => setBrowsing(true)} data-storage-browse>
                  {t('project.storage.browse.button')}
                </button>
              </div>
              <span className="hint">{t('project.storage.fieldHint')}</span>
            </div>
            <p className="hint" style={{ margin: 0 }}>{t('project.storage.note')}</p>
            {error && <p className="hint project-name-error" role="alert" data-storage-error>{error}</p>}
            {info?.override && phase !== 'busy' && (
              <button type="button" className="btn ghost sm" data-storage-reset onClick={() => void apply(null)}>{t('project.storage.reset')}</button>
            )}
            <Buttons onClose={onClose} label={t('project.storage.apply')} disabled={!dirty} busy={phase === 'busy'} />
          </>
        )}
      </form>
      {browsing && (
        <div className="modal-backdrop" data-folder-backdrop onMouseDown={(e) => { if (e.target === e.currentTarget) setBrowsing(false); }}>
          <FolderBrowser
            initialPath={value || info?.dataDir}
            onPick={(p) => { setValue(p); setError(null); }}
            onClose={() => setBrowsing(false)}
          />
        </div>
      )}
    </>
  );
}

// ─────────── Site panel: project identity ───────────

export function ProjectIdentitySection() {
  const { t } = useI18n();
  const project = useApp((s) => s.project);
  const projects = useApp((s) => s.projects);
  const online = useApp((s) => s.serverOnline);
  const admin = useApp((s) => s.projectAdmin);
  const update = useApp((s) => s.update);
  const openDialog = useProjectDialog((s) => s.open);
  const [name, setName] = useState(project.name);
  useEffect(() => setName(project.name), [project.name, project.id]);
  const err = projectNameError(name, online ? projects : [], project.id);
  const commit = () => {
    if (err) return;
    const clean = cleanProjectName(name);
    if (clean !== project.name) update((d) => { d.name = clean; });
    setName(clean);
  };
  const canCopy = online && admin;
  return (
    <Section
      title={t('project.section.title')}
      actions={
        <button className="btn sm" data-ro-allow data-save-as-new disabled={!canCopy} title={canCopy ? t('project.section.saveAsHint') : t('project.section.offlineHint')} onClick={() => openDialog({ kind: 'saveAs' })}>
          <Icon name="copy" size={13} />{t('project.section.saveAs')}
        </button>
      }
    >
      <div className="project-identity">
        <div className="field wide">
          <label htmlFor="site-project-name">{t('project.field.name')}</label>
            <input id="site-project-name" type="text" value={name} data-project-rename aria-invalid={err ? true : undefined} aria-describedby="site-project-name-hint"
              onChange={(e) => setName(e.target.value)} onBlur={commit}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                if (e.key === 'Escape') setName(project.name);
              }} />
            {err ? (
              <span id="site-project-name-hint" className="hint project-name-error" role="alert" data-project-name-error={err}>{nameErrorText(t, err)}</span>
            ) : (
              <span id="site-project-name-hint" className="hint">{t('project.section.nameHint')}</span>
            )}
        </div>
        <div className="fields-2">
          <div>
            <TextField label={t('project.field.client')} value={project.client ?? ''} onChange={(v) => update((d) => { d.client = v; })} />
          </div>
          <div>
            <TextField label={t('project.field.description')} value={project.description ?? ''} onChange={(v) => update((d) => { d.description = v; })} />
          </div>
        </div>
      </div>
      <p className="hint" style={{ marginTop: 0 }}>{canCopy ? t('project.section.saveAsHint') : t('project.section.offlineHint')}</p>
    </Section>
  );
}
