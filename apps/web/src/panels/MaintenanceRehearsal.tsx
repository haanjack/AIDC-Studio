import { useEffect, useMemo, useRef, useState } from 'react';
import { CDU_REHEARSAL_MAX_SECONDS, MAX_GPU_QUEUE_JOBS, resolveCatalog, type CduPumpRamp,
  type CduRehearsalInput, type CduRehearsalResult, type GpuQueueJob, type Hall, type Project } from '@aidc/core';
import { downloadText } from '../app/api.ts';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { LineChart } from '../ui/charts.tsx';
import { DataTable, Empty, NumberField, Section, SelectField, Stat, TextField } from '../ui/controls.tsx';
import type { CduRehearsalJob, CduRehearsalReply } from '../workers/cduRehearsal.worker.ts';
import { TrayThermalStudy } from './TrayThermalStudy.tsx';
import './maintenanceRehearsal.css';

const defaults = {
  cduId: '', reserveCduId: '',
  beforeSec: 60, outageSec: 120, recoverySec: 180,
  coolantLitersPerRack: 150, returnLimitC: 55, outageLoadPct: 100,
};
const errors: Record<string, string> = {
  'maintenance-input': 'input', 'maintenance-hall': 'hall', 'maintenance-cdu': 'cdu',
  'maintenance-reserve': 'reserve', 'queue-jobs': 'jobs',
};

export function MaintenanceRehearsal() {
  const project = useApp(state => state.project);
  const hallId = useApp(state => state.hallId);
  const libraryVersion = useApp(state => state.libraryVersion);
  const hall = project.halls.find(item => item.id === hallId);
  const { t } = useI18n();
  if (!hall) return <Empty>{t('maintenance.noHall')}</Empty>;
  return <RehearsalCase key={JSON.stringify([project.id, hallId])} project={project} hall={hall} libraryVersion={libraryVersion} />;
}

