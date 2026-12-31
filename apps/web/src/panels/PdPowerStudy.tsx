import { useEffect, useRef, useState } from 'react';
import { MODEL_PRESETS, jointDefaults, type JointSettings } from '@aidc/core';
import type { InferenceParallelism, PdPowerPoint, PdPowerReport, Project, WorkloadBlueprint } from '@aidc/core';
import { fmt1, fmt2, fmtInt } from '../app/format.ts';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { BarChart, LineChart } from '../ui/charts.tsx';
import { DataTable, NumberField } from '../ui/controls.tsx';
import type { PdPowerStudyResult, WorkloadStudyRequest } from '../workers/workloadStudy.worker.ts';

const power = (kw: number) => `${fmt1(kw)} kW`;
const output = (tokens: number) => `${fmtInt(tokens)} tok/s`;
const topology = ({ tp, ep, dp, pp, cp }: InferenceParallelism) =>
  `TP${tp} · EP${ep} · DP${dp}${pp > 1 ? ` · PP${pp}` : ''}${cp > 1 ? ` · CP${cp}` : ''}`;

function PowerComparison({ points, by, peakLimitKW, targetOutput }: {
  points: PdPowerReport['sameBudget'];
  by: 'meanKW' | 'output';
  peakLimitKW: number;
  targetOutput: number;
}) {
  const { t } = useI18n();
  const fixedOutput = by === 'meanKW';
  const format = fixedOutput ? power : output;
  const rows = (['reference', 'tuned'] as const).flatMap(key => points[key] ? [{ ...points[key], key }] : []);
  const a = points.reference;
  const b = points.tuned;
  const delta = a && b ? 100 * ((b[by] / a[by]) - 1) : undefined;
  return <section className="card pd-power-comparison" data-pd-power-view={by}>
    <h5>{t(fixedOutput ? 'workload.pdPower.sameOutput' : 'workload.pdPower.sameBudget', {
      output: output(targetOutput),
      cap: fmt2(peakLimitKW),
    })}</h5>
    {delta !== undefined && a && b && <p className="pd-power-result">
      <strong>{format(a[by])} → {format(b[by])}</strong>
      <span>{delta > 0 ? '+' : ''}{fmt1(delta)}%</span>
    </p>}
    {rows.length < 2 && <p className="hint">{t(!rows.length ? 'workload.pdPower.noPass' : 'workload.pdPower.noReference')}</p>}
    {rows.length > 0 && <>
      <BarChart title={t(fixedOutput ? 'workload.controlledPd.power' : 'workload.controlledPd.output')} data={rows.map(row => ({
        label: t(`workload.pdPower.${row.key}`), values: { [by]: row[by] },
      }))} series={[{ key: by, name: t(fixedOutput ? 'workload.controlledPd.power' : 'workload.controlledPd.output'),
        color: fixedOutput ? 'var(--warning)' : 'var(--series-1)' }]} format={format} labelWidth={120}/>
      <DataTable rows={rows} rowKey={row => row.key} columns={[
        { key: 'name', header: t('workload.pdPower.layout'), render: row => t(`workload.pdPower.${row.key}`) },
        { key: 'p', header: 'Prefill', render: row => topology(row.prefill) },
        { key: 'd', header: 'Decode', render: row => topology(row.decode) },
        { key: 'gpu', header: 'GPU', num: true, render: row => fmtInt(row.gpus) },
        { key: 'latency', header: 'TTFT / TPOT', num: true, render: row => `${fmt1(row.ttftMs)} / ${fmt1(row.tpotMs)} ms` },
        { key: 'power', header: t(fixedOutput ? 'workload.pdPower.energy' : 'workload.pdPower.meanPeak'),
          num: true, render: row => fixedOutput ? `${fmt2(row.meanKW * 1e6 / (3600 * row.output))} kWh`
            : `${fmt1(row.meanKW)} / ${power(row.peakKW)}` },
      ]}/>
    </>}
  </section>;
}

