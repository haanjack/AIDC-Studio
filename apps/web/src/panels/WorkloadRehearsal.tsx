import { useEffect, useMemo, useRef, useState } from 'react';
import { resolveCatalog, workloadComputeNodes, type PlacementTrial, type Project, type ProjectAnalysis,
  type RehearsalRequest, type WorkloadAnalysis, type WorkloadBlueprint } from '@aidc/core';
import { downloadText } from '../app/api.ts';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { DataTable, Empty } from '../ui/controls.tsx';
import type { WorkloadRehearsalJob, WorkloadRehearsalReply } from '../workers/workloadRehearsal.worker.ts';
import { comparisonHallView, ComparisonPlan, type ComparisonPlanMode } from './ComparisonPlan.tsx';
import './operationsRehearsal.css';

type Run = Extract<WorkloadRehearsalReply, { result: unknown }>['result'];

function initialRequest(workload: WorkloadBlueprint, current: WorkloadAnalysis): RehearsalRequest {
  const details = current.details;
  const replicas = Math.max(1, Number(details?.decodeReplicas ?? details?.dp ?? 1));
  const prefill = workload.inference?.disaggregated ? {
    replicas: Math.max(1, Number(details?.prefillReplicas ?? 1)),
    gpusPerReplica: Math.max(1, Number(details?.prefillInstanceGpus ?? 1)),
  } : undefined;
  return { replicas, gpusPerReplica: Math.max(1, Number(details?.instanceGpus ?? Math.round(current.gpus / replicas))),
    prefill, topology: 'rack', reservedGpusPerNode: 0 };
}

