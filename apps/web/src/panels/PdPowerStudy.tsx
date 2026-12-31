import { useEffect, useRef, useState } from 'react';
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

function KvSweep({ study }: { study: NonNullable<PdPowerReport['sweep']> }) {
  const { t } = useI18n();
  const tr = (key: string) => t('workload.pdPower.kv.' + key);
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
    <h5>{tr('title')}</h5>
    <p>Prefill {topology(study.prefill)} / Decode {topology(study.decode)}</p>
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
        {r.ioLimiter && <div className="hint">{t('storageStudy.' + r.ioLimiter)}</div>}</> },
      { key: 'power', header: tr('power'), num: true, render: r => r.meanKW == null ? '—' : power(r.meanKW) },
      { key: 'common', header: tr('common'), num: true, render: r => r.commonKW == null ? '—' : output(r.commonOutput!) + ' · ' + power(r.commonKW) },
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
  }, [project, workload, libraryVersion, peakLimitKW, storageHallId]);
  if (!inference) return null;

  const run = () => {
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
      worker.postMessage({ kind: 'pd-power', project, workload, peakLimitKW, storageHallId, library: libraryCache } satisfies WorkloadStudyRequest);
    } catch {
      running.current?.terminate();
      running.current = null;
      setPending(false);
      setResult({ error: 'Worker failed' });
    }
  };

  const report = result?.report;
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
      <button className="btn sm" type="button" data-ro-allow disabled={pending || inference.requestsPerSec <= 0} onClick={run}>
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
    {report && <>
      <p className="hint">{t('workload.pdPower.basis')}</p>
      {report.storage && <p role="status">{t('workload.pdPower.io', {
        hall: report.storage.hall, tier: t('storageStudy.cache.' + report.storage.tier),
        backend: t('storageStudy.backend.' + report.storage.backend),
        rate: output(report.storage.target.outputTokensPerSec),
      })} {report.storage.target.limiter && t('storageStudy.' + report.storage.target.limiter)}</p>}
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
      {report.sweep && <KvSweep study={report.sweep}/>}
      {traceSeries.length > 0 && <details className="pd-power-trace">
        <summary>{t('workload.pdPower.trace')}</summary>
        <LineChart series={traceSeries} height={176}
          yMin={0} xFormat={seconds => `${fmtInt(seconds)} s`} yFormat={power}
          refLines={[{ y: peakLimitKW, label: t('workload.pdPower.cap') }]}/>
      </details>}
    </>}
    {result && !report && <p className="hint" role="status">{t(result.error ? 'workload.pdPower.error' : 'workload.pdPower.unavailable')}</p>}
  </section>;
}