type Accounting = 'service' | 'queue' | 'full';
function KvSweep({ study, accounting, budget }: { accounting: Accounting; budget: number; study: NonNullable<PdPowerReport['sweep']> }) {
  const { t } = useI18n();
  const tr = (key: string) => t(`workload.pdPower.kv.${key}`);
  const ms = (v?: number) => v == null ? '—' : fmt2(v);
  const series = [...new Set(study.rows.map(row => row.context))].map((context, i) => ({
    key: String(context), name: fmtInt(context) + ' tokens', color: ['var(--series-1)', 'var(--warning)', 'var(--series-3)'][i],
    points: study.rows.filter(row => row.context === context).map(row => ({ x: row.hit, y: row.maxOutput ?? 0 })),
  }));
  const matched = series.flatMap(line => {
    const rows = study.rows.filter(r => r.context === Number(line.key) && r.commonKW != null);
    return rows.length ? [{ ...line, name: line.name + ' · ' + output(rows[0].commonOutput!),
      points: rows.map(r => ({ x: r.hit, y: r.commonKW! })) }] : [];
  });
  return <section className="card" data-kv-sweep>
    <h5>{tr('title')} · {tr(accounting)} · {power(budget)}</h5>
    <p>{t('workload.pdPower.split', { prefill: topology(study.prefill), decode: topology(study.decode) })}</p>
    <p className="hint">{tr('method')}</p>
    <div className="pd-comparison-charts">
      <div><h5>{tr('max')}</h5>
        <LineChart series={series} height={190} yMin={0} xFormat={v => fmt1(v) + '%'} yFormat={output}/></div>
      {matched.length > 0 && <div><h5>{tr('common')}</h5>
        <LineChart series={matched} height={190} yMin={0} xFormat={v => fmt1(v) + '%'} yFormat={power}/></div>}
    </div>
    <DataTable rows={study.rows} rowKey={r => r.context + '-' + r.hit} columns={[
      { key: 'input', header: tr('input'), num: true, render: r => fmtInt(r.context) },
      { key: 'hit', header: tr('hit'), num: true, render: r => fmt1(r.hit) + '%' },
      { key: 'max', header: tr('max'), num: true, render: r => <>{r.maxOutput ? output(r.maxOutput) : '—'}
        {r.ioLimiter && <div className="hint">{t(`storageStudy.${r.ioLimiter}`)}</div>}</> },
      { key: 'power', header: tr('power'), num: true, render: r => r.meanKW == null ? '—' : power(r.meanKW) },
      { key: 'common', header: tr('common'), num: true, render: r => r.commonKW == null ? '—' : output(r.commonOutput!) + ' · ' + power(r.commonKW) },
      ...(accounting === 'full' ? [{ key: 'storage', header: tr('rack'), num: true,
        render: (r: typeof study.rows[number]) => r.storageKW == null ? '—' : fmt2(r.storageKW) }] : []),
      ...(accounting !== 'service' ? [{ key: 'queueMs', header: tr('wait'), num: true,
        render: (r: typeof study.rows[number]) => ms(r.queueMs) }] : []),
      { key: 'latency', header: 'TTFT / TPOT (ms)', num: true, render: r => ms(r.ttftMs) + ' / ' + ms(r.tpotMs) },
      { key: 'read', header: tr('read'), num: true, render: r => ms(r.readMs) + ' / ' + ms(r.breakEvenMs) },
      { key: 'choice', header: tr('choice'), render: r => r.breakEvenMs == null ? '—' :
        tr(Math.abs(r.breakEvenMs - r.readMs!) < 0.005 ? 'tie' : r.readMs! < r.breakEvenMs ? 'restore' : 'compute') },
    ]}/>
    <p className="hint">{tr('note')}</p>
  </section>;
}

