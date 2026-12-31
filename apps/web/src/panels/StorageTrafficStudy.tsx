import { useMemo, useState } from 'react';
import { cacheTiers, defaultStorageScenario, evaluateStorageScenario, rdmaFileSystems, storageBackends,
  storageServingLimit, storageScenarioHall, validStorageScenario, type ComputeNode, type Hall, type NetworkAnalysis, type Project,
  type StorageScenario, type WorkloadBlueprint } from '@aidc/core';
import { downloadText } from '../app/api.ts';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';

type NumberField = { [K in keyof StorageScenario]-?: StorageScenario[K] extends number | null | undefined ? K : never }[keyof StorageScenario];
const optionalFields = new Set<NumberField>(['activeHosts', 'restorePct', 'storageGpuGBps', 'fabricCapGBps', 'readPerServerGBps', 'writePerServerGBps']);
const countFields = new Set<NumberField>(['activeHosts', 'writers', 'readers', 'copies', 'retained', 'extraRacks']);
const fileSystems = { lustre: 'Lustre', beegfs: 'BeeGFS', weka: 'WEKA', nfsRdma: 'NFS over RDMA' };
const sizingOptions = {
  clientTx: 'client', clientRx: 'client', sharedPeer: 'client', peer: 'peer', gpuDma: 'dma',
  fabricTx: 'fabric', fabricRx: 'fabric', serverTx: 'targetNic', serverRx: 'targetNic',
  rackRead: 'targetNic', rackWrite: 'targetNic', media: 'media', targetRead: 'media', targetWrite: 'media',
  hostStage: 'host', remoteRam: 'ram', gateway: 'gateway', storageGpu: 'storageGpu',
} as const;

function NumericInput({ field, label, value, optional, change }: {
  field: NumberField; label: string; value: number | null; optional: string; change: (value: number | null) => void;
}) {
  const [edit, setEdit] = useState<{ value: number | null; text: string }>();
  const nullable = optionalFields.has(field);
  const min = field === 'windowS' || field === 'objectMB' || field === 'kvObjectMB' ? 0.001
    : field === 'copies' || field === 'retained' ? 1 : 0;
  return <label>{label}<input type="number" name={field} min={min}
    max={field.endsWith('Pct') ? 100 : countFields.has(field) ? 1e6 : 1e12}
    step={countFields.has(field) ? 1 : 'any'} placeholder={nullable ? optional : undefined}
    value={edit && edit.value === value ? edit.text : value ?? ''} onBlur={() => setEdit(undefined)} onChange={e => {
      const text = e.target.value;
      const next = text === '' ? null : Number(text);
      if ((next === null ? nullable && !e.target.validity.badInput : e.target.validity.valid && Number.isFinite(next))) {
        setEdit({ value: next, text });
        change(next);
      } else setEdit({ value, text });
    }} /></label>;
}

