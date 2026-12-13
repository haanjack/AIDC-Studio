import { useEffect, useState } from 'react';
import { inferenceXRackHardwareKey, projectAgenticPdCapacity, type CatalogItem, type InferenceXCacheBenchmark } from '@aidc/core';
import { fmt2, fmtInt, fmtPct } from '../app/format.ts';
import { useI18n } from '../i18n/index.ts';
import { DataTable, NumberField, Stat, StatusLabel } from '../ui/controls.tsx';

type PdRow = InferenceXCacheBenchmark & { pd: NonNullable<InferenceXCacheBenchmark['pd']> };

export function AgenticPdComparison({ rows, rack, allocatedGpus }: {
  rows: InferenceXCacheBenchmark[];
  rack: CatalogItem;
  allocatedGpus?: number;
}) {
  const { t } = useI18n();
  const [budget, setBudget] = useState(allocatedGpus ?? 0);
  const [ttftS, setTtftS] = useState(8);
  const [tpotMs, setTpotMs] = useState(12);
  const [selection, setSelection] = useState('');
  const hardware = inferenceXRackHardwareKey(rack);
  useEffect(() => {
    if (allocatedGpus != null && Number.isFinite(allocatedGpus) && allocatedGpus >= 0) setBudget(allocatedGpus);
  }, [allocatedGpus]);
  useEffect(() => {
    setSelection('');
  }, [hardware]);
  const matched = rows.filter((row): row is PdRow => row.hardware === hardware && !!row.pd);
  const cohorts = new Map<string, PdRow[]>();
  for (const row of matched) cohorts.set(row.pd.cohort, [...(cohorts.get(row.pd.cohort) ?? []), row]);
  const variety = (group: PdRow[]) => new Set(group.map(r => `${r.pd.prefillGpus}/${r.pd.decodeGpus}`)).size;
  const comparable = [...cohorts.values()].sort((a, b) => {
    return variety(b) - variety(a) || (b[0].measuredAt ?? '').localeCompare(a[0].measuredAt ?? '');
  })[0];
  if (!comparable || variety(comparable) < 2) return null;

  const entries = comparable.map(row => ({
    row, estimate: projectAgenticPdCapacity(row.pd, budget),
    meetsLatency: row.pd.ttftP90Ms <= ttftS * 1000 && row.pd.tpotP90Ms <= tpotMs,
  }));
  const current = entries.find(({ row }) => row.benchmarkId === selection) ?? entries[0];
  const { row, estimate } = current;
  const topology = (p: number, d: number) => t('workload.agenticPd.topology', { p, d });
  return <section className="card" data-agentic-pd-comparison style={{marginTop: 12}}>
    <h3>{row.model} · {t('workload.agenticPd.title')}</h3>
    <p className="hint">
      {row.accelerator} · {row.framework} · {row.precision?.toUpperCase()} · {row.measuredAt} ·{' '}
      {/^https?:\/\//i.test(row.sourceUrl ?? '')
        ? <a href={row.sourceUrl} target="_blank" rel="noreferrer">{t('workload.agenticPd.run')}</a>
        : <span>{t('workload.agenticPd.run')}</span>}
    </p>
    <div className="fields-3" data-ro-allow>
      <NumberField label={t('workload.agenticPd.budget')} value={budget} min={1} step={1} validate={Number.isSafeInteger} onChange={setBudget}/>
      <NumberField label={t('workload.agenticPd.ttftLimit')} value={ttftS} min={.01} step={.1} unit="s" onChange={setTtftS}/>
      <NumberField label={t('workload.agenticPd.tpotLimit')} value={tpotMs} min={.01} step={.5} unit="ms" onChange={setTpotMs}/>
    </div>
    <div className="grid-3" data-agentic-pd-selected style={{margin: '10px 0'}}>
      <Stat label={t('workload.agenticPd.deployment')} value={topology(estimate.prefillWorkers, estimate.decodeWorkers)}
        delta={t('workload.agenticPd.cells', { n: estimate.cells, used: estimate.usedGpus, budget })}/>
      <Stat label={t('workload.agenticPd.output')} value={estimate.cells ? `${fmtInt(estimate.outputTokensPerSec)} tok/s` : '–'}/>
      <Stat label={t('workload.agenticPd.latency')} value={`${fmt2(row.pd.ttftP90Ms / 1000)} s / ${fmt2(row.pd.tpotP90Ms)} ms`}
        delta={t(current.meetsLatency ? 'workload.agenticPd.meets' : 'workload.agenticPd.misses')}/>
    </div>
    <DataTable rows={entries} rowKey={entry => entry.row.benchmarkId} selectedKeys={[row.benchmarkId]}
      onRowClick={entry => setSelection(entry.row.benchmarkId)} columns={[
        { key: 'topology', header: t('workload.agenticPd.point'), render: ({row, estimate}) =>
          <button type="button" className="btn ghost sm" data-ro-allow data-agentic-pd-point={row.benchmarkId}
            aria-pressed={row.benchmarkId === current.row.benchmarkId}
            onClick={() => setSelection(row.benchmarkId)}>
            {topology(row.pd.prefillWorkers, row.pd.decodeWorkers)} → {topology(estimate.prefillWorkers, estimate.decodeWorkers)}
          </button> },
        { key: 'load', header: t('workload.agenticPd.concurrency'), num: true, render: ({row}) => fmtInt(row.concurrency) },
        { key: 'hit', header: t('workload.cache.col.gpu'), num: true, render: ({row}) => fmtPct(row.gpuHitRate, 1) },
        { key: 'output', header: t('workload.agenticPd.output'), num: true, render: ({estimate}) => estimate.cells ? `${fmtInt(estimate.outputTokensPerSec)} tok/s` : '–' },
        { key: 'latency', header: t('workload.agenticPd.latency'), num: true, render: ({row}) => `${fmt2(row.pd.ttftP90Ms / 1000)} s / ${fmt2(row.pd.tpotP90Ms)} ms` },
        { key: 'status', header: t('workload.agenticPd.target'), render: ({meetsLatency}) => <StatusLabel severity={meetsLatency ? 'good' : 'warning'}>
          {t(meetsLatency ? 'workload.agenticPd.meets' : 'workload.agenticPd.misses')}
        </StatusLabel> },
      ]}/>
    <p className="caption">{t('workload.agenticPd.method')}</p>
  </section>;
}