export function PdPowerStudy({ project, workload, allocatedGpus, accelerator }: {
  project: Project; workload: WorkloadBlueprint; allocatedGpus: number; accelerator?: string;
}) {
  const { t } = useI18n();
  const libraryVersion = useApp(state => state.libraryVersion);
  const [peakLimitKW, setPeakLimitKW] = useState(140);
  const [accounting, setAccounting] = useState<Accounting>('full');
  const [settings, configure] = useState<JointSettings>(jointDefaults);
  const jt = (key: string) => t(`workload.pdPower.joint.${key}`);
  const [storageSelection, selectStorage] = useState('');
  const storageHalls = project.halls.filter(hall => Array.isArray(workload.storageScenarios) && workload.storageScenarios.some(row => row?.hallId === hall.id));
  const storageHallId = storageHalls.find(hall => hall.id === storageSelection)?.id;
  const [result, setResult] = useState<PdPowerStudyResult>();
  const [pending, setPending] = useState(false);
  const running = useRef<Worker | null>(null);
  const { inference } = workload;
  useEffect(() => {
    setResult(undefined);
    setPending(false);
    return () => {
      running.current?.terminate();
      running.current = null;
    };
  }, [project, workload, libraryVersion, peakLimitKW, storageHallId, accounting, settings]);
  if (!inference) return null;

  const run = (joint = false) => {
    if (running.current) return;
    setResult(undefined);
    try {
      const worker = new Worker(new URL('../workers/workloadStudy.worker.ts', import.meta.url), { type: 'module' });
      const finish = (next: PdPowerStudyResult) => {
        worker.terminate();
        if (running.current !== worker) return;
        running.current = null;
        setPending(false);
        setResult(next);
      };
      running.current = worker;
      setPending(true);
      worker.onmessage = ({ data }: MessageEvent<PdPowerStudyResult>) => finish(data);
      worker.onerror = worker.onmessageerror = () => finish({ error: 'Worker failed' });
      worker.postMessage(joint && storageHallId
        ? { kind: 'joint', project, workload, peakLimitKW, storageHallId, settings, library: libraryCache } satisfies WorkloadStudyRequest
        : { kind: 'pd-power', project, workload, peakLimitKW, storageHallId, accounting, library: libraryCache } satisfies WorkloadStudyRequest);
    } catch {
      running.current?.terminate();
      running.current = null;
      setPending(false);
      setResult({ error: 'Worker failed' });
    }
  };

  const report = result?.report;
  const joint = result?.joint;
  const best = joint?.best;
  const scenario = storageHallId && workload.storageScenarios?.find(s => s?.hallId === storageHallId)?.input;
  const fields = (keys: Exclude<keyof JointSettings, 'placement' | 'modelId' | 'stepPct'>[]) => keys.map(key => <NumberField key={key}
    label={jt(key)} value={settings[key] ?? 0} min={0} max={key === 'draftTokens' ? 16 : key === 'acceptancePct' ? 100 : 1e6}
    step={key === 'draftTokens' ? 1 : 'any'} validate={key === 'draftTokens' ? Number.isInteger : undefined}
    onChange={v => configure(prev => ({ ...prev, [key]: v }))}/>);
  const targetOutput = inference.requestsPerSec * inference.outputTokens;
  const traceSeries = (['reference', 'tuned'] as const).flatMap(key => {
    const point: PdPowerPoint | undefined = report?.sameBudget[key];
    return point ? [{ key, name: t(`workload.pdPower.${key}`),
      color: key === 'reference' ? 'var(--warning)' : 'var(--series-1)',
      points: point.trace.map(sample => ({ x: sample.t, y: sample.powerKW })) }] : [];
  });
  return <section className="pd-sizing" data-pd-power aria-busy={pending}>
    <div className="pd-sizing-heading">
      <h4>{t('workload.pdPower.title')}</h4>
      <button className="btn sm" type="button" data-ro-allow disabled={pending || inference.requestsPerSec <= 0} onClick={() => run()}>
        {t(pending ? 'workload.pdPower.running' : 'workload.pdPower.run')}
      </button>
    </div>
    <p className="hint">{t('workload.pdPower.conditions', {
      model: [workload.model.name, accelerator].filter(Boolean).join(' · '), gpus: fmtInt(allocatedGpus),
      ttft: fmt2(inference.ttftSloMs), tpot: fmt2(inference.tpotSloMs), rate: fmt2(inference.requestsPerSec) })}</p>
    <div className="pd-power-input" data-ro-allow>
      <NumberField label={t('workload.pdPower.cap')} value={peakLimitKW} min={1} step="any" unit="kW" onChange={setPeakLimitKW}/>
    </div>
    {storageHalls.length > 0 && <label className="row wrap" data-ro-allow>{t('workload.pdPower.storage')}
      <select value={storageHallId ?? ''} onChange={e => selectStorage(e.target.value)}>
        <option value="">{t('workload.pdPower.skipStorage')}</option>
        {storageHalls.map(hall => <option key={hall.id} value={hall.id}>{hall.name}</option>)}
      </select>
    </label>}
    {storageHallId && <label className="row wrap" data-ro-allow>{t('workload.pdPower.kv.scope')}
      <select name="accounting" value={accounting} onChange={e => setAccounting(e.target.value as Accounting)}>
        {(['service', 'queue', 'full'] as const).map(mode => <option key={mode} value={mode}>{t(`workload.pdPower.kv.${mode}`)}</option>)}
      </select>
    </label>}
    {scenario && scenario.cacheTier !== 'off' && <section className="card" data-joint-study data-ro-allow>
      <div className="pd-sizing-heading"><h4>{jt('title')}</h4>
        <button className="btn sm" type="button" data-joint-run disabled={pending || inference.requestsPerSec <= 0}
          onClick={() => run(true)}>{pending ? t('workload.pdPower.running') : jt('run')}</button>
      </div>
      <p className="hint">{jt('scope')}</p>
      <div className="rehearsal-fields">
        <label>{jt('step')}<select value={settings.stepPct} onChange={e => configure({ ...settings, stepPct: Number(e.target.value) })}>
          {[5,10,20,25,50].map(v => <option key={v} value={v}>{v}%</option>)}</select></label>
        {fields(['draftTokens','acceptancePct'])}
        <label>{jt('profile')}<select name="draft-model" value={settings.modelId ?? ''}
          onChange={e => configure({ ...settings, modelId: e.target.value, sharedRatio: 0, dedicatedRatio: 0, sharedW: 0, dedicatedW: 0 })}>
          <option value="">{jt('simple')}</option>
          {MODEL_PRESETS.map(m => <option key={m.id} value={m.id}>{m.name} · {m.paramsB}B</option>)}
        </select></label>
      </div>
      {settings.modelId && <p className="hint">{jt(settings.draftTokens ? 'profileHint' : 'enable')}</p>}
      <details><summary>{jt('assumptions')}</summary>
        <div className="rehearsal-fields">{fields(settings.modelId
          ? ['verifyCostPct','handoffMs','copyMsPerGB','joulesPerGB']
          : ['draftCostPct','verifyCostPct','draftWatts','copyMsPerGB','joulesPerGB'])}</div>
        {settings.modelId ? <>
          <p>{jt('modelFormula')}</p>
          <h5>{jt('calibration')}</h5><p>{jt('paired')}</p>
          <div className="rehearsal-fields">{fields(['sharedRatio','dedicatedRatio','sharedW','dedicatedW'])}</div>
        </> : <><p>{jt('formula')}</p><p>{jt('io')}</p><p className="hint">{jt('limits')}</p></>}
        <button className="btn sm" type="button" onClick={() => configure(jointDefaults)}>{jt('reset')}</button>
      </details>
      {joint && <div data-joint-results>
        {joint.compare ? <p>{t('workload.pdPower.joint.count', { n: fmtInt(joint.evaluated), tokens: fmt2(joint.draft.accepted) })}
          {joint.sampled && t('workload.pdPower.sampled')}</p> : <p>{t('workload.pdPower.joint.summary', { n: fmtInt(joint.evaluated), hit: fmt1(joint.hit),
          tokens: fmt2(joint.draft.accepted), factor: fmt2(joint.draft.factor) })} {joint.sampled && t('workload.pdPower.sampled')}</p>}
        {best?.point ? <p className="pd-power-result"><strong>{jt('winner')} · {output(best.point.output)}</strong>
          <span>{best.placement && jt(best.placement) + ' · '}KV {best.fraction}% · {t('workload.pdPower.split', { prefill: topology(best.point.prefill), decode: topology(best.point.decode) })}</span>
        </p> : <p role="status">{t('workload.pdPower.noPass')}</p>}
        <DataTable rows={joint.rows} rowKey={r => (r.placement ?? '') + r.fraction} columns={[
          ...(joint.compare ? [{ key: 'placement', header: jt('where'), render: (r: typeof joint.rows[number]) => jt(r.placement!) }] : []),
          { key: 'kv', header: jt('fraction'), render: r => <strong>{r.fraction}%{r.fraction === best?.fraction && r.placement === best?.placement ? ' ✓' : ''}</strong> },
          { key: 'actual', header: jt('actual'), render: r => fmt1(r.restorePct) + '% / ' + fmt1(r.spillPct) + '%' },
          { key: 'p', header: 'Prefill', render: r => r.point ? topology(r.point.prefill) : '—' },
          { key: 'd', header: 'Decode', render: r => r.point ? topology(r.point.decode) : '—' },
          { key: 'gpu', header: 'GPU', num: true, render: r => r.point?.gpus ?? '—' },
          { key: 'output', header: t('workload.pdPower.kv.max'), num: true, render: r => r.point ? output(r.point.output) : '—' },
          { key: 'kw', header: t('workload.pdPower.meanPeak'), num: true, render: r => r.point ? fmt2(r.point.meanKW) + ' / ' + power(r.point.peakKW) : '—' },
          { key: 'ms', header: 'TTFT / TPOT (ms)', num: true, render: r => r.point ? fmt2(r.point.ttftMs) + ' / ' + fmt2(r.point.tpotMs) : '—' },
        ]}/>
        {joint.compare && <>
          <h5>{jt('footprint')}</h5>
          <DataTable rows={(['shared','dedicated'] as const).map(placement => {
            const winner = joint.rows.filter(r => r.placement === placement && r.point).sort((a,b) =>
              b.point!.output - a.point!.output || a.point!.meanKW - b.point!.meanKW)[0];
            return { placement, info: winner?.point?.draftInfo, output: winner?.point?.output };
          })} rowKey={r => r.placement} columns={[
            { key: 'placement', header: jt('where'), render: r => jt(r.placement) },
            { key: 'out', header: t('workload.pdPower.kv.max'), render: r => r.output ? output(r.output) : '—' },
            { key: 'extra', header: jt('reserved'), render: r => r.info?.extraGpus ?? '—' },
            { key: 'batch', header: jt('batch'), render: r => r.info?.batch ?? '—' },
            { key: 'target', header: jt('target'), render: r => r.info ? fmt2(r.info.targetGB) : '—' },
            { key: 'memory', header: jt('memory'), render: r => r.info ? fmt2(r.info.weights) + ' + ' + fmt2(r.info.kv) : '—' },
            { key: 'watts', header: jt('watts'), render: r => r.info ? fmt1(r.info.watts) : '—' },
          ]}/>
        </>}
      </div>}
    </section>}
    {report && <>
      <p className="hint">{t('workload.pdPower.basis')}</p>
      {report.storage && <p role="status">{t('workload.pdPower.io', {
        hall: report.storage.hall, tier: t(`storageStudy.cache.${report.storage.tier}`),
        backend: t(`storageStudy.backend.${report.storage.backend}`),
        rate: output(report.storage.target.outputTokensPerSec),
      })} {report.storage.target.limiter && t(`storageStudy.${report.storage.target.limiter}`)}</p>}
      {report.minimumPeak && <p data-pd-minimum-peak>{t('workload.pdPower.minimumPeak', {
        target: output(targetOutput), peak: power(report.minimumPeak.peakKW),
        p: topology(report.minimumPeak.prefill), d: topology(report.minimumPeak.decode),
      })} {t(report.minimumPeak.peakKW > peakLimitKW ? 'workload.pdPower.short' : 'workload.pdPower.spare',
        { value: power(Math.abs(peakLimitKW - report.minimumPeak.peakKW)) })}</p>}
      <div className="pd-comparison-charts" data-pd-power-results>
        <PowerComparison points={report.sameOutput} by="meanKW" peakLimitKW={peakLimitKW} targetOutput={targetOutput}/>
        <PowerComparison points={report.sameBudget} by="output" peakLimitKW={peakLimitKW} targetOutput={targetOutput}/>
      </div>
      <p className="caption">{t('workload.pdPower.method', {
        n: fmtInt(report.evaluated), p: fmtInt(report.referenceGpus[0]), d: fmtInt(report.referenceGpus[1]),
      })} {report.sampled && t('workload.pdPower.sampled')}</p>
      {report.sweep && <KvSweep study={report.sweep} accounting={accounting} budget={peakLimitKW}/>}
      {traceSeries.length > 0 && <details className="pd-power-trace">
        <summary>{t('workload.pdPower.trace')}</summary>
        <LineChart series={traceSeries} height={176}
          yMin={0} xFormat={seconds => `${fmtInt(seconds)} s`} yFormat={power}
          refLines={[{ y: peakLimitKW, label: t('workload.pdPower.cap') }]}/>
      </details>}
    </>}
    {result && !report && !joint && <p className="hint" role="status">{t(result.error ? 'workload.pdPower.error' : 'workload.pdPower.unavailable')}</p>}
  </section>;
}