export function StorageTrafficStudy({ project, workload, hall, nodes, network, readOnly }: {
  project: Project; workload: WorkloadBlueprint; hall: Hall; nodes: ComputeNode[]; network: NetworkAnalysis; readOnly: boolean;
}) {
  const { t, num } = useI18n();
  const libraryVersion = useApp(state => state.libraryVersion);
  const update = useApp(state => state.update);
  const [draft, setDraft] = useState<StorageScenario>();
  const saved = Array.isArray(workload.storageScenarios) ? workload.storageScenarios.find(s => s?.hallId === hall.id)?.input : undefined;
  const base = useMemo(() => validStorageScenario(saved) ? saved : defaultStorageScenario(hall, workload), [saved, hall, workload]);
  const input = draft ?? base;
  const { activeHosts, accessFabric } = input;
  const data = useMemo(() => storageScenarioHall(project, hall, nodes, network, { activeHosts, accessFabric }, libraryCache),
    [project, hall, nodes, network, activeHosts, accessFabric, libraryVersion]);
  const current = useMemo(() => evaluateStorageScenario(data, workload, input, 0), [data, workload, input]);
  const plan = useMemo(() => input.extraRacks ? evaluateStorageScenario(data, workload, input) : current, [data, workload, input, current]);
  const serving = useMemo(() => {
    const rate = workload.inference?.requestsPerSec;
    if (!rate || !Number.isFinite(rate) || rate < 0 || input.cacheTier !== 'storage') return [];
    return storageBackends.map(backend => {
      const scenario = { ...input, backend };
      const installed = storageServingLimit(data, workload, scenario, rate, 0);
      const proposed = input.extraRacks ? storageServingLimit(data, workload, scenario, rate) : installed;
      return { backend, installed, proposed };
    });
  }, [data, workload, input]);
  const tr = (key: string) => t('storageStudy.' + key);
  const change = (patch: Partial<StorageScenario>) => {
    const next = { ...input, ...patch };
    if (validStorageScenario(next)) setDraft(next);
  };
  const fields = (...names: NumberField[]) => names.map(name => <NumericInput key={name} field={name}
    label={tr(name)} value={input[name] === undefined ? 0 : input[name]} optional={tr(name === 'restorePct' ? 'useTrace' : 'optional')}
    change={value => change({ [name]: value })} />);
  function save() {
    if (readOnly || !validStorageScenario(input)) return;
    const changed = update(projectDraft => {
      const target = projectDraft.workloads.find(w => w.id === workload.id);
      if (target) target.storageScenarios = [...(Array.isArray(target.storageScenarios)
        ? target.storageScenarios.filter(s => s?.hallId !== hall.id) : []), { hallId: hall.id, input: { ...input } }];
    });
    if (changed) { setDraft(undefined); void useApp.getState().save(); }
  }
  const exportReport = () => downloadText(JSON.stringify({
    schema: 'aidc.storage-scenario/1', dataKind: 'simulated', projectId: project.id, projectUpdatedAt: project.updatedAt,
    workloadId: workload.id, workloadName: workload.name, hallId: hall.id, fabric: data.fabric, fabricTech: data.fabricTech,
    clientHosts: data.clientHosts, clientGpus: data.clientGpus, model: workload.model, inference: workload.inference,
    storageInventory: data.targets.map(({ item, wiredGBps }) => ({ catalogId: item.id, wiredGBps, storage: item.storage })),
    inputs: input, current, proposed: plan, serving,
  }, null, 2), 'storage-scenario.json', 'application/json');
  const status = (result: typeof plan) => tr(result.missingRack ? 'missingRack' : !result.fits ? 'short' : result.flows.length ? 'fit' : 'idle');
  const flowValue = (flow: typeof plan.flows[number]) => !flow.issue && flow.delivered > 0 ? num(flow.delivered, 3) : '0';
  const span = (seconds: number | null | undefined) => seconds == null ? '—' : t('storageStudy.seconds', { value: num(seconds, 2) });
  const limiter = (f: typeof plan.flows[number]) => f.issue ? tr('issue.' + f.issue) : f.limits.map(k => tr('stage.' + k)).join(', ') || '—';
  const comparison = (a: string, b: string) => input.extraRacks > 0 && a !== b ? a + ' → ' + b : b;
  const suggestions = [...new Set(plan.flows.flatMap(f => f.limits.map(k => sizingOptions[k])))];
  return <section className="rehearsal-workspace rehearsal-results storage-traffic" data-storage-traffic data-ro-allow>
    <div className="cable-heading"><div><h3>{tr('title')}</h3>
      <p className="hint">{t('storageStudy.scope', { hall: hall.name, workload: workload.name, hosts: data.clientHosts,
        total: data.eligibleHosts, gpus: num(data.clientGpus), fabric: t('workload.storage.' + data.fabric), tech: data.fabricTech })}</p></div>
      <button className="btn sm" type="button" onClick={exportReport}>{tr('export')}</button>
    </div>
    <div className="rehearsal-fields">
      <label>{tr('accessFabric')}<select name="accessFabric" value={input.accessFabric}
        onChange={e => change({ accessFabric: e.target.value as StorageScenario['accessFabric'] })}>
        <option value="auto">{tr('autoFabric')}</option><option value="storage">{t('workload.storage.storage')}</option>
        <option value="frontend">{t('workload.storage.frontend')}</option></select></label>
      <label>{tr('backend')}<select name="backend" value={input.backend} onChange={e => change({ backend: e.target.value as StorageScenario['backend'] })}>
        {storageBackends.map(id => <option key={id} value={id}>{tr('backend.' + id)}</option>)}</select></label>
      {input.backend !== 'object' && <label>{tr('filesystem')}<select name="filesystem" value={input.filesystem}
        onChange={e => change({ filesystem: e.target.value as StorageScenario['filesystem'] })}>
        {rdmaFileSystems.map(id => <option key={id} value={id}>{fileSystems[id]}</option>)}</select></label>}
      {workload.inference && <label>{tr('cacheTier')}<select name="cacheTier" value={input.cacheTier}
        onChange={e => change({ cacheTier: e.target.value as StorageScenario['cacheTier'] })}>
        {cacheTiers.map(id => <option key={id} value={id}>{tr('cache.' + id)}</option>)}</select></label>}
      {workload.inference?.disaggregated && <label>{tr('pdRoute')}<select name="pdRoute" value={input.pdRoute}
        onChange={e => change({ pdRoute: e.target.value as StorageScenario['pdRoute'] })}>
        <option value="scaleOut">{tr('scaleOut')}</option><option value="shared">{tr('shared')}</option></select></label>}
      {workload.inference?.disaggregated && <label>{tr('pdPayload')}<select name="pdPayload" value={input.pdPayload}
        onChange={e => change({ pdPayload: e.target.value as StorageScenario['pdPayload'] })}>
        {(['new', 'prefillRestore', 'full'] as const).map(id => <option key={id} value={id}>{tr('handoff.' + id)}</option>)}
      </select></label>}
    </div>
    <p className="hint">{tr('path.' + input.backend)}</p>
    <details open><summary>{tr('load')}</summary>
      <div className="rehearsal-fields">{fields('checkpointTB', 'writers', 'readers', 'copies', 'windowS', 'datasetGBps')}</div>
      {workload.inference && <><p className="hint">{t('storageStudy.kvBasis', { size: num(plan.kvGB * 1000, 2),
        rate: num(workload.inference.requestsPerSec, 2) })} {tr(workload.inference.disaggregated ? 'split' : 'aggregated')}</p>
        {input.cacheTier !== 'off' && <div className="rehearsal-fields">{fields('spillPct', 'restorePct', 'retentionS', 'warmCacheGB', 'readLatencyMs', 'writeLatencyMs', 'blockingSpillPct')}</div>}</>}
    </details>
    <details><summary>{tr('sizing')}</summary>
      <div className="rehearsal-fields">
        <label>{tr('extraRackId')}<select name="extraRackId" value={input.extraRackId} onChange={e => change({ extraRackId: e.target.value })}>
          {!data.options.some(item => item.id === input.extraRackId) && <option value={input.extraRackId}>{tr('missingRack')}</option>}
          {data.options.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        {fields('extraRacks', 'activeHosts', 'datasetTB', 'retained', 'fabricCapGBps', 'readPerServerGBps', 'writePerServerGBps', 'storageGpuGBps')}
      </div>
    </details>
    <details><summary>{tr('transport')}</summary>
      <div className="rehearsal-fields">{fields('dmaPerHostGBps')}
        {(input.backend !== 'gds' || input.cacheTier === 'host') && fields('stagingPerHostGBps')}
        {input.cacheTier === 'remoteRam' && fields('remoteRamGBps')}
        {(input.cacheTier === 'remoteRam' || input.cacheTier === 'host') && fields('cacheRamGB')}
        {input.backend === 'object' && fields('objectOps', 'objectMB')}
        {input.backend === 'object' && workload.inference && input.cacheTier === 'storage' && fields('kvObjectMB')}
      </div>
      {!data.sharedRdma && <label><input type="checkbox" name="rdmaConfirmed" checked={input.rdmaConfirmed}
        onChange={e => change({ rdmaConfirmed: e.target.checked })} /> {tr('rdmaConfirmed')}</label>}
      {input.backend === 'gds' && <label><input type="checkbox" name="gdsConfirmed" checked={input.gdsConfirmed}
        onChange={e => change({ gdsConfirmed: e.target.checked })} /> {tr('gdsConfirmed')}</label>}
      <p className="hint">{tr('assumptions')}</p>
    </details>
    <div className="row wrap"><button className="btn sm" type="button" onClick={() => change({
      checkpointTB: 1, writers: 1, readers: 1, copies: 1, windowS: 60, datasetGBps: 4,
      ...(workload.inference ? { cacheTier: 'storage' as const, spillPct: 50, restorePct: 25 } : {}),
    })}>{tr('example')}</button>
      {!readOnly && <button className="btn sm" type="button" disabled={!draft && validStorageScenario(saved)} onClick={save}>{tr('save')}</button>}
    </div>
    <dl className="rehearsal-metrics" aria-live="polite">
      {[{ id: 'current', result: current }, ...(input.extraRacks ? [{ id: 'proposed', result: plan }] : [])].map(({ id, result }) =>
        <div key={id}><dt>{tr(id)}</dt><dd>{status(result)}</dd><small>{t('storageStudy.installed', { racks: result.racks, nodes: result.nodes,
          needed: num(result.requiredTB, 3), usable: num(result.usableTB, 3) })}</small>
          {result.inferenceIO && <p>{t('storageStudy.requestRate', { rate: num(result.inferenceIO.requestPathRps, 2),
            sustained: num(result.inferenceIO.sustainableRps, 2), target: num(result.inferenceIO.targetRps, 2) })}</p>}
        </div>)}
    </dl>
    {serving.length > 0 && <div className="table-wrap" data-storage-serving>
      <h4>{tr('outputTitle')}</h4>
      <table><thead><tr><th>{tr('backend')}</th><th>{tr('current')} · tok/s</th>
        {input.extraRacks > 0 && <th>{tr('proposed')} · tok/s</th>}<th>{tr('limiter')}</th></tr></thead>
        <tbody>{serving.map(({ backend, installed, proposed }) =>
          <tr key={backend}><th scope="row">{tr('backend.' + backend)}</th>
            <td>{num(installed.outputTokensPerSec, 1)}</td>
            {input.extraRacks > 0 && <td>{num(proposed.outputTokensPerSec, 1)}</td>}
            <td>{comparison(installed.limiter ? tr(installed.limiter) : tr('targetMet'),
              proposed.limiter ? tr(proposed.limiter) : tr('targetMet'))}</td></tr>)}</tbody>
      </table><p className="hint">{tr('outputBasis')}</p>
    </div>}
    {plan.storageShortTB > 0 && <p role="status">{t('storageStudy.capacityGap', { value: num(plan.storageShortTB, 3) })}</p>}
    {plan.inferenceIO && plan.inferenceIO.spillBacklogGBps > 1e-9 && <p className="hint">{t('storageStudy.backlog', {
      rate: num(plan.inferenceIO.spillBacklogGBps, 3) })}</p>}
    {(input.cacheTier === 'host' || input.cacheTier === 'remoteRam') && <p className="hint">{t('storageStudy.memory', {
      used: num(plan.cacheGB, 2), available: num(input.cacheRamGB, 2), missing: num(plan.ramShortGB, 2) })}</p>}
    {plan.flows.length > 0 && <div className="table-wrap"><table>
      <thead><tr><th>{tr('flow')}</th><th>{tr('offered')}</th><th>{tr('currentRate')}</th>
        {input.extraRacks > 0 && <th>{tr('proposedRate')}</th>}<th>{tr('duration')}</th><th>{tr('limiter')}</th></tr></thead>
      <tbody>{plan.flows.map((f, i) => <tr key={f.id} data-storage-flow={f.id}>
        <th scope="row">{tr('flow.' + f.id)}</th><td>{num(f.demand, 3)}</td><td>{flowValue(current.flows[i])}</td>
        {input.extraRacks > 0 && <td>{flowValue(f)}</td>}<td>{comparison(span(current.flows[i].seconds), span(f.seconds))}</td>
        <td>{comparison(limiter(current.flows[i]), limiter(f))}</td></tr>)}</tbody>
    </table></div>}
    {suggestions.length > 0 && <ul>{suggestions.map(key => <li key={key}>{tr('adjust.' + key)}</li>)}</ul>}
    {plan.stages.length > 0 && <details><summary>{tr('stageTable')}{input.extraRacks > 0 && ' · ' + tr('proposed')}</summary><div className="table-wrap"><table>
      <thead><tr><th>{tr('stage')}</th><th>{tr('demand')}</th><th>{tr('served')}</th><th>{tr('ceiling')}</th><th>{tr('unit')}</th></tr></thead>
      <tbody>{plan.stages.map(s => <tr key={s.id}><th scope="row">{tr('stage.' + s.id)}</th><td>{num(s.offered, 3)}</td>
        <td>{num(s.delivered, 3)}</td><td>{num(s.capacity, 3)}</td><td>{s.id === 'gateway' ? 'ops/s' : 'GB/s'}</td></tr>)}</tbody>
    </table></div></details>}
    <p className="hint">{tr('basis')}</p>
  </section>;
}