function RehearsalCase({ project, hall, libraryVersion }: { project: Project; hall: Hall; libraryVersion: number }) {
  const { t } = useI18n();
  const [settings, setSettings] = useState(defaults);
  const [rampOverrides, setRampOverrides] = useState<Partial<CduPumpRamp>>({});
  const [jobs, setJobs] = useState<GpuQueueJob[]>([]);
  const [run, setRun] = useState<{ source: Project; libraryVersion: number; result: CduRehearsalResult }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const workerRef = useRef<Worker | undefined>(undefined);
  const jobSequence = useRef(0);
  const result = run?.source === project && run.libraryVersion === libraryVersion ? run.result : undefined;
  const direct = hall.tcsRouting?.mode === 'direct-hose';

  const { cdus, activeCdus, poolGpus } = useMemo(() => {
    const catalog = resolveCatalog(project, libraryCache);
    const inHall = project.equipment.filter(item => item.hallId === hall.id);
    const cdus = inHall.filter(item => catalog.items.get(item.catalogId)?.category === 'cdu');
    const offline = new Set(project.cooling.hydraulics?.offlineCduIds);
    const poolGpus = inHall.reduce((sum, item) => {
      const spec = catalog.items.get(item.catalogId);
      return sum + (spec?.category.endsWith('-rack') && (spec.cooling?.liquidFraction ?? 0) > 0 ? spec.compute?.gpus ?? 0 : 0);
    }, 0);
    const assignedCdus = new Set(inHall.filter(item => {
      const spec = catalog.items.get(item.catalogId);
      return spec?.category.endsWith('-rack') && (spec.cooling?.liquidFraction ?? 0) > 0;
    }).map(item => hall.tcsRouting?.rackCdus?.[item.id]));
    return { cdus, activeCdus: cdus.filter(item => !offline.has(item.id) && (!direct || assignedCdus.has(item.id))), poolGpus };
  }, [project, hall, direct, libraryVersion]);

  useEffect(() => {
    setBusy(false);
    setError('');
    setRun(undefined);
    return () => {
      workerRef.current?.terminate();
      workerRef.current = undefined;
    };
  }, [project, libraryVersion]);

  const cduId = settings.cduId || activeCdus[0]?.id || '';
  const selectedCdu = activeCdus.some(item => item.id === cduId);
  const reserves = cdus.filter(item => item.id !== cduId);
  const reserveId = direct ? '' : settings.reserveCduId;
  const reserveAvailable = !reserveId || reserves.some(item => item.id === reserveId);
  const pumpRamp = !direct && !reserveId && hall.cduPumpRamp ? { ...hall.cduPumpRamp, ...rampOverrides } : undefined;
  const invalidate = () => {
    workerRef.current?.terminate();
    workerRef.current = undefined;
    setBusy(false);
    setRun(undefined);
    setError('');
  };
  const change = (patch: Partial<typeof settings>) => {
    invalidate();
    setSettings(previous => ({ ...previous, ...patch }));
  };
  const changeJobs = (update: (previous: GpuQueueJob[]) => GpuQueueJob[]) => {
    invalidate();
    setJobs(update);
  };
  const makeJob = (patch: Partial<GpuQueueJob> = {}): GpuQueueJob => {
    const n = ++jobSequence.current;
    return { id: String(n), name: t('maintenance.jobDefault', { n }), gpus: Math.max(1, Math.min(8, poolGpus)),
      arrivalSec: 0, runSec: 120, priority: 'normal', ...patch };
  };
  const editJob = (id: string, patch: Partial<GpuQueueJob>) =>
    changeJobs(previous => previous.map(job => job.id === id ? { ...job, ...patch } : job));
  const sampleJobs = () => {
    const training = makeJob({ name: t('maintenance.exampleTraining'), gpus: Math.max(1, Math.floor(poolGpus * 0.8 / 8) * 8),
      runSec: settings.beforeSec + settings.outageSec });
    const urgent = makeJob({ name: t('maintenance.exampleUrgent'), gpus: Math.max(1, Math.floor(poolGpus * 0.05 / 8) * 8),
      arrivalSec: settings.beforeSec, runSec: Math.max(1, Math.round(settings.outageSec / 3)), priority: 'urgent' });
    changeJobs(() => [training, urgent]);
  };
  const start = () => {
    invalidate();
    const input: CduRehearsalInput = { ...settings, hallId: hall.id, cduId, reserveCduId: reserveId || undefined, pumpRamp, jobs };
    try {
      const worker = new Worker(new URL('../workers/cduRehearsal.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      const finish = (reply: CduRehearsalReply) => {
        if (workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = undefined;
        setBusy(false);
        if (useApp.getState().project !== project || useApp.getState().libraryVersion !== libraryVersion) return;
        if ('result' in reply) setRun({ source: project, libraryVersion, result: reply.result });
        else setError(errors[reply.error] ?? 'solver');
      };
      worker.onmessage = ({ data }: MessageEvent<CduRehearsalReply>) => finish(data);
      worker.onerror = () => finish({ error: 'maintenance-solver' });
      worker.onmessageerror = () => finish({ error: 'maintenance-solver' });
      setBusy(true);
      worker.postMessage({ project, input, library: libraryCache } satisfies CduRehearsalJob);
    } catch {
      invalidate();
      setError('solver');
    }
  };

  const parameter = (key: 'beforeSec' | 'outageSec' | 'recoverySec' | 'coolantLitersPerRack' | 'returnLimitC' | 'outageLoadPct',
    label: string, unit: string, min: number, max: number) =>
    <NumberField label={t('maintenance.' + label)} unit={unit} min={min} max={max} value={settings[key]} onChange={value => change({ [key]: value })} />;

  return <div className="maintenance-workspace" data-cdu-rehearsal data-assistant-region="maintenance-rehearsal" data-ro-allow>
    <Section title={t('maintenance.title')}>
      <p className="task-help">{t('maintenance.intro', { hall: hall.name })}</p>
      {activeCdus.length > 0 ? <>
        <div className="maintenance-fields">
          <SelectField label={t('maintenance.cdu')} value={selectedCdu ? cduId : ''}
            options={[...(!selectedCdu ? [{ value: '', label: '—' }] : []), ...activeCdus.map(item => ({ value: item.id, label: item.tag }))]}
            onChange={value => change({ cduId: value, ...(settings.reserveCduId === value ? { reserveCduId: '' } : {}) })} />
          {!direct && <SelectField label={t(hall.cduPumpRamp ? 'maintenance.ramp.action' : 'maintenance.reserve')} value={reserveId}
            options={[{ value: '', label: t(hall.cduPumpRamp ? 'maintenance.rampThenRestart' : 'maintenance.restart') },
              ...(!reserveAvailable ? [{ value: settings.reserveCduId, label: t('maintenance.unknown') }] : []),
              ...reserves.map(item => ({ value: item.id, label: item.tag }))]}
            onChange={value => change({ reserveCduId: value })} />}
          {parameter('beforeSec', 'before', 's', 0, CDU_REHEARSAL_MAX_SECONDS)}
          {parameter('outageSec', 'outage', 's', 1, CDU_REHEARSAL_MAX_SECONDS)}
          {parameter('recoverySec', 'recovery', 's', 0, CDU_REHEARSAL_MAX_SECONDS)}
          {parameter('coolantLitersPerRack', 'liters', 'L', 1, 10_000)}
          {parameter('returnLimitC', 'returnLimit', '°C', 1, 100)}
          {parameter('outageLoadPct', 'load', '%', 0, 100)}
          {pumpRamp && ([
            { key: 'detectionSec', unit: 's', min: 0, max: CDU_REHEARSAL_MAX_SECONDS },
            { key: 'rampSec', unit: 's', min: 0.1, max: CDU_REHEARSAL_MAX_SECONDS },
            { key: 'targetSpeedPct', unit: '%', min: 0.1, max: 120 },
          ] as const).map(field => <NumberField key={field.key} label={t(`maintenance.ramp.${field.key}`)}
            unit={field.unit} min={field.min} max={field.max} step="any" value={pumpRamp[field.key]}
            onChange={value => { invalidate(); setRampOverrides(previous => ({ ...previous, [field.key]: value })); }} />)}
        </div>
        <p className="hint">{t('maintenance.inputsHint')} {reserveId && t('maintenance.reserveHint')}</p>
        {direct && <p className="hint">{t('maintenance.directCircuitHint')}</p>}
        {!reserveAvailable && <p role="alert" className="hint">{t('maintenance.error.reserve')}</p>}
      </> : <Empty>{t('maintenance.noCdu')}</Empty>}
    </Section>

    {!!activeCdus.length && <>
      <Section title={t('maintenance.jobs')} actions={<div className="row wrap maintenance-actions">
        {!jobs.length && <button className="btn sm" onClick={sampleJobs}>{t('maintenance.sampleJobs')}</button>}
        <button className="btn sm" disabled={jobs.length >= MAX_GPU_QUEUE_JOBS} onClick={() => {
          const job = makeJob();
          changeJobs(previous => [...previous, job]);
        }}>{t('maintenance.addJob')}</button>
      </div>}>
        <p className="hint">{t('maintenance.jobHint')}</p>
        {jobs.map(job => <div className="maintenance-job" key={job.id} data-rehearsal-job={job.id}>
          <TextField label={t('maintenance.jobName')} value={job.name} onChange={name => editJob(job.id, { name })} />
          <NumberField label={t('maintenance.jobGpus')} value={job.gpus} min={1} onChange={gpus => editJob(job.id, { gpus })} />
          <NumberField label={t('maintenance.jobArrival')} value={job.arrivalSec} unit="s" min={0} onChange={arrivalSec => editJob(job.id, { arrivalSec })} />
          <NumberField label={t('maintenance.jobRun')} value={job.runSec} unit="s" min={1} onChange={runSec => editJob(job.id, { runSec })} />
          <SelectField label={t('maintenance.jobPriority')} value={job.priority} onChange={priority => editJob(job.id, { priority })}
            options={(['normal', 'urgent'] as const).map(value => ({ value, label: t('maintenance.priority.' + value) }))} />
          <button className="btn ghost sm" aria-label={t('maintenance.removeJob', { name: job.name })}
            onClick={() => changeJobs(previous => previous.filter(item => item.id !== job.id))}>×</button>
        </div>)}
      </Section>

      <div className="row wrap maintenance-actions">
        <button className="btn primary" data-rehearsal-run disabled={busy || !selectedCdu || !reserveAvailable}
          onClick={start}>{t(busy ? 'maintenance.running' : 'maintenance.run')}</button>
        {busy && <button className="btn" onClick={invalidate}>{t('maintenance.cancel')}</button>}
        {result && <button className="btn" data-rehearsal-export onClick={() => downloadText(JSON.stringify({
          projectId: project.id, projectName: project.name, projectUpdatedAt: project.updatedAt, result,
        }, null, 2), [project.id, hall.id, 'cdu-rehearsal.json'].join('-'), 'application/json')}>{t('maintenance.export')}</button>}
      </div>
      {error && <p role="alert" className="project-name-error">{t('maintenance.error.' + error)}</p>}
    </>}
    {result && <RehearsalResults result={result} direct={direct} project={project} />}
  </div>;
}

function RehearsalResults({ result, direct, project }: { result: CduRehearsalResult; direct: boolean; project: Project }) {
  const { t, num } = useI18n();
  const restoreSec = result.input.beforeSec + result.input.outageSec;
  const [cursor, setCursor] = useState(() => result.points.findIndex(point => point.second === result.input.beforeSec));
  const point = result.points[Math.max(0, cursor)];
  const time = (value: number) => t('maintenance.seconds', { n: num(value, 1) });
  const flow = (value: number) => num(value, 1) + ' L/min';
  const affectedRacks = result.racks.filter(rack => rack.onSelectedLoop);
  const limited = affectedRacks.filter(rack => rack.temperatureLimitSec !== null)
    .sort((a, b) => a.temperatureLimitSec! - b.temperatureLimitSec! || a.tag.localeCompare(b.tag))[0];
  const unknown = result.racks.filter(rack => rack.initialReturnC === null).length;
  const observed = affectedRacks.some(rack => rack.initialReturnC !== null);
  const xRefLines = [
    ...(result.input.beforeSec > 0 ? [{ x: result.input.beforeSec, label: t('maintenance.stopEvent') }] : []),
    ...(result.input.recoverySec > 0 ? [{ x: restoreSec, label: t('maintenance.restoreEvent') }] : []),
  ];
  const temperature = (full: boolean) => result.points.flatMap(point => {
    const value = full ? point.fullLoadReturnC : point.hottestReturnC;
    return value === null ? [] : [{ x: point.second, y: value }];
  });
  const actual = temperature(false);
  const reference = result.input.outageLoadPct === 100 ? [] : temperature(true);
  const outcome = new Map(result.queue.rehearsed.map(job => [job.id, job]));
  const baseline = new Map(result.queue.normal.map(job => [job.id, job]));
  const limitTime = (initial: number | null, limit: number | null) =>
    limit !== null ? time(limit) : t(initial === null ? 'maintenance.unknown' : 'maintenance.noLimit');
  const ramp = result.pumpRecovery;
  const boostedTags = ramp?.boostCduIds.map(id => project.equipment.find(item => item.id === id)?.tag ?? id);

  return <div data-rehearsal-result>
    {ramp && <Section title={t('maintenance.ramp.title')}>
      <div data-rehearsal-pump-ramp>
        <div className="maintenance-stats">
          <Stat label={t('maintenance.ramp.lowestFlow')} value={flow(ramp.lowestRack.flowLpm)}
            delta={t('maintenance.ramp.lowestRack', { rack: ramp.lowestRack.tag, flow: flow(ramp.lowestRack.normalFlowLpm) })} />
          <Stat label={t('maintenance.ramp.recoveryTime')} value={ramp.recoverySec === null
            ? t('maintenance.ramp.notRecovered') : time(ramp.recoverySec)} />
          <Stat label={t('maintenance.ramp.pumps')} value={num(ramp.boostCduIds.length)} delta={boostedTags?.join(' · ')} />
        </div>
        <LineChart title={t('maintenance.ramp.chart')} xFormat={time} showPoints
          yMin={Math.floor(Math.min(1, ...ramp.points.map(point => point.minimumFlowRatio)) * 10) * 10}
          yFormat={value => num(value, 0) + '%'} refLines={[{ y: 100, label: t('maintenance.ramp.requirement') }]}
          series={[{ key: 'flow-ratio', name: t('maintenance.ramp.flowRatio'),
            points: ramp.points.map(point => ({ x: point.second, y: point.minimumFlowRatio * 100 })) }]} />
        <p className="hint">{t('maintenance.ramp.modelHint')}</p>
      </div>
    </Section>}
    <TrayThermalStudy result={result} />
    <Section title={t('maintenance.result')}>
      <div className="maintenance-stats">
        <Stat label={t('maintenance.baselineGpu')} value={num(result.normalGpus)} delta={num(result.normalITKW) + ' kW'} />
        <Stat label={t('maintenance.minimumGpu')} value={num(Math.min(...result.points.map(point => point.gpus)))} />
        <Stat label={t('maintenance.minimumIT')} value={num(Math.min(...result.points.map(point => point.availableITKW))) + ' kW'} />
        <Stat label={t('maintenance.firstLimit')} value={limited
          ? t('maintenance.firstLimitValue', { rack: limited.tag, time: time(limited.temperatureLimitSec!) })
          : t(observed ? 'maintenance.noLimit' : 'maintenance.unknown')} />
      </div>
      {unknown > 0 && <p className="hint" role="status">{t('maintenance.unknownRacks', { n: num(unknown) })}</p>}
      <div className="maintenance-charts">
        <LineChart title={t('maintenance.gpuTimeline')} step xFormat={time} yFormat={value => num(value)} xRefLines={xRefLines}
          series={[{ key: 'gpus', name: t('maintenance.scenario'), points: result.points.map(point => ({ x: point.second, y: point.gpus })) }]} />
        {actual.length > 0 && <LineChart title={t('maintenance.temperature')} xFormat={time} yFormat={value => num(value, 1) + ' °C'}
          yMin={Math.floor(Math.min(...actual.map(point => point.y), ...reference.map(point => point.y)) / 5) * 5}
          xRefLines={xRefLines} series={[{ key: 'actual', name: t('maintenance.scenario'), points: actual },
            ...(reference.length ? [{ key: 'reference', name: t('maintenance.fullLoad'), points: reference }] : [])]} />}
      </div>
      <label className="maintenance-scrubber">
        <span>{time(point.second)} · {num(point.gpus)} GPU · {num(point.availableITKW)} kW</span>
        <input aria-label={t('maintenance.gpuTimeline')} type="range" min={0} max={result.points.length - 1}
          value={cursor} onChange={event => setCursor(Number(event.target.value))} />
      </label>
      <p className="hint">{t('maintenance.modelHint')}</p>
      <details className="maintenance-racks">
        <summary>{t(direct ? 'maintenance.hallRackResults' : 'maintenance.rackResults')}</summary>
        <DataTable rows={direct ? [...affectedRacks, ...result.racks.filter(rack => !rack.onSelectedLoop)] : affectedRacks}
          rowKey={rack => rack.id} maxHeight={340} columns={[
          { key: 'rack', header: t('maintenance.rack'), render: rack => rack.tag },
          ...(direct ? [{ key: 'loop', header: t('maintenance.rackLoop'), render: (rack: CduRehearsalResult['racks'][number]) =>
            t(rack.onSelectedLoop ? 'maintenance.stoppedLoop' : 'maintenance.otherLoop') }] : []),
          { key: 'normal', header: t('maintenance.normalFlow'), num: true, render: rack => flow(rack.normalFlowLpm) },
          { key: 'outage', header: t('maintenance.outageFlow'), num: true, render: rack => flow(rack.outageFlowLpm) },
          ...(ramp ? [
            { key: 'requirement', header: t('maintenance.ramp.requiredFlow'), num: true,
              render: (rack: CduRehearsalResult['racks'][number]) => flow(rack.requiredFlowLpm) },
            { key: 'boosted', header: t('maintenance.ramp.boostedFlow'), num: true,
              render: (rack: CduRehearsalResult['racks'][number]) => rack.rampFlowLpm === undefined ? '—' : flow(rack.rampFlowLpm) },
          ] : []),
          { key: 'recovery', header: t('maintenance.recoveryFlow'), num: true, render: rack => flow(rack.recoveredFlowLpm) },
          { key: 'limit', header: t('maintenance.returnLimit'), num: true, render: rack => num(rack.returnLimitC, 1) + ' °C' },
          { key: 'time', header: t('maintenance.limitAt'), num: true, render: rack => limitTime(rack.initialReturnC, rack.temperatureLimitSec) },
          ...(reference.length ? [{ key: 'full', header: t('maintenance.fullLimitAt'), num: true,
            render: (rack: CduRehearsalResult['racks'][number]) => limitTime(rack.initialReturnC, rack.fullLoadLimitSec) }] : []),
        ]} />
      </details>
    </Section>
    {result.input.jobs.length > 0 && <Section title={t('maintenance.queueResult')}>
      <div data-rehearsal-queue>
        <DataTable rows={[...result.input.jobs]} rowKey={job => job.id} maxHeight={380} columns={[
          { key: 'name', header: t('maintenance.jobName'), render: job => job.name },
          { key: 'gpu', header: 'GPU', num: true, render: job => num(job.gpus) },
          { key: 'normal', header: t('maintenance.normalWait'), num: true, render: job => time(baseline.get(job.id)!.waitSec) },
          { key: 'wait', header: t('maintenance.rehearsedWait'), num: true, render: job => time(outcome.get(job.id)!.waitSec) },
          { key: 'finish', header: t('maintenance.finish'), num: true, render: job => {
            const row = outcome.get(job.id)!;
            return row.finishSec === null ? t('maintenance.state.' + row.state) : time(row.finishSec);
          } },
          { key: 'pauses', header: t('maintenance.pauses'), num: true, render: job => num(outcome.get(job.id)!.pauses) },
        ]} />
      </div>
    </Section>}
  </div>;
}
