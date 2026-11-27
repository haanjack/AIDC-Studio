import { useMemo, useRef, useState } from 'react';
import { acceptanceDesignFingerprint, acceptanceRunKey, buildComputeInventory, cableViewRows, readAcceptanceResult,
  storedAcceptanceRuns, usesCableRunExport, type Project, type ProjectAnalysis } from '@aidc/core';
import { useI18n } from '../i18n/index.ts';
import { useApp } from '../store/appStore.ts';
import { useReadOnly } from '../ui/Collab.tsx';
import { DataTable } from '../ui/controls.tsx';
import { CableRoutePreview } from './CableRoutePreview.tsx';
import './operationsRehearsal.css';

export function AcceptanceResults({ project, analysis }: { project: Project; analysis: ProjectAnalysis | null }) {
  const { t, num } = useI18n();
  const update = useApp(state => state.update);
  const readOnly = useReadOnly();
  const file = useRef<HTMLInputElement>(null);
  const [selected, setSelected] = useState('');
  const [error, setError] = useState('');
  const [cableId, setCableId] = useState('');
  const runs = useMemo(() => storedAcceptanceRuns(project.acceptanceRuns), [project.acceptanceRuns]);
  const active = runs.find(run => acceptanceRunKey(run) === selected) ?? runs.at(-1);
  const fingerprint = useMemo(() => active?.designFingerprint ? acceptanceDesignFingerprint(project) : undefined, [project, active?.designFingerprint]);
  const aligned = active?.projectId === project.id && active.designFingerprint === fingerprint;
  const software = active?.evidenceKind === 'software-rdma';
  const canLocate = aligned && !software;
  const nodes = useMemo(() => canLocate && active?.failedHosts.length
    ? new Map(buildComputeInventory(project).flatMap(scope => scope.nodes.map(node => [node.hostname, node] as const))) : new Map(),
  [project, canLocate, active?.failedHosts.length]);
  const cable = useMemo(() => cableId && canLocate && analysis && !usesCableRunExport(analysis)
    ? cableViewRows(project, analysis).find(row => row.cableId === cableId && row.state === 'active') : undefined,
  [cableId, canLocate, analysis, project]);

  const receive = async (source: File) => {
    setError('');
    try {
      if (source.size > 4 * 1024 * 1024) throw new Error('acceptance-size');
      const run = readAcceptanceResult(JSON.parse(await source.text()), project.id);
      if (useApp.getState().project.id !== project.id) return;
      const key = acceptanceRunKey(run);
      update(draft => {
        draft.acceptanceRuns = [...storedAcceptanceRuns(draft.acceptanceRuns).filter(other => acceptanceRunKey(other) !== key), run].slice(-25);
      });
      setSelected(key);
      setCableId('');
    } catch (cause) {
      const code = cause instanceof Error ? cause.message : '';
      setError(code === 'acceptance-project' ? 'docs.acceptance.wrongProject'
        : code === 'acceptance-size' ? 'docs.acceptance.size' : 'docs.acceptance.invalid');
    }
  };
  const reviewRack = (id: string) => {
    const app = useApp.getState();
    const rack = app.project.equipment.find(item => item.id === id);
    if (!rack) return;
    app.setHall(rack.hallId);
    app.setPage('layout');
    app.setSelection([id]);
  };

  return <section className="acceptance-results" data-acceptance-results>
    <h4>{t('docs.acceptance.title')}</h4>
    <div className="row wrap">
      <button className="btn sm" disabled={readOnly} onClick={() => file.current?.click()}>{t('docs.acceptance.import')}</button>
      <input ref={file} hidden type="file" aria-label={t('docs.acceptance.import')} accept=".json,application/json"
        onChange={e => { const source = e.target.files?.[0]; e.target.value = ''; if (source) void receive(source); }} />
      {active && <select data-ro-allow aria-label={t('docs.acceptance.run')} value={acceptanceRunKey(active)}
        onChange={e => { setSelected(e.target.value); setCableId(''); }}>
        {[...runs].reverse().map(run => <option key={acceptanceRunKey(run)} value={acceptanceRunKey(run)}>
          {run.runId} · {run.scopeName ?? t('docs.acceptance.legacy')}
        </option>)}
      </select>}
    </div>
    {error && <p role="alert" className="workload-result-warning">{t(error)}</p>}
    {!active && <p className="hint">{t('docs.acceptance.empty')}</p>}
    {active && <>
      <p className="hint" role="status">{t(software ? 'docs.acceptance.software'
        : aligned ? 'docs.acceptance.matched' : active.designFingerprint ? 'docs.acceptance.older' : 'docs.acceptance.legacy')}</p>
      <p className="hint">{t('docs.acceptance.counts', {
        passed: num(active.checks.filter(check => check.pass === true).length),
        failed: num(active.checks.filter(check => check.pass === false).length),
        pending: num(active.checks.filter(check => check.pass === null).length),
      })}</p>
      <DataTable columns={[
        { key: 'id', header: t('docs.acceptance.check'), render: item => <><code>{item.id}</code>
          {item.note && <div className="hint">{item.note}</div>}</> },
        { key: 'result', header: t('docs.acceptance.result'), render: item => t(item.pass === true ? 'docs.acceptance.pass'
          : item.pass === false ? 'docs.acceptance.fail' : 'docs.acceptance.pending') },
        { key: 'measured', header: t('docs.acceptance.measured'), render: item => item.measured ?? '—' },
      ]} rows={active.checks.map((check, index) => ({ ...check, key: `${check.id}-${index}` }))} rowKey={item => item.key} maxHeight="216px" />
      {!!active.failedHosts.length && <details>
        <summary>{t('docs.acceptance.hosts', { n: num(active.failedHosts.length) })}</summary>
        <div className="acceptance-items">{active.failedHosts.slice(0, 500).map(name => {
          const node = nodes.get(name);
          return node ? <button key={name} className="btn sm" data-ro-allow onClick={() => reviewRack(node.rackId)}>{name}</button>
            : <code key={name}>{name}</code>;
        })}</div>
      </details>}
      {!!active.failedCables.length && <details open={cableId ? true : undefined}>
        <summary>{t('docs.acceptance.cables', { n: num(active.failedCables.length) })}</summary>
        <div className="acceptance-items">{active.failedCables.slice(0, 500).map(id => canLocate && analysis && !usesCableRunExport(analysis)
          ? <button key={id} className="btn sm" data-ro-allow aria-pressed={id === cableId} onClick={() => setCableId(id === cableId ? '' : id)}>{id}</button>
          : <code key={id}>{id}</code>)}</div>
      </details>}
      {cable && analysis && <CableRoutePreview project={project} analysis={analysis} row={cable} />}
      {cableId && !cable && <p className="hint">{t('docs.acceptance.cableMissing')}</p>}
    </>}
  </section>;
}