export function WorkloadRehearsal({ project, analysis, workload, current }: {
  project: Project; analysis: ProjectAnalysis; workload: WorkloadBlueprint; current: WorkloadAnalysis;
}) {
  const { t, num } = useI18n();
  const libraryVersion = useApp(state => state.libraryVersion);
  const library = useMemo(() => ({ items: libraryCache.items, cables: libraryCache.cables }), [libraryVersion]);
  const nodes = useMemo(() => workloadComputeNodes(project, analysis, workload), [project, analysis, workload, library]);
  const [request, setRequest] = useState(() => initialRequest(workload, current));
  const [outage, setOutage] = useState('');
  const [result, setResult] = useState<Run>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [scenario, setScenario] = useState<'normal' | 'maintenance'>('normal');
  const [mode, setMode] = useState<ComparisonPlanMode>('plan');
  const [chosenHall, setChosenHall] = useState('');
  const [chosenRack, setChosenRack] = useState('');
  const workerRef = useRef<Worker | undefined>(undefined);
  useEffect(() => () => workerRef.current?.terminate(), []);

  const scopes = useMemo(() => {
    const ids = new Set(nodes.map(node => node.rackId));
    const hallIds = new Set(nodes.map(node => node.hallId));
    const catalog = resolveCatalog(project, library);
    return {
      halls: project.halls.filter(hall => hallIds.has(hall.id)),
      racks: project.equipment.filter(e => ids.has(e.id)),
      cdus: project.equipment.filter(e => hallIds.has(e.hallId) && catalog.items.get(e.catalogId)?.category === 'cdu'),
      gpus: nodes.reduce((n, node) => n + node.gpus, 0),
    };
  }, [nodes, project, library]);
  const hall = scopes.halls.find(item => item.id === chosenHall) ?? scopes.halls[0];
  const hallView = useMemo(() => hall ? comparisonHallView(project, hall, library) : undefined, [project, hall, library]);
  const trial = scenario === 'maintenance' ? result?.maintenance : result?.normal;

  const clearResult = () => {
    workerRef.current?.terminate();
    workerRef.current = undefined;
    setBusy(false);
    setResult(undefined);
    setError(false);
    setScenario('normal');
    setChosenRack('');
  };
  const change = (patch: Partial<RehearsalRequest>) => {
    clearResult();
    setRequest(previous => ({ ...previous, ...patch }));
  };
  const start = () => {
    clearResult();
    try {
      const worker = new Worker(new URL('../workers/workloadRehearsal.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const finish = (reply?: WorkloadRehearsalReply) => {
        if (workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = undefined;
        setBusy(false);
        const cur = useApp.getState();
        if (cur.project !== project || cur.libraryVersion !== libraryVersion) return;
        if (reply && 'result' in reply) setResult(reply.result);
        else setError(true);
      };
      worker.onmessage = (event: MessageEvent<WorkloadRehearsalReply>) => finish(event.data);
      worker.onerror = () => finish();
      worker.onmessageerror = () => finish();
      setBusy(true);
      const safeInt = (v: number, min: number) => (Number.isFinite(v) ? Math.max(min, Math.round(v)) : min);
      const safeRequest: RehearsalRequest = {
        ...request,
        replicas: safeInt(request.replicas, 1),
        gpusPerReplica: safeInt(request.gpusPerReplica, 1),
        reservedGpusPerNode: safeInt(request.reservedGpusPerNode, 0),
        ...(request.prefill ? { prefill: { replicas: safeInt(request.prefill.replicas, 1), gpusPerReplica: safeInt(request.prefill.gpusPerReplica, 1) } } : {}),
        offlineRackId: outage.startsWith('rack:') ? outage.slice(5) : undefined,
        offlineCduId: outage.startsWith('cdu:') ? outage.slice(4) : undefined,
      };
      worker.postMessage({ project, analysis, workload, library, request: safeRequest } satisfies WorkloadRehearsalJob);
    } catch {
      clearResult();
      setError(true);
    }
  };
  const numeric = (name: string, value: number, minimum: number, set: (value: number) => void) =>
    <label>{t(name)}<input type="number" min={minimum} step={1} value={value} onChange={e => {
      const raw = e.target.value.trim();
      const v = Number(raw);
      if (!raw || !Number.isFinite(v)) return;
      set(Math.max(minimum, Math.round(v)));
    }} /></label>;
  const throughput = (row: PlacementTrial) => row.servedRequestsPerSec === undefined ? '—' : num(row.servedRequestsPerSec, 1);
  const byRack = useMemo(() => new Map(scopes.racks.map(rack => [rack.id, rack])), [scopes.racks]);
  const rackLoads = useMemo(
    () => trial?.byRack.filter(rack => byRack.get(rack.id)?.hallId === hall?.id) ?? [],
    [trial, byRack, hall?.id],
  );
  const markedRackIds = useMemo(() => rackLoads.map(rack => rack.id), [rackLoads]);
  const comparisonFrame = useMemo(
    () => hall ? { width: hall.width, depth: hall.depth, height: 3, turned: hall.depth > hall.width * 1.3 } : undefined,
    [hall?.width, hall?.depth],
  );
  const rackId = rackLoads.find(rack => rack.id === chosenRack)?.id ?? rackLoads[0]?.id;
  const offlineIds = scenario === 'maintenance' ? result?.maintenanceExcludedRackIds : result?.baselineExcludedRackIds;

  if (!nodes.length) return <Empty>{t('workload.rehearsal.empty')}</Empty>;

  return <section className="rehearsal-workspace" data-operations-rehearsal data-ro-allow>
    <div className="cable-heading">
      <div><h3>{t('workload.rehearsal.title')}</h3><p className="hint">{t('workload.rehearsal.count', {
        nodes: num(nodes.length), racks: num(scopes.racks.length), gpus: num(scopes.gpus),
      })}</p></div>
      <button className="btn sm" onClick={() => downloadText(JSON.stringify({
        schema: 'aidc.compute-inventory/1', projectId: project.id, workloadId: workload.id, nodes,
      }, null, 2), 'compute-inventory.json', 'application/json')}>{t('workload.rehearsal.inventory')}</button>
    </div>
    <form onSubmit={e => { e.preventDefault(); start(); }}>
      <div className="rehearsal-fields">
        {numeric(request.prefill ? 'workload.rehearsal.decodeReplicas' : 'workload.rehearsal.replicas', request.replicas, 1, replicas => change({ replicas }))}
        {numeric(request.prefill ? 'workload.rehearsal.decodeGpus' : 'workload.rehearsal.replicaGpus', request.gpusPerReplica, 1, gpusPerReplica => change({ gpusPerReplica }))}
        {request.prefill && numeric('workload.rehearsal.prefillReplicas', request.prefill.replicas, 1, replicas => change({ prefill: { ...request.prefill!, replicas } }))}
        {request.prefill && numeric('workload.rehearsal.prefillGpus', request.prefill.gpusPerReplica, 1, gpusPerReplica => change({ prefill: { ...request.prefill!, gpusPerReplica } }))}
        {numeric('workload.rehearsal.reserve', request.reservedGpusPerNode, 0, reservedGpusPerNode => change({ reservedGpusPerNode }))}
        <label>{t('workload.rehearsal.topology')}<select value={request.topology}
          onChange={e => change({ topology: e.target.value as RehearsalRequest['topology'] })}>
          {(['rack', 'su', 'cluster'] as const).map(option => <option key={option} value={option}>{t(`workload.rehearsal.${option}`)}</option>)}
        </select></label>
        <label>{t('workload.rehearsal.outage')}<select value={outage} onChange={e => { clearResult(); setOutage(e.target.value); }}>
          <option value="">{t('workload.rehearsal.noOutage')}</option>
          <optgroup label={t('workload.rehearsal.rackOptions')}>{scopes.racks.map(rack => <option key={rack.id} value={`rack:${rack.id}`}>{rack.tag}</option>)}</optgroup>
          <optgroup label={t('workload.rehearsal.cduOptions')}>{scopes.cdus.map(cdu => <option key={cdu.id} value={`cdu:${cdu.id}`}>{cdu.tag}</option>)}</optgroup>
        </select></label>
      </div>
      <button className="btn primary" type="submit" disabled={busy}>{t(busy ? 'workload.rehearsal.running' : 'workload.rehearsal.run')}</button>
    </form>
    {error && <p role="alert" className="workload-result-warning">{t('workload.rehearsal.error')}</p>}
    {result && <div className="rehearsal-results">
      <div className="table-wrap"><table>
        <thead><tr><th>{t('workload.rehearsal.condition')}</th><th>{t('workload.rehearsal.eligible')}</th>
          <th>{t('workload.rehearsal.placed')}</th><th>{t('workload.rehearsal.waiting')}</th><th>{t('workload.rehearsal.requests')}</th></tr></thead>
        <tbody>{(['normal', 'maintenance'] as const).filter(key => key === 'normal' || outage).map(key => {
          const item = result[key];
          return <tr key={key}><th scope="row"><button className="btn sm" aria-pressed={scenario === key} disabled={!item}
            onClick={() => { setScenario(key); setChosenRack(''); }}>{t(`workload.rehearsal.${key}`)}</button></th>
            <td>{item ? num(item.eligibleGpus) : '—'}</td><td>{item ? num(item.placedReplicas) : '—'}</td>
            <td>{item ? num(item.waitingReplicas) : '—'}</td><td>{item ? throughput(item) : '—'}</td></tr>;
        })}</tbody>
      </table></div>
      {result.hydraulics === 'unverified' && <p role="status" className="workload-result-warning">{t('workload.rehearsal.unverified')}</p>}
      {trial?.reason && <p role="status" className="workload-result-warning">{t(`workload.rehearsal.${trial.reason}Queue`)}</p>}
      {trial?.prefill && <p className="hint">{t('workload.rehearsal.stageTotals', { decode: num(trial.primary.placed), prefill: num(trial.prefill.placed) })}</p>}
      {trial && hall && hallView && <div className="rehearsal-layout design-comparison">
        <div className="row wrap">
          {scopes.halls.length > 1 && <select aria-label={t('workload.rehearsal.hall')} value={hall.id}
            onChange={e => { setChosenHall(e.target.value); setChosenRack(''); }}>{scopes.halls.map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select>}
          <div className="seg" role="group" aria-label={t('workload.rehearsal.map')}>
            {(['plan', 'volume'] as const).map(value => <button key={value} className={mode === value ? 'on' : ''} aria-pressed={mode === value}
              onClick={() => setMode(value)}>{t(`workload.rehearsal.${value}`)}</button>)}
          </div>
          <span className="hint">{t('workload.rehearsal.legend')}</span>
        </div>
        {comparisonFrame && <ComparisonPlan view={hallView} frame={comparisonFrame}
          mode={mode} label={t('workload.rehearsal.map')} marked={markedRackIds} offlineIds={offlineIds} />}
        <div className="rehearsal-hosts">
          {rackId && <label>{t('workload.rehearsal.assignedRack')}
            <select value={rackId} onChange={e => setChosenRack(e.target.value)}>{rackLoads.map(rack =>
              <option key={rack.id} value={rack.id}>{byRack.get(rack.id)?.tag ?? rack.id} · {num(rack.gpus)} GPU</option>)}</select>
          </label>}
          {rackId && <DataTable columns={[
            { key: 'host', header: t('workload.rehearsal.host'), render: (host: PlacementTrial['hosts'][number]) => host.hostname },
            { key: 'gpus', header: t('workload.rehearsal.assigned'), num: true, render: host => num(host.gpus) },
          ]} rows={trial.hosts.filter(host => host.rackId === rackId)} rowKey={host => host.id} maxHeight="180px" />}
        </div>
      </div>}
      <p className="hint">{t('workload.rehearsal.basis')}</p>
    </div>}
  </section>;
}
