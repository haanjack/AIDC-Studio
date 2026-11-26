import { useEffect, useMemo, useRef, useState } from 'react';
import { cleanProjectName, copyProjectName, projectNameError, PROJECT_NAME_MAX, type Project } from '@aidc/core';
import { api } from '../app/api.ts';
import { parseProjectFile, projectFileChanges } from '../app/projectImport.ts';
import { apiErrorInfo } from '../app/projectMenu.ts';
import { useI18n } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import { useModal } from './useModal.ts';

export function ProjectImportDialog({ file, onClose }: { file: File; onClose: () => void }) {
  const { t, date } = useI18n();
  const projects = useApp(s => s.projects);
  const browserCopies = useApp(s => s.browserCopies);
  const online = useApp(s => s.serverOnline);
  const [imported, setImported] = useState<Project>();
  const [current, setCurrent] = useState<Project>();
  const [name, setName] = useState('');
  const copyWord = t('project.saveAs.copyWord');
  const [restore, setRestore] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  const root = useRef<HTMLFormElement>(null);
  const close = () => { if (!inFlight.current) onClose(); };
  useModal(root, close);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      const parsed = parseProjectFile(await file.text());
      if (controller.signal.aborted) return;
      if (!parsed) { setError(t('docs.project.notProject')); return; }
      if ('field' in parsed) {
        setError(parsed.field === '$' ? t('docs.project.notProject') : t('project.import.invalidField', { field: parsed.field }));
        return;
      }
      const project = parsed.project;
      const state = useApp.getState();
      const existing = [...state.projects, ...state.browserCopies];
      const originalName = cleanProjectName(project.name) || t('project.import.defaultName');
      const proposed = [...originalName].slice(0, PROJECT_NAME_MAX).join('');
      setName(projectNameError(proposed, existing) ? copyProjectName(proposed, existing.map(p => p.name), copyWord) : proposed);
      setImported(project);
      if (!useApp.getState().serverOnline) return;
      try {
        const saved = await api.inspectProject(project.id, controller.signal);
        if (!controller.signal.aborted) setCurrent(saved);
      } catch (cause) {
        if (!controller.signal.aborted && apiErrorInfo(cause).status !== 404) setError(t('project.import.readFailed'));
      }
    })().catch(() => { if (!controller.signal.aborted) setError(t('docs.project.notProject')); });
    return () => controller.abort();
  }, [file, copyWord, t]);

  const changes = useMemo(() => restore && current && imported ? projectFileChanges(current, imported) : undefined, [restore, current, imported]);
  const nameError = projectNameError(name, [...projects, ...browserCopies]);
  const nameMessage = nameError === 'taken' ? t('project.name.taken')
    : nameError === 'too-long' ? t('project.name.tooLong', { max: PROJECT_NAME_MAX }) : t('project.name.empty');
  const canRestore = changes && (changes.added || changes.removed || changes.changed || changes.areas.length);

  const submit = async () => {
    if (!imported || inFlight.current || (restore ? !current || !canRestore || !online : !!nameError)) return;
    inFlight.current = true;
    setBusy(true);
    setError('');
    try {
      const result = await useApp.getState().importProject(imported, restore && current ? { revision: current.updatedAt } : { name: cleanProjectName(name) });
      if (result.ok) { onClose(); return; }
      if (result.code === 'import-revision-changed' || result.code === 'not-found') {
        setRestore(false);
        setCurrent(await api.inspectProject(imported.id).catch(() => undefined));
        setError(t('project.import.changedSinceReview'));
      } else if (result.code === 'locked') setError(t('project.import.locked'));
      else if (result.code === 'name-taken') {
        if (result.suggestion) setName(result.suggestion);
        setError(t('project.import.nameTaken'));
      } else setError(result.message);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };

  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <form ref={root} className="modal project-modal" role="dialog" aria-modal="true" aria-labelledby="project-import-title"
      data-project-dialog="import" onSubmit={event => { event.preventDefault(); void submit(); }}>
      <h2 id="project-import-title">{t(restore ? 'project.import.restoreTitle' : 'project.import.title')}</h2>
      <p className="hint" style={{ overflowWrap: 'anywhere' }}>{file.name}</p>
      {!imported && !error && <p role="status">{t('project.import.reading')}</p>}
      {imported && !restore && <>
        <p className="hint">{t('project.import.copyHint')}</p>
        <label className="field"><span>{t('project.import.copyName')}</span>
          <input value={name} disabled={busy} onChange={event => setName(event.target.value)} aria-invalid={!!nameError} />
        </label>
        {nameError && <p className="hint project-name-error">{nameMessage}</p>}
        {current && online && <button type="button" className="btn ghost sm project-import-review" disabled={busy} onClick={() => { setRestore(true); setError(''); }}>
          {t('project.import.reviewRestore')}
        </button>}
      </>}
      {restore && current && changes && <>
        <p><strong>{current.name}</strong><br/><span className="hint">{t('project.import.savedAt', { date: date(current.updatedAt) })}</span>
          {imported && Number.isFinite(Date.parse(imported.updatedAt)) && <><br/><span className="hint">{t('project.import.fileSavedAt', { date: date(imported.updatedAt) })}</span></>}
        </p>
        {canRestore ? <>
          <p>{t('project.import.backupHint')}</p>
          <ul className="project-import-changes" data-project-import-diff>
            {!!(changes.added || changes.removed || changes.changed) && <li>{t('project.import.equipmentDiff', { added: changes.added, removed: changes.removed, changed: changes.changed })}</li>}
            {changes.areas.map(area => <li key={area}>{t(`project.import.area.${area}`)}</li>)}
            {changes.renamedHalls.map(({ id, from, to }) => <li key={id}>{t('project.import.hallNameDiff', { from, to })}</li>)}
          </ul>
        </> : <p className="hint">{t('project.import.noChanges')}</p>}
      </>}
      {error && <p role="alert" className="project-name-error">{error}</p>}
      <div className="row wrap">
        <span className="grow"/>
        <button type="button" className="btn sm" data-autofocus disabled={busy} onClick={restore ? () => { setRestore(false); setError(''); } : close}>
          {t(restore ? 'project.import.back' : 'project.cancel')}
        </button>
        {imported && <button type="submit" className={`btn sm ${restore ? 'danger' : 'primary'}`} disabled={busy || (restore ? !canRestore || !online : !!nameError)}>
          {t(busy ? 'project.busy' : restore ? 'project.import.restoreAction' : 'project.import.copyAction')}
        </button>}
      </div>
    </form>
  </div>;
}
