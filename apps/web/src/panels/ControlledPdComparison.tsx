import { useEffect, useMemo, useRef, useState } from 'react';
import { inferencePromptTokens, type Project, type WorkloadBlueprint } from '@aidc/core';
import { fmt1, fmt2, fmtInt, fmtPct } from '../app/format.ts';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { DataTable, NumberField, Stat } from '../ui/controls.tsx';
import { LineChart } from '../ui/charts.tsx';
import type { ControlledPdStudyResult, WorkloadStudyRequest } from '../workers/workloadStudy.worker.ts';

export function ControlledPdComparison({ project, workload, allocatedGpus, accelerator }: {
  project: Project;
  workload: WorkloadBlueprint;
  allocatedGpus: number;
  accelerator?: string;
}) {
  const { t } = useI18n();
  const libraryVersion = useApp(state => state.libraryVersion);
  const [concurrentRequests, setConcurrentRequests] = useState(128);
  const [result, setResult] = useState<ControlledPdStudyResult>();
  const [selected, setSelected] = useState<number>();
  const [pending, setPending] = useState(false);
  const running = useRef<Worker | null>(null);
  const inf = workload.inference!;
  const prompt = inferencePromptTokens(inf);
  const report = result?.report;
  const point = report?.points.find(row => row.prefillReplicas === selected) ?? report?.points[0];
  const throughputSeries = useMemo(() => [{
    key: 'output',
    name: t('workload.controlledPd.output'),
    points: report?.points.map((row, x) => ({ x, y: row.outputTokensPerSec })) ?? [],
  }], [report, t]);
  const powerSeries = useMemo(() => [{
    key: 'power',
    name: t('workload.controlledPd.power'),
    color: 'var(--warning)',
    points: report?.points.map((row, x) => ({ x, y: row.averageItPowerKW })) ?? [],
  }], [report, t]);
  useEffect(() => {
    setResult(undefined);
    setSelected(undefined);
    setPending(false);
    return () => {
      running.current?.terminate();
      running.current = null;
    };
  }, [project, workload, libraryVersion, concurrentRequests]);

  const run = () => {
    if (running.current) return;
    try {
      const worker = new Worker(new URL('../workers/workloadStudy.worker.ts', import.meta.url), { type: 'module' });
      running.current = worker;
      setPending(true);
      const finish = (next: ControlledPdStudyResult) => {
        worker.terminate();
        if (running.current !== worker) return;
        running.current = null;
        setPending(false);
        setResult(next);
      };
      worker.onmessage = ({ data }: MessageEvent<ControlledPdStudyResult>) => finish(data);
      worker.onerror = () => finish({ error: 'Worker failed' });
      worker.onmessageerror = () => finish({ error: 'Invalid response' });
      worker.postMessage({ kind: 'controlled-pd', project, workload, concurrentRequests, library: libraryCache } satisfies WorkloadStudyRequest);
    } catch {
      running.current?.terminate();
      running.current = null;
      setPending(false);
      setResult({ error: 'Worker failed' });
    }
  };
  const split = (p: number, d: number) => t('workload.agenticPd.topology', { p, d });
  const chartSplit = (index: number) => {
    const row = report?.points[index];
    return row ? `P${row.prefillReplicas}/D${row.decodeReplicas}` : '';
  };
  const selectSplit = (index: number) => setSelected(report?.points[index]?.prefillReplicas);
  return <section className="pd-sizing" data-controlled-pd>
    <div className="pd-sizing-heading">
      <h4>{t('workload.controlledPd.title')}</h4>
      <button className="btn sm" type="button" data-ro-allow disabled={pending} onClick={run}>
        {t(pending ? 'workload.controlledPd.running' : 'workload.controlledPd.run')}
      </button>
    </div>
    <p className="hint">{[workload.model.name, accelerator].filter(Boolean).join(' · ')} · {t('workload.controlledPd.fixed', {
      gpus: fmtInt(report?.allocatedGpus ?? allocatedGpus), isl: fmtInt(inf.inputTokens), osl: fmtInt(inf.outputTokens), hit: fmtPct(prompt.hitRatio, 1),
    })}</p>
    <div style={{ maxWidth: 250 }} data-ro-allow>
      <NumberField label={t('workload.controlledPd.concurrency')} value={concurrentRequests} min={1} step={1}
        validate={Number.isSafeInteger} onChange={setConcurrentRequests}/>
    </div>
    {result && !point && <p className="caption" role="status">
      {t(result.error ? 'workload.pdSizing.error' : 'workload.controlledPd.unavailable')}
    </p>}
    {report && point && <>
      <div className="grid-4" style={{ margin: '10px 0' }} data-controlled-pd-selected aria-live="polite">
        <Stat label={t('workload.controlledPd.split')} value={split(point.prefillReplicas, point.decodeReplicas)}
          delta={t('workload.controlledPd.replicaGpus', { p: report.prefillGpus, d: report.decodeGpus })}/>
        <Stat label={t('workload.controlledPd.output')} value={`${fmtInt(point.outputTokensPerSec)} tok/s`}/>
        <Stat label={t('workload.controlledPd.power')} value={`${fmt1(point.averageItPowerKW)} kW`}/>
        <Stat label={t('workload.controlledPd.energy')} value={`${fmt2(point.kWhPerMillionOutputTokens)} kWh`}/>
      </div>
      {report.points.length > 1 && <div className="pd-comparison-charts">
        <LineChart title={t('workload.controlledPd.throughputChart')} series={throughputSeries}
          height={230} yMin={0} yFormat={value => `${fmtInt(value)} tok/s`}
          xFormat={chartSplit} showPoints cursorX={report.points.indexOf(point)} onSeek={selectSplit}/>
        <LineChart title={t('workload.controlledPd.powerChart')} series={powerSeries}
          height={230} yMin={0} yFormat={value => `${fmtInt(value)} kW`}
          xFormat={chartSplit} showPoints cursorX={report.points.indexOf(point)} onSeek={selectSplit}/>
      </div>}
      <DataTable rows={report.points} rowKey={row => String(row.prefillReplicas)} selectedKeys={[String(point.prefillReplicas)]}
        onRowClick={row => setSelected(row.prefillReplicas)} columns={[
          { key: 'split', header: t('workload.controlledPd.split'), render: row =>
            <button type="button" className="btn ghost sm" data-ro-allow data-pd-prefill={row.prefillReplicas}
              aria-pressed={row === point} onClick={() => setSelected(row.prefillReplicas)}>
              {split(row.prefillReplicas, row.decodeReplicas)}
            </button> },
          { key: 'output', header: t('workload.controlledPd.output'), num: true, render: row => `${fmtInt(row.outputTokensPerSec)} tok/s` },
          { key: 'power', header: t('workload.controlledPd.power'), num: true, render: row => `${fmt1(row.averageItPowerKW)} kW` },
          { key: 'energy', header: t('workload.controlledPd.energy'), num: true, render: row => `${fmt2(row.kWhPerMillionOutputTokens)} kWh` },
          { key: 'cycle', header: t('workload.controlledPd.cycle'), num: true, render: row => `${fmt2(row.cycleSeconds)} s` },
          { key: 'tpot', header: 'TPOT', num: true, render: row => `${fmt2(row.tpotMs)} ms` },
          { key: 'queue', header: t('workload.controlledPd.queue'), num: true, render: row => fmt1(row.queuedRequests) },
        ]}/>
      {report.sampled && <p className="caption">{t('workload.controlledPd.sampled')}</p>}
    </>}
    <p className="caption">{t('workload.controlledPd.method')}</p>
  </section>;
}
