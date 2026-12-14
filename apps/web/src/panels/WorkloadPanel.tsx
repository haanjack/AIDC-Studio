import {useWorkloadNav} from '../app/workloadNav.ts';
import {openSimulation} from '../app/simulationNav.ts';
import {PanelTabs} from '../ui/PanelTabs.tsx';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  layoutOptionsFromProject,acceleratorCatalogId,acceleratorPeakSource, applyModelPreset, BENCHMARKS, calibrateFromBenchmark, calibrationRecord, catalogItems, REF_POD_TEMPLATE, effectiveShare,
  fillRemainder, findBenchmark, findCatalogItem, findModelPreset, INFERENCE_HBM_UTILIZATION, inferenceMemoryEstimate, inferenceParallelismFor, inferencePromptTokens, inferenceReplicaGpus, inferenceXModelName, inferenceXPerformanceCurves, inferenceXPredictionBenchmark, MFU_DEFAULT, MODEL_PRESETS, NODE_SPECS, normalizeShares, peakFlopsFor, podSizing, predictInferenceXPerformance, rankInferenceXBenchmarks, rankInferenceXCacheBenchmarks,
  applyWorkloadPatch, paretoPointPatch, presetModifiedFields, scaleWarning, shareState, takeShareDetailed, workloadClusterId, workloadClusterPeers, workloadPool, workloadPatchChanges,
  analyzeTrainingWorkloadTopologies, trainingCandidatePatch, type TrainingTopologyCandidate, type TrainingTopologyReport, type TrainingMemoryEstimate, trainingRecomputeFlopFactor,
  type BenchmarkRow, type CalibrationPrecision, type CalibrationWarning, type CatalogItem, type SizingSuggestion, type UserMeasurement,
  type InferenceMemoryEstimate, type InferenceParallelism, type InferenceWorkloadParetoPoint, type InferenceWorkloadParetoReport, type InferenceXCacheBenchmark, type InferenceXHardwarePrediction, type InferenceXPerformanceCurvePoint, type InferenceXPerformanceCurveReport, type InferenceXPredictionReport, type WorkloadAnalysis, type WorkloadBlueprint, type WorkloadKind,
} from '@aidc/core';
import { libraryCache, syncImportedBenchmarkBaseline, useApp } from '../store/appStore.ts';
import { WORKLOAD_TEMPLATES, type WorkloadTemplate } from '../app/derived.ts';
import { WorkloadChooser } from './WorkloadChooser.tsx';
import { api, downloadText } from '../app/api.ts';
import { fmt1, fmt2, fmtInt, fmtMoney, fmtPct, fmtPower } from '../app/format.ts';
import { useI18n } from '../i18n/index.ts';
import { BarChart, LineChart } from '../ui/charts.tsx';
import { DataTable, Empty, Field, NumberField, Section, Seg, Select, SelectField, SourceBadge, Stat, StatusIcon, StatusLabel, TextField, Toggle } from '../ui/controls.tsx';
import { Icon } from '../ui/icons.tsx';
import { Term } from '../ui/Term.tsx';
import { WorkloadTargets, workloadTargetStatus } from './WorkloadTargets.tsx';
import { WorkloadTrial, WorkloadTrialHistory } from './WorkloadTrial.tsx';
import { WorkloadRehearsal } from './WorkloadRehearsal.tsx';
import { WorkloadStorageStudy } from './WorkloadStorageStudy.tsx';
import { PdSizingStudy } from './PdSizingStudy.tsx';
import { AgenticPdComparison } from './AgenticPdComparison.tsx';
import { ControlledPdComparison } from './ControlledPdComparison.tsx';
import { useReadOnly } from '../ui/Collab.tsx';
import type { ParetoStudyResult, WorkloadStudyRequest } from '../workers/workloadStudy.worker.ts';

/** Network + services share of IT power on top of the GPU racks (estimate). */
const NETWORK_SHARE = 0.08;
/** Perimeter CRAH zone on both row ends (CRAH depth + service clearance + aisle, SU generator) and margins (estimate). */
const CRAH_ZONE_M = 3.65;
const MARGIN_M = 1.0;
const SERVICES_ROW_M = 4.0;

type TargetKind = 'train-days' | 'tokens-per-s';
type Translate = (key: string, params?: Record<string, string | number>) => string;
type Tag = 'compute' | 'memory' | 'bytes' | 'calib' | 'power' | 'goodput';
const TAG_COLOR: Record<Tag, string> = { compute: '#93bdf0', memory: '#c9a9f2', bytes: '#7fd8b5', calib: '#e5b95e', power: '#f0a58f', goodput: '#cfd3d8' };

const isTrainingKind = (k: WorkloadKind) => k === 'llm-pretrain' || k === 'llm-finetune';

/** One-line "what this field affects" hint: impact tags + short text (rendered visibly under the control). */
function Affects({ tags, text, t }: { tags: Tag[]; text: string; t: Translate }) {
  return (
    <span>
      {tags.map((k) => (
        <span key={k} className="badge" style={{ color: TAG_COLOR[k], marginRight: 4, fontSize: 11.5, padding: '0 5px' }}>{t(`workload.tag.${k}`)}</span>
      ))}
      {text}
    </span>
  );
}

function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  if (!/^https?:\/\//i.test(href)) return <span title={href}>{children}</span>;
  return <a href={href} target="_blank" rel="noreferrer">{children}</a>;
}

function fmtMemoryGB(gb: number): string {
  if (!Number.isFinite(gb)) return '–';
  return Math.abs(gb) < 1 ? `${fmt1(gb * 1000)} MB` : `${fmt1(gb)} GB`;
}

function fmtTokensPerMW(value: number): string {
  if (!Number.isFinite(value)) return '–';
  return `${fmt2(value / 1_000_000)} M tok/s/MW`;
}

function InferenceParallelFields({ title, value, onChange, memory, contextLimit, derivedDp, moe, t }: {
  title: string;
  value: InferenceParallelism;
  onChange: (next: InferenceParallelism) => void;
  memory?: InferenceMemoryEstimate;
  contextLimit: number;
  derivedDp?: number;
  moe: boolean;
  t: Translate;
}) {
  const minTp = memory?.minimumTp ?? 1;
  const set = (key: keyof InferenceParallelism, raw: number) => onChange({ ...value, [key]: Math.max(key === 'tp' ? minTp : 1, Math.round(raw)) });
  const setDp = (raw: number) => {
    const next = { ...value };
    if (raw > 0) next.dp = Math.max(1, Math.round(raw));
    else delete next.dp;
    onChange(next);
  };
  const replicaGpus = inferenceReplicaGpus(value);
  return (
    <div className="card" style={{ background: 'var(--surface-2)' }}>
      <div className="row" style={{ justifyContent: 'space-between', marginBottom: 6 }}>
        <strong>{title}</strong>
        <span className="badge">{value.dp
          ? t('workload.parallel.poolGpus', { replicas: value.dp, per: replicaGpus, total: value.dp * replicaGpus })
          : t('workload.parallel.replicaGpusAuto', { n: replicaGpus, dp: derivedDp ?? '–' })}</span>
      </div>
      {memory && (
        <div style={{ marginBottom: 8 }}>
          <div className="row wrap" style={{ gap: 6 }}>
            <StatusLabel severity={memory.fits ? 'good' : 'error'}>{t(memory.fits ? 'workload.memory.fits' : 'workload.memory.oom')}</StatusLabel>
            <span className="hint">{t('workload.memory.breakdown', {
              weights: fmtMemoryGB(memory.weightGBPerGpu), kv: fmtMemoryGB(memory.kvGBPerGpu), used: fmtMemoryGB(memory.totalGBPerGpu),
              usable: fmtMemoryGB(memory.usableHbmGB), physical: fmtMemoryGB(memory.gpuMemoryGB), pct: fmtPct(memory.hbmUtilization),
            })}</span>
          </div>
          <p className="caption" style={{ margin: '4px 0 0' }}>{t('workload.memory.basis', { wp: memory.weightPrecision.toUpperCase(), kvp: memory.kvPrecision.toUpperCase(), tokens: fmtInt(memory.tokenResidency), limit: fmtInt(contextLimit) })}</p>
          {memory.kvPrecision === 'fp4' && <p className="caption" style={{ margin: '3px 0 0' }}>{t('workload.memory.fp4Kv')}</p>}
          {memory.minimumTp ? (
            <div className="row wrap" style={{ gap: 6, marginTop: 5 }}>
              <span className={`pill ${memory.crossesScaleUp ? 'warn' : 'good'}`}><span className="dot" />{t('workload.memory.minimumTp', { tp: memory.minimumTp })}</span>
              {memory.topology.tp !== memory.minimumTp && <button className="btn sm" onClick={() => onChange({ ...value, tp: memory.minimumTp! })}>{t('workload.memory.apply')}</button>}
              {memory.crossesScaleUp && <span className="hint">{t('workload.memory.scaleOutWarning')}</span>}
            </div>
          ) : <p className="hint warn-text" style={{ margin: '5px 0 0' }}>{t('workload.memory.noFit')}</p>}
        </div>
      )}
      <div className="fields-2">
        <NumberField label={t('workload.f.infTpOverride')} value={value.tp} min={minTp} onChange={(v) => set('tp', v)} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.infTp')} t={t} />} />
        <NumberField label="CP" value={value.cp} min={1} onChange={(v) => set('cp', v)} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.infCp')} t={t} />} />
        <NumberField label="PP" value={value.pp} min={1} onChange={(v) => set('pp', v)} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.infPp')} t={t} />} />
        <NumberField label="EP" value={value.ep} min={1} onChange={(v) => set('ep', v)} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.infEp')} t={t} />} />
        {moe && <SelectField
          label={t('workload.f.expertMapping')}
          value={value.expertMapping ?? 'shared'}
          options={[
            { value: 'shared', label: t('workload.parallel.expertShared') },
            { value: 'orthogonal', label: t('workload.parallel.expertOrthogonal') },
          ]}
          onChange={(v) => onChange({ ...value, expertMapping: v })}
          hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.expertMapping')} t={t} />}
        />}
        <NumberField label={t('workload.f.infDp')} value={value.dp ?? 0} min={0} onChange={setDp} hint={<Affects tags={['compute', 'power']} text={t('workload.h.infDp', { dp: derivedDp ?? '–' })} t={t} />} />
      </div>
    </div>
  );
}

function InferenceThroughputCharts({ inf, wa, t }: {
  inf: NonNullable<WorkloadBlueprint['inference']>;
  wa: WorkloadAnalysis;
  t: Translate;
}) {
  if (wa.outputTokensPerSec == null || wa.totalTokensPerSec == null || wa.maxRequestsPerSec == null) return null;
  const maxRps = Math.max(1, inf.requestsPerSec, wa.maxRequestsPerSec) * 1.15;
  const requestRatePoints = [...new Set([
    ...Array.from({ length: 13 }, (_, i) => (maxRps * i) / 12),
    inf.requestsPerSec,
    wa.maxRequestsPerSec,
  ])].sort((a, b) => a - b);
  const tokensPerRequest = inf.inputTokens + inf.outputTokens;
  const cachedPrefix = Number(wa.details?.cachedPrefixTokens ?? Math.min(inf.inputTokens, Math.max(0, inf.cachedPrefixTokens ?? 0)));
  const uncachedInput = Number(wa.details?.uncachedInputTokens ?? Math.max(0, inf.inputTokens - cachedPrefix));
  const computedTokensPerRequest = uncachedInput + inf.outputTokens;
  const perGpuRows = [
    { label: t('workload.res.perGpuModel'), value: Number(wa.details?.modeledOutputTokensPerSecPerGpu ?? 0) },
    ...(wa.details?.calibratedOutputTokensPerSecPerGpu != null
      ? [{ label: t('workload.res.perGpuCalibration'), value: Number(wa.details.calibratedOutputTokensPerSecPerGpu) }]
      : []),
    { label: t('workload.res.perGpuDesign'), value: Number(wa.details?.designOutputTokensPerSecPerGpu ?? 0) },
    { label: t('workload.res.perGpuAllocated'), value: Number(wa.details?.allocatedOutputTokensPerSecPerGpu ?? 0) },
  ].filter((row) => Number.isFinite(row.value) && row.value >= 0);

  return (
    <div style={{ marginTop: 12 }}>
      <div className="grid-2">
        <LineChart
          title={t('workload.res.clusterCurve')}
          series={[
            {
              key: 'demand', name: t('workload.res.requestedTokens'),
              points: requestRatePoints.map((rps) => ({ x: rps, y: rps * tokensPerRequest })),
            },
            {
              key: 'served', name: t('workload.res.servedTokens'),
              points: requestRatePoints.map((rps) => ({ x: rps, y: Math.min(rps, wa.maxRequestsPerSec!) * tokensPerRequest })),
            },
            ...(cachedPrefix > 0 ? [{
              key: 'computed', name: t('workload.res.computedTokens'),
              points: requestRatePoints.map((rps) => ({ x: rps, y: Math.min(rps, wa.maxRequestsPerSec!) * computedTokensPerRequest })),
            }] : []),
          ]}
          height={230}
          xFormat={(v) => `${fmt1(v)} req/s`}
          yFormat={(v) => `${fmtInt(v)} tok/s`}
          yMin={0}
        />
        <BarChart
          title={t('workload.res.perGpuCompare')}
          data={perGpuRows.map((row) => ({ label: row.label, values: { output: row.value } }))}
          series={[{ key: 'output', name: t('workload.res.outputPerGpu') }]}
          format={(v) => `${fmtInt(v)} tok/s/GPU`}
          labelWidth={190}
          rowHeight={36}
        />
      </div>
      <p className="caption" style={{ margin: '8px 0 0' }}>{t('workload.res.throughputBasis', { batch: fmtInt(Number(wa.details?.maxBatch ?? 0)) })}</p>
      <p className="caption" style={{ margin: '3px 0 0' }}>{t('workload.res.networkDemandBasis')}</p>
    </div>
  );
}

function InferenceXImport({ t }: { t: Translate }) {
  const enabled = useApp(s => s.serverOnline && s.benchmarkImportAvailable);
  const notify = useApp(s => s.notify);
  const [busy, setBusy] = useState(false);
  if (!enabled) return null;
  const run = async () => {
    setBusy(true);
    try {
      const result = await api.importInferenceXBaseline();
      await syncImportedBenchmarkBaseline();
      const missed = result.models.filter(model => model.error).map(model => model.model).join(', ');
      notify(missed ? t('workload.cal.importPartial', { n: result.imported, models: missed })
        : t('workload.cal.importDone', { n: result.imported }), missed ? 'info' : 'ok');
    } catch {
      notify(t('workload.cal.importFailed'), 'error');
    } finally {
      setBusy(false);
    }
  };
  return <div className="row wrap workload-baseline-import">
    <button type="button" className="btn sm" data-ro-allow data-inferencex-import disabled={busy} onClick={() => void run()}>
      <Icon name="download" />{t(busy ? 'workload.cal.importing' : 'workload.cal.import')}
    </button>
    <span className="hint">{t('workload.cal.importScope')}</span>
  </div>;
}

function InferenceWorkloadParetoCard({ report, t, onApply }: {
  report: InferenceWorkloadParetoReport;
  t: Translate;
  /** Adopt a swept point. The card stays presentational; the panel owns the store write. */
  onApply?: (point: InferenceWorkloadParetoPoint) => void;
}) {
  const frontier = report.series.flatMap((series) => series.frontier)
    .sort((a, b) => a.interactivityTokPerSecPerUser - b.interactivityTokPerSecPerUser);
  const current = report.series.flatMap(series => series.points).find(point => point.selectedTopology);
  const tableRows = current ? [current, ...frontier] : frontier;
  const targetCoverage = frontier.find((point) => point.regression)?.regression;
  const extrapolatedPoints = frontier.filter(point => point.regression?.quality === 'extrapolated').length;
  const stageTopology = (parallelism: InferenceParallelism, replicas: number) => `TP${parallelism.tp}/PP${parallelism.pp}/DP${replicas}/EP${parallelism.ep}/CP${parallelism.cp}`;
  const topology = (point: InferenceWorkloadParetoPoint) => point.servingMode === 'disaggregated'
    ? `P ${stageTopology(point.prefill, point.prefillReplicas)} · D ${stageTopology(point.decode, point.decodeReplicas)}`
    : stageTopology(point.decode, point.decodeReplicas);
  const statusKey = (point: InferenceWorkloadParetoPoint) => {
    if (point.networkReadiness) return 'workload.sim.unverified';
    if (point.regression?.quality === 'extrapolated') return 'workload.pareto.extrapolated';
    if (point.inferenceXEvidence) return `workload.sim.evidence.${point.inferenceXEvidence}`;
    if (point.networkLimited) return 'workload.pareto.networkLimited';
    if (point.calibrated) return 'workload.pareto.exactCalibration';
    if (point.inferenceXBasis) return 'workload.sim.inferenceXBaseline';
    if (point.regression) return `workload.pareto.${point.regression.quality}`;
    return point.meetsCurrentSlo ? 'workload.pareto.sloMet' : 'workload.pareto.outsideSlo';
  };
  const tooltip = (point: InferenceWorkloadParetoPoint) => ({
    title: t('workload.pareto.hover.title', {
      mode: t(`workload.pred.mode.${point.servingMode}`),
      interactivity: fmt1(point.interactivityTokPerSecPerUser),
    }),
    rows: [
      ...(point.servingMode === 'disaggregated'
        ? [
          { name: t('workload.pareto.hover.prefill'), value: stageTopology(point.prefill, point.prefillReplicas) },
          { name: t('workload.pareto.hover.decode'), value: stageTopology(point.decode, point.decodeReplicas) },
        ]
        : [{ name: t('workload.pareto.hover.parallelism'), value: stageTopology(point.decode, point.decodeReplicas) }]),
      { name: t('workload.pareto.hover.output'), value: `${fmtInt(point.outputCapacityTokensPerSec)} tok/s` },
      { name: t('workload.pareto.hover.range'), value: `${fmtInt(point.lowerOutputCapacityTokensPerSec)}–${fmtInt(point.upperOutputCapacityTokensPerSec)} tok/s` },
      ...(point.regression ? [{ name: t('workload.pareto.hover.perGpu'), value: `${fmtInt(point.regression.outputTokensPerSecPerGpu)} tok/s/GPU` }] : []),
      { name: t('workload.pareto.hover.analytical'), value: `${fmtInt(point.analyticalOutputCapacityTokensPerSec)} tok/s` },
      { name: 'TTFT / TPOT', value: `${fmtInt(point.ttftMs)} / ${fmt1(point.tpotMs)} ms` },
      { name: t('workload.pareto.hover.gpus'), value: `${point.usedGpus} / ${point.allocatedGpus} GPU` },
      { name: t('workload.pareto.hover.limit'), value: t(statusKey(point)) },
    ],
  });
  return (
    <div id="workload-pareto-result" className="card" style={{ background: 'var(--surface-2)', marginTop: 12, scrollMarginTop: 72 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <h4 style={{ margin: 0 }}>{t('workload.pareto.title')}</h4>
        <span className="badge src-estimate">{t('workload.pareto.analytical')}</span>
        <span className="badge">{report.accelerator} · {t('workload.pareto.gpus', { n: report.allocatedGpus })}</span>
      </div>
      <p className="hint">{t('workload.pareto.intro', { name: report.workloadName })}</p>
      <p className="caption">{t('workload.pareto.coverage', { evaluated: fmtInt(report.evaluated), feasible: fmtInt(report.feasible) })}</p>
      {report.regression ? (
        <p className="caption"><StatusIcon severity={Number(report.regression.modelHoldoutP90Error ?? 2) <= 1 ? 'good' : 'warning'} /> {t('workload.pareto.validation', {
          runs: fmtInt(report.regression.runs), conditions: fmtInt(report.regression.conditions), models: report.regression.models, hardware: report.regression.hardware,
          variants: fmtInt(report.regression.variantConditions), additional: fmtInt(report.regression.additionalVariants),
          implementationMedian: fmtPct(report.regression.implementationMedianError, 1), implementationP90: fmtPct(report.regression.implementationP90Error, 1),
          modelMedian: fmtPct(report.regression.modelHoldoutMedianError, 1), modelP90: fmtPct(report.regression.modelHoldoutP90Error, 1),
          hardwareMedian: fmtPct(report.regression.hardwareHoldoutMedianError, 1), hardwareP90: fmtPct(report.regression.hardwareHoldoutP90Error, 1),
        })}</p>
      ) : <><p className="caption"><StatusIcon severity="warning" /> {t('workload.pareto.noRegression')}</p><InferenceXImport t={t} /></>}
      {targetCoverage && (
        <p className="caption"><StatusIcon severity={targetCoverage.quality === 'cross-validated' ? 'good' : 'warning'} /> {t('workload.pareto.targetCoverage', {
          model: t(targetCoverage.modelInTrainingSet ? 'workload.pareto.inTraining' : 'workload.pareto.unseenModel'),
          hardware: t(targetCoverage.hardwareInTrainingSet ? 'workload.pareto.inTraining' : 'workload.pareto.unseenHardware'),
          band: fmtPct(targetCoverage.relativeErrorBand, 1),
        })}</p>
      )}
      {extrapolatedPoints > 0 && <p className="caption"><StatusIcon severity="warning" /> {t('workload.pareto.extrapolatedPoints', { n: fmtInt(extrapolatedPoints) })}</p>}
      <LineChart
        title={t('workload.pareto.chart')}
        series={report.series.map((series) => ({
          key: series.servingMode,
          name: t(`workload.pred.mode.${series.servingMode}`),
          color: series.servingMode === 'aggregated' ? 'var(--series-1)' : 'var(--series-3)',
          points: series.frontier.map((point) => ({ x: point.interactivityTokPerSecPerUser, y: point.outputCapacityTokensPerSec, tooltip: tooltip(point) })),
        })).filter((series) => series.points.length > 0)}
        height={300}
        xFormat={(value) => t('workload.curve.xValue', { n: fmt1(value) })}
        yFormat={(value) => `${fmtInt(value)} output tok/s`}
        yMin={0}
        xRefLines={[{ x: report.targetInteractivityTokPerSecPerUser, label: t('workload.curve.targetSlo') }]}
        showPoints
      />
      <p className="caption" style={{ margin: '8px 0 0' }}><StatusIcon severity="info" /> {t('workload.pareto.reading')}</p>
      {onApply && <p className="caption" style={{ margin: '3px 0 0' }}>{t('workload.pareto.applyBasis', { rps: fmtInt(frontier[0]?.poolFillRequestsPerSec ?? 0), configured: fmtInt(frontier[0]?.configuredRequestsPerSec ?? 0) })}</p>}
      <details style={{ marginTop: 10 }}>
        <summary className="secondary" style={{ cursor: 'pointer' }}>{t('workload.pareto.points', { n: tableRows.length })}</summary>
        <DataTable
          maxHeight={320}
          columns={[
            { key: 'm', header: t('workload.curve.col.mode'), render: (point: InferenceWorkloadParetoPoint) => <span>{t(`workload.pred.mode.${point.servingMode}`)}{point.selectedTopology ? ` · ${t('workload.pareto.selected')}` : ''}</span> },
            { key: 'i', header: t('workload.curve.col.interactivity'), num: true, render: (point) => `${fmt1(point.interactivityTokPerSecPerUser)} tok/s/user` },
            { key: 'o', header: t('workload.pareto.output'), num: true, render: (point) => point.inferenceXEvidence === 'latency-unverified' ? '—' : <span>{fmtInt(point.outputCapacityTokensPerSec)} tok/s<br /><span className="hint">{fmtInt(point.lowerOutputCapacityTokensPerSec)}–{fmtInt(point.upperOutputCapacityTokensPerSec)}</span></span> },
            { key: 'l', header: 'TTFT / TPOT', num: true, render: (point) => `${fmtInt(point.ttftMs)} / ${fmt1(point.tpotMs)} ms` },
            { key: 't', header: t('workload.curve.col.topology'), render: topology },
            { key: 'g', header: t('workload.pareto.placement'), render: (point) => `${point.usedGpus} / ${point.allocatedGpus} GPU` },
            { key: 's', header: t('workload.pareto.status'), render: (point) => {
              const status = statusKey(point);
              const shortStatus = status === 'workload.sim.evidence.scale-extrapolated' ? 'workload.pareto.extrapolated'
                : status === 'workload.sim.evidence.latency-estimated' ? 'workload.sim.latencyEstimate'
                  : status === 'workload.sim.evidence.latency-unverified' ? 'workload.sim.evidenceUnverified' : status;
              return <span title={t(status)} style={{ whiteSpace: 'normal' }} className={`badge ${point.meetsCurrentSlo && !point.networkLimited ? 'src-public-spec' : 'src-estimate'}`}>{t(shortStatus)}</span>;
            } },
            { key: 'preview', header: t('workload.pareto.appliedEstimate'), render: (point) => {
              if (!point.applied) return '—';
              const verdict = workloadTargetStatus({ requestsPerSec: point.configuredRequestsPerSec, ttftSloMs: report.targetTtftMs, tpotSloMs: report.targetTpotMs }, point.applied);
              return <span>{point.applied.servedRequestsPerSec != null ? `${fmt2(point.applied.servedRequestsPerSec)} req/s` : '—'}<br /><span className="hint">{t(`workload.sim.${verdict}`)}</span></span>;
            } },
            ...(onApply ? [{
              key: 'a',
              header: t('workload.pareto.adopt'),
              render: (point: InferenceWorkloadParetoPoint) => (point.selectedTopology
                ? <span className="hint">{t('workload.pareto.current')}</span>
                : <button className="btn sm" disabled={!!point.networkReadiness} title={t('workload.pareto.applyTitle')} onClick={() => onApply(point)}>{t('workload.pareto.apply')}</button>),
            }] : []),
          ]}
          rows={tableRows}
          rowKey={(point) => point.id}
        />
      </details>
      <p className="caption" style={{ marginBottom: 0 }}>{t('workload.pareto.caveat')}</p>
    </div>
  );
}

function memoryPatchLabel(p: NonNullable<TrainingTopologyCandidate['memoryPatch']>, t: Translate): string {
  return [p.zeroStage !== undefined ? `ZeRO-${p.zeroStage}` : '', p.activationRecompute ? t(`workload.memory.train.recompute.${p.activationRecomputeMode ?? 'full'}`) : '', p.microBatchSeqs !== undefined ? `${t('workload.f.microBatch')} ${p.microBatchSeqs}` : ''].filter(Boolean).join(' · ');
}

function TrainingMemoryCard({ m, infeasible, t, onPatch }: { m: TrainingMemoryEstimate; infeasible?: boolean; t: Translate; onPatch: (p: Partial<NonNullable<WorkloadBlueprint['training']>>) => void }) {
  const staticGB = m.weightsGBPerGpu + m.gradientsGBPerGpu + m.optimizerGBPerGpu;
  return (
    <div style={{ margin: '8px 0' }}>
      <div className="row wrap" style={{ gap: 6 }}>
        <StatusLabel severity={m.fits ? 'good' : infeasible ? 'error' : 'warning'}>{t(m.fits ? 'workload.memory.train.fits' : infeasible ? 'workload.memory.train.infeasible' : 'workload.memory.train.oom')}</StatusLabel>
        <span className="hint">{t('workload.memory.train.breakdown', {
          static: fmtMemoryGB(staticGB), act: fmtMemoryGB(m.activationsGBPerGpu + m.logitsGBPerGpu), transient: fmtMemoryGB(m.transientGBPerGpu), used: fmtMemoryGB(m.totalGBPerGpu),
          usable: fmtMemoryGB(m.usableHbmGB), physical: fmtMemoryGB(m.gpuMemoryGB), pct: fmtPct(m.hbmUtilization),
        })}</span>
      </div>
      <p className="caption" style={{ margin: '4px 0 0' }}>{t('workload.memory.train.basis', { dp: m.topology.dp, z: m.zeroStage, recompute: t(`workload.memory.train.recompute.${m.recompute}`), inflight: m.inflightMicroBatches.toFixed(1), floor: fmtMemoryGB(m.floorGBPerGpu), conf: t(`workload.memory.train.confidence.${m.confidence}`) })}</p>
      {!m.fits && m.proposals.length > 0 && (
        <div className="row wrap" style={{ gap: 6, marginTop: 5 }}>
          <span className="hint">{t('workload.memory.train.proposals')}</span>
          {m.proposals.map((p) => (
            <button key={p.change} className="btn sm" style={p.fits ? undefined : { opacity: 0.6 }} title={p.noteEn} onClick={() => onPatch(p.patch)}>
              {p.change === 'activationRecompute' ? t(`workload.memory.train.recompute.${p.patch.activationRecomputeMode ?? 'full'}`) : t(`workload.memory.train.p.${p.change}`, { v: String(Object.values(p.patch)[0]) })} → {fmtMemoryGB(p.totalGBPerGpu)}{p.fits ? ' ✓' : ''}{p.crossesScaleUp ? ' ⚠' : ''}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TrainingTopologyCard({ report, t, onApply }: { report: TrainingTopologyReport; t: Translate; onApply: (c: TrainingTopologyCandidate) => void }) {
  const top = report.ranked.slice(0, 12);
  const best = report.ranked[0];
  const topo = (c: TrainingTopologyCandidate) => `TP${c.tp}/CP${c.cp}/PP${c.pp}/EP${c.ep}/DP${c.dp}`;
  return (
    <div id="workload-train-topology" className="card" style={{ background: 'var(--surface-2)', marginTop: 12, scrollMarginTop: 72 }}>
      <div className="row wrap" style={{ gap: 8 }}>
        <h4 style={{ margin: 0 }}>{t('workload.trainSweep.title')}</h4>
        <span className="badge src-estimate">{t('workload.trainSweep.badge')}</span>
        <span className="badge">{report.accelerator} · {t('workload.pareto.gpus', { n: report.allocatedGpus })}</span>
      </div>
      <p className="caption">{t('workload.trainSweep.coverage', { enumerated: fmtInt(report.enumerated), ranked: fmtInt(report.ranked.length), rejected: fmtInt(report.rejected), spread: fmt2(report.spread) })}</p>
      {best && !best.selected && best.speedupVsSelected != null && (
        <p className="caption"><StatusIcon severity="info" /> {t('workload.trainSweep.best', { topo: topo(best), pct: fmtPct(best.speedupVsSelected - 1, 1) })}</p>
      )}
      <p className="caption"><StatusIcon severity="warning" /> {t('workload.trainSweep.noMemory')}</p>
      <DataTable
        maxHeight={320}
        columns={[
          { key: 't', header: t('workload.curve.col.topology'), render: (c: TrainingTopologyCandidate) => <span>{topo(c)}{c.selected ? ` · ${t('workload.pareto.selected')}` : ''}{c.extrapolated || c.crossesScaleUp ? ' · ⚠' : ''}{c.unevenStages ? ' · ≈' : ''}{c.memoryPatch ? <span className="hint" title={t('workload.trainSweep.memPatchTitle')}> · {t('workload.trainSweep.memPatch', { v: memoryPatchLabel(c.memoryPatch, t) })}</span> : null}</span> },
          { key: 'd', header: t('workload.res.ttt'), num: true, render: (c) => `${fmt1(c.timeToTrainDays!)} ${t('workload.u.days')}` },
          { key: 's', header: t('workload.res.step'), num: true, render: (c) => `${fmt2(c.stepTimeS!)} s` },
          { key: 'm', header: 'MFU', num: true, render: (c) => fmtPct(c.mfu, 1) },
          { key: 'b', header: t('workload.trainSweep.bubble'), num: true, render: (c) => fmtPct(c.pipelineBubble ?? 0, 1) },
          { key: 'g', header: t('workload.trainSweep.binding'), render: (c) => `${(c.bindingGroup ?? '–').toUpperCase()}${c.strandedGpus ? ` · ${t('workload.trainSweep.stranded', { n: c.strandedGpus })}` : ''}` },
          { key: 'a', header: t('workload.pareto.adopt'), render: (c) => (c.selected ? <span className="hint">{t('workload.pareto.current')}</span> : <button className="btn sm" onClick={() => onApply(c)}>{t('workload.pareto.apply')}</button>) },
        ]}
        rows={top}
        rowKey={(c) => c.id}
      />
      {report.ranked.length > top.length && <p className="caption">{t('workload.trainSweep.more', { n: report.ranked.length - top.length })}</p>}
      <p className="caption" style={{ marginBottom: 0 }}>{t('workload.trainSweep.caveat')}</p>
    </div>
  );
}

export function WorkloadPanel({mode='configuration'}:{mode?:'configuration'|'simulation'|'planning'}={}) {
  const project = useApp((s) => s.project);
  const analysis = useApp((s) => s.analysis);
  const analysisPending = useApp((s) => s.analysisPending);
  const benchmarkBaseline = useApp(s => s.benchmarkBaseline);
  const analysisError = useApp((s) => s.analysisError);
  const update = useApp((s) => s.update);
  const notify = useApp((s) => s.notify);
  const sizingSuggestion = useApp((s) => s.sizingSuggestion);
  const setSizingSuggestion = useApp((s) => s.setSizingSuggestion);
  const setPage = useApp((s) => s.setPage);
  const { t, locale } = useI18n();
  const readOnly = useReadOnly();
  const request = useWorkloadNav(s => s.projectId === project.id ? s.requestedSection : null);
  const requestedSection = (mode === 'configuration' && request === 'parameters') || (mode === 'simulation' && request === 'results') ? request : null;
  const [section, setSection] = useState(requestedSection ?? (mode === 'configuration' ? 'jobs' : mode === 'planning' ? 'sizing' : 'results'));
  useEffect(() => {
    if (requestedSection) {
      setSection(requestedSection);
      useWorkloadNav.getState().clearRequest();
    }
  }, [requestedSection]);
  const selId=useWorkloadNav(s=>s.projectId===project.id?s.selectedId:project.workloads[0]?.id??'');
  const setSelId=(id:string)=>useWorkloadNav.getState().choose(project.id,id);
  const [picker, setPicker] = useState<{ projectId: string; workloadId?: string }>();
  const importBlueprint = useRef<HTMLInputElement>(null);
  const pickerTrigger = useRef<HTMLButtonElement>(null);
  const cancelPicker = () => { setPicker(undefined); pickerTrigger.current?.focus(); };
  const [advOpen, setAdvOpen] = useState(false);
  const [shareWant, setShareWant] = useState(0.5);
  const [paretoReport, setParetoReport] = useState<InferenceWorkloadParetoReport>();
  const [paretoLoading, setParetoLoading] = useState(false);
  const [trainReport, setTrainReport] = useState<TrainingTopologyReport>();
  const [trainLoading, setTrainLoading] = useState(false);
  const [paretoError, setParetoError] = useState('');
  const comparisonRequest = useRef(0);
  const paretoWorker = useRef<Worker | null>(null);
  const comparisonCatalog = useApp(state => state.libraryVersion);
  const wl = project.workloads.find((w) => w.id === selId) ?? project.workloads[0];
  const activePicker = picker?.projectId === project.id && (!picker.workloadId || project.workloads.some(job => job.id === picker.workloadId)) ? picker : undefined;
  const chooseWorkload = (template: WorkloadTemplate) => {
    if (readOnly || !activePicker) return;
    const existing = project.workloads.find(job => job.id === activePicker.workloadId);
    const next = template.make();
    if (existing) {
      const {id, gpuShare, clusterId, computePoolId, targetHallChoices} = existing;
      Object.assign(next, {id, gpuShare, clusterId, computePoolId, targetHallChoices});
    } else {
      const peers = peerJobs(next);
      next.gpuShare = peers.length ? Math.min(.1, next.gpuShare, shareState(peers).idle) : 1;
    }
    if (!update(draft => {
      const index = draft.workloads.findIndex(job => job.id === existing?.id);
      if (existing && index >= 0) draft.workloads[index] = next;
      else if (!existing) draft.workloads.push(next);
    })) return;
    setPicker(undefined);
    setSelId(next.id);
    setSection('parameters');
  };
  const removeWorkload = (job: WorkloadBlueprint) => {
    if (readOnly) return;
    if (!update(draft => { draft.workloads = draft.workloads.filter(item => item.id !== job.id); })) return;
    if (wl?.id === job.id) setSelId(project.workloads.find(item => item.id !== job.id)?.id ?? '');
  };
  const wa = analysisPending ? undefined : analysis?.workloads.find(w => w.workloadId === wl?.id);
  const commEfficiency = wa?.details?.commEfficiencyEffective;
  const network = analysis?.network;
  const peerJobs = (job: WorkloadBlueprint) => network ? workloadClusterPeers(project.workloads, network, job) : project.workloads;
  const shares = shareState(wl ? peerJobs(wl) : []);
  const clusterOptions = network?.clusters?.filter(cluster => cluster.gpus > 0) ?? [];
  const clusterId = network && wl ? workloadClusterId(network, wl) : wl?.clusterId;
  const cluster = clusterOptions.find(item => item.id === clusterId);
  const pool = network && wl ? workloadPool(network, wl) : undefined;
  const pools = network?.workloadPools?.filter(item => item.clusterId === clusterId) ?? [];
  const clusterGpus = wa?.clusterGpus ?? pool?.gpus ?? 0;
  const targetNeedsSelection = !!(wl?.targetHallChoices?.length || wl?.computePoolId || wl?.clusterId);
  const noHardware = wl?.targetHallChoices?.length ? 'workload.cluster.chooseAfterSplit'
    : wl?.computePoolId ? 'workload.cluster.poolUnavailable' : wl?.clusterId ? 'workload.cluster.unavailable' : 'workload.hardware.missingBody';

  const poolLabel = (item: NonNullable<typeof pool>) => [
    item.fabricName ?? item.hallIds.map(id => project.halls.find(hall => hall.id === id)?.name ?? id).join(' + '),
    findCatalogItem(item.rackCatalogId)?.name ?? item.rackCatalogId,
    `${fmtInt(item.gpus)} GPU`,
  ].join(' · ');
  const mergeShares = (jobs: WorkloadBlueprint[], changed: WorkloadBlueprint[]) => {
    const byId = new Map(changed.map(job => [job.id, job]));
    return jobs.map(job => byId.get(job.id) ?? job);
  };
  const positive = (value: number) => Number.isFinite(value) && value > 0;
  const positiveInteger = (value: number) => Number.isSafeInteger(value) && value > 0;

  const setW = (fn: (w: WorkloadBlueprint) => void) => !!wl && update((d) => { const w = d.workloads.find((x) => x.id === wl.id); if (w) fn(w); });
  const openConditions = () => {
    if (wl) useWorkloadNav.getState().openEditor(project.id, wl.id);
    setPage('workload');
  };
  const showSimulationSection = (view: 'results' | 'calibration') => {
    setSection(view);
    requestAnimationFrame(()=>document.querySelector<HTMLButtonElement>('.workload-simulation-nav [role=tab][aria-selected=true]')?.focus({preventScroll:true}));
  };
  const days = (v: number | undefined) => (v == null || !Number.isFinite(v) ? '–' : `${fmt1(v)} ${t('workload.u.days')}`);
  const notesOf = (a: WorkloadAnalysis) => (locale === 'ko' ? a.notes : a.notesEn?.length ? a.notesEn : a.notes);

  const configuredRackId = wa?.computeRackCatalogId ?? pool?.rackCatalogId;
  const placedGpuRack = configuredRackId ? findCatalogItem(configuredRackId) : undefined;
  const studyRack = placedGpuRack;
  const gpuRackId = placedGpuRack?.id ?? REF_POD_TEMPLATE.gpuRackCatalogId;
  const gpuRack = findCatalogItem(gpuRackId);
  const planningTemplate=useMemo(()=>{const hall=project.halls.find(h=>project.equipment.some(e=>e.hallId===h.id&&e.catalogId===gpuRackId))??project.halls[0];return {...layoutOptionsFromProject(project,hall).template,gpuRackCatalogId:gpuRackId};},[project,gpuRackId]);
  const racksPerGroup=planningTemplate.racksPerRow*(planningTemplate.rowsPerPod??2);
  const [targetKind, setTargetKind] = useState<TargetKind>('train-days');
  const [targetDays, setTargetDays] = useState(90);
  const [targetTps, setTargetTps] = useState(1_000_000);
  const [mfuOverride, setMfuOverride] = useState(0);
  const precision = wl?.training?.precision ?? 'bf16';
  const mfuDef = MFU_DEFAULT[precision] ?? MFU_DEFAULT.bf16;
  const mfu = mfuOverride > 0 ? mfuOverride : wl?.training?.mfuAssumed && wl.training.mfuAssumed > 0 ? wl.training.mfuAssumed : mfuDef.value;
  const sizing = useMemo(() => {
    const c = gpuRack?.compute;
    if (!wl || !gpuRack || !c || c.gpus <= 0) return null;
    const m = wl.model;
    const n = m.activeParamsB * 1e9;
    const flopsPerToken = (6 * n + 12 * m.layers * m.hiddenSize * m.seqLen) * trainingRecomputeFlopFactor(wl.training);
    const peak = peakFlopsFor(c, precision);
    let gpus: number;
    let note: string;
    if (wl.kind === 'llm-inference') {
      const req = wa?.gpusRequired;
      if (!req || !wl.inference) return null;
      const scale = targetKind === 'tokens-per-s' ? targetTps / (wl.inference.requestsPerSec * (wl.inference.inputTokens + wl.inference.outputTokens)) : 1;
      gpus = Math.ceil(req * scale);
      note = targetKind === 'tokens-per-s' ? t('workload.size.noteInfScaled', { req: fmtInt(req), tps: fmtInt(targetTps) }) : t('workload.size.noteInf', { req: fmtInt(req), rps: wl.inference.requestsPerSec });
    } else if (wl.training) {
      const tpp = Math.max(1, wl.training.tp * (wl.training.cp ?? 1) * wl.training.pp);
      const goodput = wa?.goodput ?? 0.9;
      const raw = targetKind === 'train-days' ? (wl.training.tokensB * 1e9 * flopsPerToken) / (targetDays * 86400 * peak * mfu * goodput) : (targetTps * flopsPerToken) / (peak * mfu);
      gpus = Math.ceil(raw / tpp) * tpp;
      note = targetKind === 'train-days'
        ? t('workload.size.noteTrainDays', { tokens: fmt1(wl.training.tokensB / 1000), days: targetDays, mfu: fmtPct(mfu), goodput: fmtPct(goodput), tpp })
        : t('workload.size.noteTps', { tps: fmtInt(targetTps), mfu: fmtPct(mfu), tpp });
    } else return null;
    const racks = Math.ceil(gpus / c.gpus);
    const pods = Math.ceil(racks / racksPerGroup);
    const itMW = (racks * (gpuRack.power?.nameplateKW ?? 0) * (1 + NETWORK_SHARE)) / 1000;
    let areaM2 = 0;
    try {
      const s = podSizing(planningTemplate);
      const width = s.rowLength + 2 * CRAH_ZONE_M + 2 * MARGIN_M;
      areaM2 = width * (pods * (s.podDepth + planningTemplate.outerAisleM) + SERVICES_ROW_M + 2 * MARGIN_M);
    } catch {
      areaM2 = pods * racksPerGroup * 0.72 * 5;
    }
    return { gpus, racks, pods, itMW, areaM2, note, peak };
  }, [wl, wa, gpuRack, precision, mfu, targetKind, targetDays, targetTps, planningTemplate,racksPerGroup,t]);

  const storeSuggestion = () => {
    if (!wl || !sizing || !gpuRack) return;
    const s: SizingSuggestion = {
      workloadId: wl.id,
      workloadName: wl.name,
      gpuRackCatalogId: gpuRack.id,
      gpus: sizing.gpus,
      racks: sizing.racks,
      pods: sizing.pods,
      racksPerPod: racksPerGroup,
      itMW: sizing.itMW,
      areaM2: sizing.areaM2,
      target: targetKind === 'train-days' ? { kind: 'train-days', days: targetDays } : { kind: 'tokens-per-s', tokensPerS: targetTps },
      mfu,
      source: 'estimate',
      createdAt: new Date().toISOString(),
    };
    setSizingSuggestion(s);
    notify(t('workload.size.toast', { gpus: fmtInt(s.gpus), pods: s.pods, mw: fmt1(s.itMW) }), 'ok');
    setPage('architecture');
  };

  // ── GPU shares ──
  const normalize = () => {
    if (!update((d) => { d.workloads = mergeShares(d.workloads, normalizeShares(peerJobs(wl))); })) return;
    notify(t('workload.share.normalized', { total: fmtPct(shares.total) }), 'ok');
  };
  const fitRest = () => update((d) => { d.workloads = mergeShares(d.workloads, fillRemainder(peerJobs(wl), wl.id, { clusterGpus })); });
  const take = () => {
    const r = takeShareDetailed(peerJobs(wl), wl.id, shareWant, { clusterGpus });
    if (!update((d) => { d.workloads = mergeShares(d.workloads, r.workloads); })) return;
    const others = Object.values(r.taken).reduce((s, v) => s + v, 0);
    notify(r.capped ? t('workload.share.takeCapped', { share: fmtPct(r.granted, 1), want: fmtPct(shareWant, 1) }) : t('workload.share.takeOk', { name: wl.name, share: fmtPct(r.granted, 1), others: fmtPct(others, 1) }), r.capped ? 'info' : 'ok');
  };

  // ── presets ──
  const applyPreset = (id: string) => setW((w) => {
    const p = id ? findModelPreset(id) : undefined;
    if (!p) { delete w.presetId; setAdvOpen(true); return; }
    const changedPreset = w.presetId !== p.id;
    w.model = applyModelPreset(w.model, p);
    w.presetId = p.id;
    if (changedPreset) {
      delete w.calibration;
      if (w.inference) {
        delete w.inference.prefixCacheTrace;
        const base: InferenceParallelism = { tp: 1, pp: 1, ep: 1, cp: 1 };
        const hbm = placedGpuRack?.compute?.gpuMemoryGB;
        const domain = placedGpuRack?.compute?.scaleUp.domainSize;
        const minimumTp = hbm ? inferenceMemoryEstimate(w, 'aggregated', base, hbm, domain ?? 1)?.minimumTp ?? 1 : 1;
        const reset = { ...base, tp: minimumTp };
        w.inference.parallelism = { ...reset };
        w.inference.prefillParallelism = { ...reset };
        w.inference.decodeParallelism = { ...reset };
      }
    }
    if (!p.moe && w.training) w.training.ep = 1;
    if (w.inference) {
      const keys = ['parallelism', 'prefillParallelism', 'decodeParallelism'] as const;
      for (const key of keys) {
        const topology = w.inference[key];
        if (!topology) continue;
        topology.ep = p.moe ? Math.max(2, topology.ep) : 1;
      }
    }
    // fix v2 2차 (QA): an MoE preset on a dense training blueprint kept EP = 1 → 0 all-to-all bytes, optimistic step time
    if (p.moe && w.training && (w.training.ep ?? 1) <= 1) {
      const tplEp = WORKLOAD_TEMPLATES.find((x) => x.presetId === p.id)?.make().training?.ep;
      const experts = p.moe.experts ?? 1;
      const ep = tplEp && tplEp > 1 ? tplEp : Math.max(2, 2 ** Math.floor(Math.log2(Math.min(64, experts))));
      w.training.ep = ep;
      setTimeout(() => notify(t('workload.preset.epSet', { ep, name: p.name }), 'info'), 0);
    }
  });
  const preset = wl?.presetId ? findModelPreset(wl.presetId) : undefined;
  const modified = wl ? presetModifiedFields(wl) : [];
  const modifiedLabels: Record<string, string> = {
    paramsB: 'paramsB', activeParamsB: 'activeParamsB', layers: 'layers', hiddenSize: 'hidden',
    numHeads: 'numHeads', kvHeads: 'kvHeads', vocab: 'vocab', headDim: 'headDim', seqLen: 'seqLen',
    attentionWindow: 'attentionWindow', globalLayerInterval: 'globalLayerInterval',
    'moe.experts': 'experts', 'moe.topK': 'topK', 'moe.shared': 'shared', 'moe.denseLayers': 'denseLayers',
    'moe.moeLayerInterval': 'moeLayerInterval', mla: 'mlaLatent',
  };
  const editStructure = () => {
    if(mode!=='configuration'){useApp.getState().setPage('workload');return;}
    setSection('parameters');setAdvOpen(true);
    requestAnimationFrame(() => document.getElementById('workload-model-structure')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const setInferenceServingMode = (mode: 'aggregated' | 'disaggregated') => setW((w) => {
    const cur = w.inference;
    if (!cur || cur.disaggregated === (mode === 'disaggregated')) return;
    if (mode === 'disaggregated') {
      const common = inferenceParallelismFor(cur, 'aggregated');
      cur.prefillParallelism ??= { ...common };
      cur.decodeParallelism ??= { ...common };
      cur.disaggregated = true;
    } else {
      const decode = inferenceParallelismFor(cur, 'decode');
      cur.parallelism ??= { ...decode };
      cur.disaggregated = false;
    }
  });

  const tr = wl?.training;
  const inf = wl?.kind === 'llm-inference' ? wl.inference : undefined;
  const prompt = inf ? inferencePromptTokens(inf) : undefined;
  const inferenceMemory = (() => {
    const c = placedGpuRack?.compute;
    if (!wl || !inf || !c?.gpuMemoryGB) return undefined;
    const estimate = (stage: 'aggregated' | 'prefill' | 'decode') => inferenceMemoryEstimate(wl, stage, inferenceParallelismFor(inf, stage), c.gpuMemoryGB, c.scaleUp.domainSize);
    return inf.disaggregated
      ? { prefill: estimate('prefill'), decode: estimate('decode') }
      : { aggregated: estimate('aggregated') };
  })();
  const kindOptions: { value: WorkloadKind; label: string }[] = (['llm-pretrain', 'llm-finetune', 'llm-inference', 'hpc-simulation'] as WorkloadKind[]).map((k) => ({ value: k, label: t(`workload.kind.${k}`) }));

  useEffect(() => {
    comparisonRequest.current++;
    setParetoReport(undefined);
    setTrainReport(undefined);
    setParetoLoading(false);
    setTrainLoading(false);
    setParetoError('');
    return () => {
      comparisonRequest.current++;
      paretoWorker.current?.terminate();
      paretoWorker.current = null;
    };
  }, [project, wl?.id, benchmarkBaseline, comparisonCatalog]);

  const runPareto = () => {
    if (!wl?.inference || paretoLoading) return;
    const request = ++comparisonRequest.current;
    setParetoLoading(true);
    setParetoError('');
    try {
      const task = new Worker(new URL('../workers/workloadStudy.worker.ts', import.meta.url), { type: 'module' });
      paretoWorker.current = task;
      const finish = ({ report, error }: ParetoStudyResult) => {
        task.terminate();
        if (paretoWorker.current !== task) return;
        paretoWorker.current = null;
        const state = useApp.getState();
        if (request !== comparisonRequest.current || state.project !== project || state.benchmarkBaseline !== benchmarkBaseline || state.libraryVersion !== comparisonCatalog) return;
        setParetoLoading(false);
        setParetoReport(report);
        if (!report) setParetoError(error || t('workload.pareto.unavailable'));
        else requestAnimationFrame(() => document.getElementById('workload-pareto-result')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      };
      task.onmessage = ({ data }: MessageEvent<ParetoStudyResult>) => finish(data);
      task.onerror = event => finish({ error: event.message || 'Pareto worker failed' });
      task.onmessageerror = () => finish({ error: 'Pareto worker message decode failed' });
      task.postMessage({ kind: 'pareto', project, workload: wl, library: libraryCache, benchmarkBaseline } satisfies WorkloadStudyRequest);
    } catch (error) {
      paretoWorker.current?.terminate();
      paretoWorker.current = null;
      setParetoLoading(false);
      setParetoError(error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="workload-workspace" data-workload-view={section}>
      {mode==='simulation'&&wl&&<div className="row wrap workload-run-context" data-workload-selector data-ro-allow>
        <label title={wl.name}>
          <span>{t('workflow.workload.selected')}</span>
          <span data-ro-allow><Select value={wl.id} options={project.workloads.map(w=>({value:w.id,label:w.name}))} onChange={setSelId}/></span>
        </label>
        <button className="btn sm" data-ro-allow onClick={openConditions}>{t('workload.flow.parameters')}</button>
      </div>}
      <PanelTabs headerClassName={mode==='simulation'?'workload-simulation-nav':'workspace-sticky-header'} label={t('workload.flow.aria')} value={section} options={(mode==='configuration'?['jobs','parameters']:mode==='planning'?['sizing']:['results','rehearsal','calibration']).map(value=>({value,label:value==='sizing'?t('workload.size.title'):t(`workload.flow.${value}`)}))} onChange={setSection}>
      {mode==='planning'&&wl&&<span data-ro-allow><SelectField label={t('workflow.workload.selected')} value={wl.id} options={project.workloads.map(w=>({value:w.id,label:w.name}))} onChange={setSelId}/></span>}
      {mode==='planning'&&<div className="workload-action-row" data-ro-allow>
        <button className="btn sm" data-ro-allow disabled={!wl} onClick={openConditions}>{t('workload.flow.parameters')}</button>
      </div>}
      <div className="grid-auto">
      {/* ── C. blueprint list + share meter ── */}
      <div id="workload-jobs" className="card" style={{ gridColumn: '1 / -1' }}>
        <h3>{t('workload.list.title')}</h3>
        <p className="hint">{t('workload.list.help')}</p>
        <DataTable
          columns={[
            { key: 'remove', header: '', width: '1%', render: (w: WorkloadBlueprint) =>
              <button type="button" className="btn ghost sm workload-remove" disabled={readOnly}
                aria-label={t('workload.list.remove', { name: w.name })} title={t('workload.list.remove', { name: w.name })}
                onClick={event => { event.stopPropagation(); removeWorkload(w); }}>−</button> },
            { key: 'n', header: t('workload.col.name'), render: (w) =>
              <button type="button" className="btn ghost sm workload-job-title" disabled={readOnly} data-workload-change={w.id}
                aria-expanded={activePicker?.workloadId === w.id} aria-controls={activePicker?.workloadId === w.id ? 'workload-chooser' : undefined}
                aria-label={t('workload.list.change', { name: w.name })}
                onClick={event => {
                  event.stopPropagation();
                  pickerTrigger.current = event.currentTarget;
                  setPicker({projectId: project.id, workloadId: w.id});
                }}><span>{w.name}</span><Icon name="chevron" size={11} /></button> },
            { key: 'k', header: t('workload.col.kind'), render: (w) => t(`workload.kind.${w.kind}`) },
            { key: 'g', header: t('workload.col.share'), num: true, render: (w) => shareState(peerJobs(w)).state === 'over' ? <span title={t('workload.share.scaledTitle')}>{fmtPct(w.gpuShare)} → {fmtPct(effectiveShare(peerJobs(w), w), 1)}</span> : fmtPct(w.gpuShare) },
            { key: 'r', header: t('workload.col.result'), num: true, render: (w) => { const a = analysisPending ? undefined : analysis?.workloads.find((x) => x.workloadId === w.id); return a?.timeToTrainDays != null ? days(a.timeToTrainDays) : a?.gpusRequired != null ? `${fmtInt(a.gpusRequired)} GPU` : '–'; } },
            { key: 's', header: t('workload.col.status'), render: (w) => {
              const a = analysisPending ? undefined : analysis?.workloads.find((x) => x.workloadId === w.id);
              const stale = !!w.calibration && !!a && (w.kind === 'llm-inference' || isTrainingKind(w.kind)) && Number(a.details?.calibrationApplied ?? 0) === 0;
              return (
                <span className="row" style={{ gap: 4 }}>
                  {w.presetId && <span className="badge" title={findModelPreset(w.presetId)?.sourceUrl}>{t('workload.badge.preset')}{presetModifiedFields(w).length ? '*' : ''}</span>}
                  {w.calibration ? <span className={`badge ${stale ? 'src-estimate' : 'src-public-spec'}`} title={stale ? t('workload.res.staleCalibration') : w.calibration.source}>{t(stale ? 'workload.badge.staleCalibration' : 'workload.badge.calibrated')}</span> : isTrainingKind(w.kind) || w.kind === 'llm-inference' ? <span className="badge src-estimate" title={t('workload.badge.uncalibratedTitle')}>{t('workload.badge.uncalibrated')}</span> : null}
                </span>
              );
            } },
            { key: 'edit', header: '', width: '1%', render: (w) =>
              <button type="button" className="btn ghost sm" data-ro-allow data-workload-edit={w.id}
                onClick={event => {event.stopPropagation();setSelId(w.id);setPicker(undefined);setSection('parameters');}}>
                {t('workload.list.edit')}
              </button> },
          ]}
          rows={project.workloads}
          rowKey={(w) => w.id}
          selectedKeys={wl ? [wl.id] : []}
          footer={<tr><td colSpan={7} className="workload-add-cell">
            <button type="button" className="btn ghost sm workload-add" data-workload-add disabled={readOnly}
              onClick={event => { pickerTrigger.current = event.currentTarget; setPicker({projectId: project.id}); }}>
              <Icon name="plus" size={14} />{t('workload.list.add')}
            </button>
          </td></tr>}
        />
        {!project.workloads.length && !activePicker && <p className="hint">{t('workload.list.empty')}</p>}
        {activePicker && !readOnly && <WorkloadChooser key={activePicker.workloadId ?? 'new'}
          replacing={!!activePicker.workloadId} onChoose={chooseWorkload} onCancel={cancelPicker} />}
        {wl && <div className="workload-allocation">
          <div className="row" style={{ justifyContent: 'space-between' }}>
            <span className="hint">{t('workload.share.title')}</span>
            <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{fmtPct(shares.total, 1)}</strong>
          </div>
          {/* share meter: 100 % is the healthy state, so only over-allocation is coloured (Meter's 85 % warning band does not apply) */}
          <div title={t('workload.share.title')} className={`meter ${shares.state === 'over' ? 'bad' : ''}`}>
            <div style={{ width: `${Math.min(100, Math.max(0, shares.total * 100))}%`, background: shares.state === 'over' ? undefined : shares.state === 'ok' ? 'var(--good)' : 'var(--accent)' }} />
          </div>
          <div className="row wrap" style={{ marginTop: 6, gap: 6 }}>
            {shares.state === 'ok' && <span className="pill good"><span className="dot" />{t('workload.share.ok')}</span>}
            {shares.state === 'unallocated' && <span className="pill warn"><span className="dot" />{t('workload.share.unallocated', { idle: fmtPct(shares.idle, 1), gpus: fmtInt(Math.floor(shares.idle * clusterGpus)) })}</span>}
            {shares.state === 'over' && <span className="pill bad"><span className="dot" />{t('workload.share.over', { total: fmtPct(shares.total, 1) })}</span>}
            <span className="grow" />
            <button className="btn sm" disabled={shares.state !== 'over'} onClick={normalize} title={t('workload.share.normalizeTitle')}>{t('workload.share.normalize')}</button>
            {wl && <button className="btn sm" onClick={fitRest} title={t('workload.share.fillTitle')}>{t('workload.share.fill')}</button>}
          </div>
        </div>}
        <div className="workload-action-row">
          {wl && <button className="btn sm" data-ro-allow onClick={() => downloadText(JSON.stringify(wl, null, 2), `${wl.id}.blueprint.json`, 'application/json')}><Icon name="download" size={13} />{t('workload.list.exportJson')}</button>}
          <button className="btn sm" disabled={readOnly} onClick={() => importBlueprint.current?.click()}><Icon name="upload" size={13} />{t('workload.list.import')}</button>
          <input ref={importBlueprint} type="file" accept="application/json" hidden onChange={async (event) => {
            const file = event.currentTarget.files?.[0];
            event.currentTarget.value = '';
            if (!file) return;
            try {
              if (file.size > 2 * 1024 * 1024) throw new Error(t('workload.list.importError'));
              const raw = JSON.parse(await file.text()) as unknown;
              const job = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as WorkloadBlueprint : null;
              const validKind = job && ['llm-pretrain', 'llm-finetune', 'llm-inference', 'hpc-simulation'].includes(job.kind);
              const model = job?.model && typeof job.model === 'object' && !Array.isArray(job.model) ? job.model : null;
              const validModel = model && typeof model.name === 'string' && Number.isFinite(model.paramsB) && model.paramsB > 0 && Number.isFinite(model.seqLen) && model.seqLen > 0 && Number.isFinite(model.layers) && model.layers > 0 && Number.isFinite(model.hiddenSize) && model.hiddenSize > 0;
              if (!job || !validKind || !validModel || typeof job.name !== 'string' || !Number.isFinite(job.gpuShare) || !Number.isFinite(job.durationDays)) throw new Error(t('workload.list.importError'));
              if (useApp.getState().project.id !== project.id) return;
              job.id = `wl-${Math.random().toString(36).slice(2, 8)}`;
              if (!update(draft => { draft.workloads.push(job); })) return;
              setPicker(undefined);
              setSelId(job.id);
              setSection('parameters');
            } catch (error) { notify((error as Error).message, 'error'); }
          }} />
        </div>
      </div>

      {mode==='configuration' && section==='parameters' && wl && <section className="workspace-summary workload-summary" data-workload-summary>
        <div className="row wrap workspace-summary-heading">
          <h3>{wl.name}</h3>
          <button className="btn workflow-primary sm" data-ro-allow onClick={() => openSimulation('workload')}>{t('workflow.overview.simulate')}</button>
        </div>
        <div className="grid-3">
          <Stat label={t('workload.hardware.cluster')} value={clusterGpus ? t('workload.hardware.gpus', { n: fmtInt(clusterGpus) }) : '—'} />
          <Stat label={t('workload.f.share')} value={fmtPct(wl.gpuShare, 1)}
            delta={shares.state === 'over' ? t('workload.summary.effectiveShare', { share: fmtPct(effectiveShare(peerJobs(wl), wl), 1) }) : undefined} />
          {isTrainingKind(wl.kind) || wa?.timeToTrainDays != null
            ? <Stat label={t('workload.res.ttt')} value={wa?.timeToTrainDays != null ? days(wa.timeToTrainDays) : '—'} />
            : <Stat label={t('workload.res.tput')} value={wa?.tokensPerSec != null ? `${fmtInt(wa.tokensPerSec)} tok/s` : '—'} />}
        </div>
      </section>}

      {/* ── B. placed-cluster simulation basis ── */}
      {mode==='configuration'&&<details className="card workload-hardware workspace-details" style={{ gridColumn: '1 / -1' }}>
        <summary>{t('workload.hardware.title')}</summary>
        <div className="row wrap" data-ro-allow style={{ gap: 6 }}>
            <button className="btn ghost sm" onClick={() => setPage('architecture')}><Icon name="architecture" size={13} />{t('workload.hardware.changePlatform')}</button>
            <button className="btn ghost sm" onClick={() => setPage('layout')}><Icon name="layout" size={13} />{t('workload.hardware.openLayout')}</button>
        </div>
        {placedGpuRack?.compute ? (
          <>
            <div className="workload-cluster-grid" style={{ marginTop: 10 }}>
              <Stat label={t('workload.hardware.platform')} value={placedGpuRack.name} delta={<span>{placedGpuRack.vendor} · <SourceBadge source={placedGpuRack.source} /></span>} />
              <Stat label={t('workload.hardware.cluster')} value={t('workload.hardware.gpus', { n: fmtInt(clusterGpus) })} delta={pool?.fabricName ?? cluster?.name} />
              <Stat label={t('workload.hardware.hbm')} value={`${fmt1(placedGpuRack.compute.gpuMemoryGB)} GB/GPU`} delta={t('workload.hardware.usable', { n: fmt1(placedGpuRack.compute.gpuMemoryGB * INFERENCE_HBM_UTILIZATION), pct: fmtPct(INFERENCE_HBM_UTILIZATION) })} />
              <Stat
                label={t('workload.hardware.scaleUp')}
                value={placedGpuRack.compute.scaleUp.family ?? ({ nvlink: 'NVLink', ualink: 'UALink', 'esun-ethernet': 'ESUN Ethernet', pcie: 'PCIe', 'vendor-proprietary': t('workload.hardware.proprietary'), none: t('workload.hardware.none') }[placedGpuRack.compute.scaleUp.kind])}
                delta={t('workload.hardware.domain', { n: placedGpuRack.compute.scaleUp.domainSize })}
              />
            </div>
            <p className="hint" style={{ margin: '8px 0 0' }}>{t('workload.hardware.actual')}</p>
            {(placedGpuRack.vendor === 'Generic' || placedGpuRack.source === 'estimate') && <p className="hint warn-text" style={{ margin: '5px 0 0' }}>{t('workload.hardware.estimateWarning')}</p>}
          </>
        ) : analysisPending ? (
          <p role="status" className="hint">{t('workload.sim.recalculating')}</p>
        ) : (
          <p className="hint warn-text" style={{ margin: '6px 0 0' }}>{t(noHardware)}</p>
        )}
      </details>}

      {/* ── C. grouped parameters ── */}
      {wl ? (
        <div id="workload-parameters" className="card wl-form workload-parameters" style={{ gridColumn: '1 / -1' }}>
          <h3 className="row" style={{ gap: 8 }}>
            {t('workload.params.title')}
            {wl.calibration && <span className={`badge ${wa && Number(wa.details?.calibrationApplied ?? 0) === 0 ? 'src-estimate' : 'src-public-spec'}`} title={wa && Number(wa.details?.calibrationApplied ?? 0) === 0 ? t('workload.res.staleCalibration') : wl.calibration.source}>{t(wa && Number(wa.details?.calibrationApplied ?? 0) === 0 ? 'workload.badge.staleCalibration' : 'workload.badge.calibrated')} · {wl.calibration.benchmarkId ?? t('workload.cal.userShort')}</span>}
          </h3>

          <Section title={t('workload.group.basic')}>
            {wl.gpuShare === 0 && <p className="hint warn-text" role="status">{t('workload.share.noAllocation')}</p>}
            <div className="fields-2">
              <TextField label={t('workload.f.name')} value={wl.name} onChange={(v) => setW((w) => { w.name = v; })} hint={<Affects tags={[]} text={t('workload.h.name')} t={t} />} />
              <SelectField label={t('workload.f.kind')} value={wl.kind} options={kindOptions} hint={<Affects tags={['compute', 'memory', 'bytes']} text={t('workload.h.kind')} t={t} />} onChange={(v) => setW((w) => {
                w.kind = v;
                if (v === 'llm-inference' && !w.inference) w.inference = {
                  requestsPerSec: 200, inputTokens: 2000, outputTokens: 500, ttftSloMs: 1000, tpotSloMs: 50, disaggregated: true, weightPrecision: 'fp8', kvPrecision: 'fp8',
                  parallelism: { tp: 2, pp: 1, ep: w.model.moe ? 2 : 1, cp: 1 },
                  prefillParallelism: { tp: 2, pp: 1, ep: w.model.moe ? 2 : 1, cp: 1 },
                  decodeParallelism: { tp: 2, pp: 1, ep: w.model.moe ? 2 : 1, cp: 1 },
                };
                if (v !== 'llm-inference' && !w.training) w.training = { tokensB: 1000, globalBatchTokensM: 8, precision: 'fp8', tp: 8, pp: 1, ep: 1, cp: 1, zeroStage: 1, microBatchSeqs: 1, checkpointEveryMin: 30, checkpointDurationS: 60, mtbfHoursPerGpu: 50000 };
              })} />
              {(clusterOptions.length > 0 || wl.clusterId) && <SelectField label={t('workload.cluster.label')}
                value={wl.targetHallChoices?.length ? 'choose' : wl.clusterId ?? ''} onChange={value => setW(w => {
                  if (value === 'choose') return;
                  if (value) w.clusterId = value;
                  else delete w.clusterId;
                  delete w.computePoolId;
                  delete w.targetHallChoices;
                })} options={[
                  ...(wl.targetHallChoices?.length ? [{ value: 'choose', label: t('workload.cluster.chooseAfterSplit') }] : []),
                  { value: '', label: t('workload.cluster.auto') },
                  ...clusterOptions.map(item => ({ value: item.id, label: `${item.name} · ${fmtInt(item.gpus)} GPU` })),
                  ...(wl.clusterId && !clusterOptions.some(item => item.id === wl.clusterId) ? [{ value: wl.clusterId, label: t('workload.cluster.unavailable') }] : []),
                ]} />}
              {(!wl.targetHallChoices?.length && (pools.length > 1 || wl.computePoolId)) && <SelectField
                label={t('workload.cluster.pool')} value={wl.computePoolId ? pool?.id ?? wl.computePoolId : ''} onChange={value => setW(w => {
                  if (value) {
                    w.clusterId = clusterId;
                    w.computePoolId = value;
                  } else delete w.computePoolId;
                })} options={[
                  { value: '', label: t('workload.cluster.autoPool', { pool: pools[0] ? poolLabel(pools[0]) : '–' }) },
                  ...pools.map(item => ({ value: item.id, label: poolLabel(item) })),
                  ...(wl.computePoolId && !pool ? [{ value: wl.computePoolId, label: t('workload.cluster.poolUnavailable') }] : []),
                ]} />}
              <NumberField label={t('workload.f.share')} step={0.05} min={0} max={1} value={wl.gpuShare} onChange={(v) => setW((w) => { w.gpuShare = v; })} hint={<Affects tags={['compute', 'power']} text={t('workload.h.share', { gpus: fmtInt(Math.floor(effectiveShare(peerJobs(wl), wl) * clusterGpus)) })} t={t} />} />
              <Field label={t('workload.f.shareWant')} hint={<Affects tags={[]} text={t('workload.h.shareWant')} t={t} />}>
                <div className="row" style={{ gap: 6 }}>
                  <div className="with-unit"><input type="number" style={{ width: 72 }} step={0.05} min={0} max={1} value={shareWant} onChange={(e) => setShareWant(Math.min(1, Math.max(0, Number(e.target.value) || 0)))} /></div>
                  <button className="btn sm" onClick={take}>{t('workload.share.take')}</button>
                </div>
              </Field>
              <NumberField label={t('workload.f.duration')} unit={t('workload.u.days')} value={wl.durationDays} onChange={(v) => setW((w) => { w.durationDays = v; })} hint={<Affects tags={['power']} text={t('workload.h.duration')} t={t} />} />
              <Field label={t('workload.f.preset')} hint={<Affects tags={['compute', 'memory', 'bytes']} text={t('workload.h.preset')} t={t} />}>
                <select data-workload-preset value={wl.presetId ?? ''} onChange={(e) => applyPreset(e.target.value)}>
                  <option value="">{t('workload.preset.none')}</option>
                  <optgroup label={t('workload.preset.dense')}>
                    {MODEL_PRESETS.filter((p) => p.kind === 'dense').map((p) => <option key={p.id} value={p.id}>{p.name} · {p.paramsB}B</option>)}
                  </optgroup>
                  <optgroup label={t('workload.preset.moe')}>
                    {MODEL_PRESETS.filter((p) => p.kind === 'moe').map((p) => <option key={p.id} value={p.id}>{p.name} · {p.paramsB}B / A{p.activeParamsB}B</option>)}
                  </optgroup>
                </select>
              </Field>
            </div>
            {preset && (
              <div className="hint" style={{ fontSize: 11.5, marginTop: 2 }}>
                <span className="badge src-vendor-datasheet">{t('workload.src.officialConfig')}</span>{' '}
                <ExternalLink href={preset.sourceUrl}>{preset.org} · {preset.name}</ExternalLink>
                {preset.license ? ` · ${preset.license}` : ''}
                {preset.archSourceNote ? ` · ${t('workload.preset.mirror')}` : ''}
                {preset.configRetrieved ? ` · ${t('workload.data.configRetrieved', { date: preset.configRetrieved })}` : ''}
                {' · '}
                {modified.length
                  ? <><span className="badge src-estimate">{t('workload.preset.modified', { fields: modified.map((field) => modifiedLabels[field] ? t(`workload.f.${modifiedLabels[field]}`) : t(`workload.modelField.${field}`)).join(', ') })}</span> <button className="btn ghost sm" onClick={() => applyPreset(preset.id)}>{t('workload.preset.reapply')}</button></>
                  : <span className="badge src-public-spec">{t('workload.preset.unmodified')}</span>}
                {preset.contextLen < wl.model.seqLen && <div>{t('workload.preset.seqOverContext', { ctx: fmtInt(preset.contextLen) })}</div>}
              </div>
            )}
            <div className="row wrap" style={{ marginTop: 8, gap: 8 }}>
              <button className="btn sm" data-workload-edit-model onClick={editStructure}>{t('workload.model.edit')}</button>
              {!preset && <span className="hint">{t('workload.model.customHelp')}</span>}
            </div>
          </Section>

          <Section title={t('workload.group.model')}>
            <p className="hint">{t('workload.model.help')}</p>
            <div className="fields-2">
              <NumberField
                label={t(inf ? 'workload.f.contextLimit' : 'workload.f.seqLen')}
                value={wl.model.seqLen}
                onChange={(v) => setW((w) => { w.model.seqLen = v; })}
                hint={<Affects tags={['compute', 'memory']} text={t(inf ? 'workload.h.contextLimit' : 'workload.h.seqLen')} t={t} />}
              />
            </div>
          </Section>

          {tr && wl.kind !== 'llm-inference' && (
            <>
              <Section title={t('workload.group.training')}>
                <div className="fields-2">
                  <NumberField label={t('workload.f.tokensB')} unit="B" value={tr.tokensB} onChange={(v) => setW((w) => { w.training!.tokensB = v; })} hint={<Affects tags={['compute']} text={t('workload.h.tokensB')} t={t} />} />
                  <NumberField label={t('workload.f.globalBatch')} unit="M tok" value={tr.globalBatchTokensM} onChange={(v) => setW((w) => { w.training!.globalBatchTokensM = v; })} hint={<Affects tags={['compute', 'bytes']} text={t('workload.h.globalBatch')} t={t} />} />
                  <SelectField label={t('workload.f.precision')} value={tr.precision} options={[{ value: 'fp4', label: 'FP4' }, { value: 'fp8', label: 'FP8' }, { value: 'bf16', label: 'BF16' }]} onChange={(v) => setW((w) => { w.training!.precision = v; })} hint={<Affects tags={['compute', 'memory', 'calib']} text={t('workload.h.precision')} t={t} />} />
                  <details className="workspace-details workspace-details-wide">
                    <summary>{t('workload.group.trainingAdvanced')}</summary>
                    <div className="fields-2">
                      <NumberField
                        label={<Term id="mfu">{t('workload.f.mfu')}</Term>} step={0.01} min={0} max={1} value={tr.mfuAssumed ?? 0}
                        onChange={(v) => setW((w) => { w.training!.mfuAssumed = v > 0 ? v : undefined; })}
                        hint={<Affects tags={['calib']} text={wl.calibration?.mode === 'training' ? t('workload.h.mfuCalibrated', { src: wl.calibration.benchmarkId ?? t('workload.cal.userShort') }) : t('workload.h.mfuDefault', { v: mfuDef.value, citation: mfuDef.citation })} t={t} />}
                      />
                      <NumberField label={<Term id="checkpoint">{t('workload.f.ckptEvery')}</Term>} unit={t('workload.u.min')} value={tr.checkpointEveryMin} onChange={(v) => setW((w) => { w.training!.checkpointEveryMin = v; })} hint={<Affects tags={['goodput', 'power']} text={t('workload.h.ckptEvery')} t={t} />} />
                      <NumberField label={t('workload.f.ckptDuration')} unit={t('workload.u.s')} value={tr.checkpointDurationS} onChange={(v) => setW((w) => { w.training!.checkpointDurationS = v; })} hint={<Affects tags={['goodput', 'power']} text={t('workload.h.ckptDuration')} t={t} />} />
                      <NumberField label={t('workload.f.mtbf')} unit="h" step={1000} value={tr.mtbfHoursPerGpu} onChange={(v) => setW((w) => { w.training!.mtbfHoursPerGpu = v; })} hint={<Affects tags={['goodput']} text={t('workload.h.mtbf')} t={t} />} />
                    </div>
                  </details>
                </div>
              </Section>
              <details className="workspace-details" data-workload-parallel>
                <summary>{t('workload.group.parallel')}</summary>
                <div className="fields-2">
                  <NumberField label="TP" value={tr.tp} min={1} onChange={(v) => setW((w) => { w.training!.tp = Math.round(v); })} hint={<Affects tags={['bytes']} text={t('workload.h.tp')} t={t} />} />
                  <NumberField label="CP" value={tr.cp ?? 1} min={1} onChange={(v) => setW((w) => { w.training!.cp = Math.round(v); })} hint={<Affects tags={['bytes', 'memory']} text={t('workload.h.cp')} t={t} />} />
                  <NumberField label="PP" value={tr.pp} min={1} onChange={(v) => setW((w) => { w.training!.pp = Math.round(v); })} hint={<Affects tags={['bytes', 'compute']} text={t('workload.h.pp')} t={t} />} />
                  <NumberField label="EP" value={tr.ep} min={1} onChange={(v) => setW((w) => { w.training!.ep = Math.round(v); })} hint={<Affects tags={['bytes']} text={t('workload.h.ep')} t={t} />} />
                  <SelectField label={t('workload.f.zero')} value={String(tr.zeroStage ?? 1)} options={['0', '1', '2', '3'].map((v) => ({ value: v, label: t(`workload.zero.${v}`) }))} onChange={(v) => setW((w) => { w.training!.zeroStage = Number(v) as 0 | 1 | 2 | 3; })} hint={<Affects tags={['bytes', 'memory']} text={t('workload.h.zero')} t={t} />} />
                  <NumberField label={t('workload.f.microBatch')} unit="seq" value={tr.microBatchSeqs ?? 1} min={1} onChange={(v) => setW((w) => { w.training!.microBatchSeqs = Math.round(v); })} hint={<Affects tags={['compute', 'bytes']} text={t('workload.h.microBatch')} t={t} />} />
                </div>
                {wa?.memory && <TrainingMemoryCard m={wa.memory} infeasible={wa.memoryInfeasible} t={t} onPatch={(p) => setW((w) => { Object.assign(w.training!, p); })} />}
              </details>
            </>
          )}
          {inf && wl.kind === 'llm-inference' && (
            <>
              <Section title={t('workload.group.inference')}>
                <div className="fields-2">
                  <NumberField label={t('workload.f.rps')} validate={positive} validationMessage={t('workload.input.positive')} min={0} step="any" unit="req/s" value={inf.requestsPerSec} onChange={(v) => setW((w) => { w.inference!.requestsPerSec = v; })} hint={<Affects tags={['compute']} text={t('workload.h.rps')} t={t} />} />
                  <NumberField label={t('workload.f.inputTokens')} validate={positiveInteger} validationMessage={t('workload.input.tokens')} min={1} value={inf.inputTokens} onChange={(v) => setW((w) => { w.inference!.inputTokens = v; w.inference!.cachedPrefixTokens = Math.min(v, w.inference!.cachedPrefixTokens ?? 0); })} hint={<Affects tags={['compute', 'memory']} text={t('workload.h.inputTokens')} t={t} />} />
                  <NumberField label={t('workload.f.outputTokens')} validate={positiveInteger} validationMessage={t('workload.input.tokens')} min={1} value={inf.outputTokens} onChange={(v) => setW((w) => { w.inference!.outputTokens = v; })} hint={<Affects tags={['compute', 'calib']} text={t('workload.h.outputTokens')} t={t} />} />
                  <NumberField label={<Term id="ttft">TTFT SLO</Term>} validate={positive} validationMessage={t('workload.input.positive')} min={0} step="any" unit="ms" value={inf.ttftSloMs} onChange={(v) => setW((w) => { w.inference!.ttftSloMs = v; })} hint={<Affects tags={['compute']} text={t('workload.h.ttft')} t={t} />} />
                  <NumberField label={<Term id="tpot">TPOT SLO</Term>} validate={positive} validationMessage={t('workload.input.positive')} min={0} step="any" unit="ms" value={inf.tpotSloMs} onChange={(v) => setW((w) => { w.inference!.tpotSloMs = v; })} hint={<Affects tags={['compute', 'calib']} text={t('workload.h.tpot', { intv: fmt1(1000 / Math.max(1, inf.tpotSloMs)) })} t={t} />} />
                  <details className="workspace-details workspace-details-wide">
                    <summary>{t('workload.group.inferenceAdvanced')}</summary>
                    <div className="fields-2">
                      <NumberField label={t('workload.f.cachedPrefix')} value={inf.cachedPrefixTokens ?? 0} min={0} max={inf.inputTokens} disabled={!!inf.prefixCacheTrace} onChange={(v) => setW((w) => { w.inference!.cachedPrefixTokens = Math.min(w.inference!.inputTokens, Math.max(0, Math.round(v))); })} hint={<Affects tags={['compute', 'bytes']} text={t(inf.prefixCacheTrace ? 'workload.h.cachedPrefixTraceActive' : 'workload.h.cachedPrefix')} t={t} />} />
                      <SelectField label={t('workload.f.weightPrecision')} value={inf.weightPrecision ?? 'fp8'} options={[{ value: 'fp16', label: 'FP16' }, { value: 'bf16', label: 'BF16' }, { value: 'fp8', label: 'FP8' }, { value: 'fp4', label: 'FP4' }]} onChange={(v) => setW((w) => { w.inference!.weightPrecision = v; })} hint={<Affects tags={['memory']} text={t('workload.h.weightPrecision')} t={t} />} />
                      <SelectField label={<Term id="kv-cache">{t('workload.f.kvPrecision')}</Term>} value={inf.kvPrecision ?? 'fp8'} options={[{ value: 'fp16', label: 'FP16' }, { value: 'bf16', label: 'BF16' }, { value: 'fp8', label: 'FP8' }, { value: 'fp4', label: 'FP4' }]} onChange={(v) => setW((w) => { w.inference!.kvPrecision = v; })} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.kvPrecision')} t={t} />} />
                    </div>
                  </details>
                </div>
                <div className="card" style={{ background: 'var(--surface-2)', marginTop: 8 }}>
                  <div className="row wrap" style={{ gap: 8 }}>
                    <StatusLabel severity={inf.inputTokens + inf.outputTokens <= wl.model.seqLen ? 'good' : 'warning'}>
                      {t(inf.inputTokens + inf.outputTokens <= wl.model.seqLen ? 'workload.context.within' : 'workload.context.over')}
                    </StatusLabel>
                    <strong>{t('workload.context.used', { used: fmtInt(inf.inputTokens + inf.outputTokens), limit: fmtInt(wl.model.seqLen) })}</strong>
                  </div>
                  <p className="caption" style={{ margin: '4px 0 0' }}>{t(prompt?.mode === 'trace' ? 'workload.context.tracePrefix' : 'workload.context.prefix', { total: fmtInt(prompt?.input ?? inf.inputTokens), cached: fmtInt(prompt?.cached ?? 0), gpu: fmtInt(prompt?.gpuCached ?? 0), remote: fmtInt(prompt?.remoteCached ?? 0), uncached: fmtInt(prompt?.uncached ?? inf.inputTokens), pct: fmtPct(prompt?.hitRatio ?? 0) })}</p>
                  <p className="caption" style={{ margin: '4px 0 0' }}>{t('workload.context.explain')}</p>
                </div>
              </Section>
              <details className="workspace-details" data-workload-parallel>
                <summary>{t('workload.group.parallel')}</summary>
                <Field
                  label={<Term id="prefill-decode">{t('workload.f.servingMode')}</Term>}
                  hint={<Affects tags={['compute', 'memory', 'bytes']} text={t(inf.disaggregated ? 'workload.h.servingDisaggregated' : 'workload.h.servingAggregated')} t={t} />}
                >
                  <Seg
                    value={inf.disaggregated ? 'disaggregated' as const : 'aggregated' as const}
                    options={[
                      { value: 'aggregated' as const, label: t('workload.serving.aggregated') },
                      { value: 'disaggregated' as const, label: t('workload.serving.disaggregated') },
                    ]}
                    onChange={setInferenceServingMode}
                  />
                </Field>
                <p className="hint" style={{ margin: '0 0 8px' }}>{t('workload.group.parallelInf')}</p>
                <div className={inf.disaggregated ? 'grid-2' : undefined}>
                  {inf.disaggregated ? (
                    <>
                      <InferenceParallelFields
                        title={t('workload.parallel.prefill')}
                        value={inferenceParallelismFor(inf, 'prefill')}
                        onChange={(next) => setW((w) => { w.inference!.prefillParallelism = next; })}
                        memory={inferenceMemory?.prefill}
                        contextLimit={wl.model.seqLen}
                        derivedDp={Number(wa?.details?.prefillReplicas ?? 0) || undefined}
                        moe={!!wl.model.moe}
                        t={t}
                      />
                      <InferenceParallelFields
                        title={t('workload.parallel.decode')}
                        value={inferenceParallelismFor(inf, 'decode')}
                        onChange={(next) => setW((w) => { w.inference!.decodeParallelism = next; })}
                        memory={inferenceMemory?.decode}
                        contextLimit={wl.model.seqLen}
                        derivedDp={Number(wa?.details?.decodeReplicas ?? 0) || undefined}
                        moe={!!wl.model.moe}
                        t={t}
                      />
                    </>
                  ) : (
                    <InferenceParallelFields
                      title={t('workload.parallel.aggregated')}
                      value={inferenceParallelismFor(inf, 'aggregated')}
                      onChange={(next) => setW((w) => { w.inference!.parallelism = next; })}
                      memory={inferenceMemory?.aggregated}
                      contextLimit={wl.model.seqLen}
                      derivedDp={Number(wa?.details?.decodeReplicas ?? 0) || undefined}
                      moe={!!wl.model.moe}
                      t={t}
                    />
                  )}
                </div>
              </details>
            </>
          )}

          <details id="workload-model-structure" open={advOpen} onToggle={event => { if (event.target === event.currentTarget) setAdvOpen(event.currentTarget.open); }} className="workspace-details">
            <summary>{t('workload.group.advanced')}</summary>
            <p className="hint" style={{ margin: '2px 0 6px' }}>{t('workload.group.advancedDesc')}</p>
            <div className="fields-2">
              <NumberField label={t('workload.f.paramsB')} unit="B" value={wl.model.paramsB} onChange={(v) => setW((w) => { w.model.paramsB = v; })} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.paramsB')} t={t} />} />
              <NumberField label={t('workload.f.activeParamsB')} unit="B" value={wl.model.activeParamsB} onChange={(v) => setW((w) => { w.model.activeParamsB = v; })} hint={<Affects tags={['compute', 'calib']} text={t('workload.h.activeParamsB')} t={t} />} />
              <NumberField label={t('workload.f.layers')} value={wl.model.layers} onChange={(v) => setW((w) => { w.model.layers = v; })} hint={<Affects tags={['compute', 'bytes', 'memory']} text={t('workload.h.layers')} t={t} />} />
              <NumberField label={t('workload.f.hidden')} value={wl.model.hiddenSize} onChange={(v) => setW((w) => { w.model.hiddenSize = v; })} hint={<Affects tags={['compute', 'bytes']} text={t('workload.h.hidden')} t={t} />} />
              <NumberField label={t('workload.modelField.ffnHidden')} value={wl.model.ffnHidden ?? 0} min={0} onChange={(v) => setW((w) => { if (v > 0) w.model.ffnHidden = Math.round(v); else delete w.model.ffnHidden; })} hint={<span>{t('workload.h.ffnHidden')}</span>} />
              <NumberField label={t('workload.modelField.kvCacheLayerFraction')} value={wl.model.kvCacheLayerFraction ?? 1} min={0} max={1} step={0.01} onChange={(v) => setW((w) => { w.model.kvCacheLayerFraction = Math.min(1, Math.max(0, v)); })} hint={<span>{t('workload.h.kvCacheLayerFraction')}</span>} />
              <NumberField label={t('workload.f.numHeads')} value={wl.model.numHeads ?? Math.round(wl.model.hiddenSize / 128)} onChange={(v) => setW((w) => { w.model.numHeads = Math.round(v); })} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.numHeads')} t={t} />} />
              <NumberField label={<Term id="kv-cache">{t('workload.f.kvHeads')}</Term>} value={wl.model.kvHeads ?? wl.model.numHeads ?? Math.round(wl.model.hiddenSize / 128)} onChange={(v) => setW((w) => { w.model.kvHeads = Math.round(v); })} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.kvHeads')} t={t} />} />
              <NumberField label={t('workload.f.headDim')} value={wl.model.headDim ?? 0} min={0} onChange={(v) => setW((w) => { if (v > 0) w.model.headDim = Math.round(v); else delete w.model.headDim; })} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.headDim', { def: fmt1(wl.model.hiddenSize / Math.max(1, wl.model.numHeads ?? wl.model.hiddenSize / 128)) })} t={t} />} />
              <NumberField label={t('workload.f.vocab')} value={wl.model.vocab ?? 128256} onChange={(v) => setW((w) => { w.model.vocab = Math.round(v); })} hint={<Affects tags={['memory']} text={t('workload.h.vocab')} t={t} />} />
              <NumberField label={t('workload.f.attentionWindow')} value={wl.model.attentionWindow ?? 0} min={0} onChange={(v) => setW((w) => { if (v > 0) w.model.attentionWindow = Math.round(v); else delete w.model.attentionWindow; })} hint={<Affects tags={['memory']} text={t('workload.h.attentionWindow')} t={t} />} />
              <NumberField label={t('workload.f.globalLayerInterval')} value={wl.model.globalLayerInterval ?? 0} min={0} onChange={(v) => setW((w) => { if (v > 0) w.model.globalLayerInterval = Math.round(v); else delete w.model.globalLayerInterval; })} hint={<Affects tags={['memory']} text={t('workload.h.globalLayerInterval')} t={t} />} />
              <NumberField label={<Term id="moe">{t('workload.f.experts')}</Term>} value={wl.model.moe?.experts ?? 0} min={0} onChange={(v) => setW((w) => { if (v <= 0) delete w.model.moe; else w.model.moe = { ...w.model.moe, experts: Math.round(v), topK: w.model.moe?.topK ?? 8 }; })} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.experts')} t={t} />} />
              {wl.model.moe && (
                <>
                  <NumberField label={t('workload.modelField.moe.expertFfn')} value={wl.model.moe.expertFfn ?? 0} min={0} onChange={(v) => setW((w) => { if (!w.model.moe) return; if (v > 0) w.model.moe.expertFfn = Math.round(v); else delete w.model.moe.expertFfn; })} hint={<span>{t('workload.h.expertFfn')}</span>} />
                  <NumberField label={t('workload.f.topK')} value={wl.model.moe.topK} min={1} onChange={(v) => setW((w) => { if (w.model.moe) w.model.moe.topK = Math.round(v); })} hint={<Affects tags={['bytes']} text={t('workload.h.topK')} t={t} />} />
                  <NumberField label={t('workload.f.nodeLimit')} value={wl.model.moe.nodeLimit ?? 0} min={0} onChange={(v) => setW((w) => { if (!w.model.moe) return; if (v > 0) w.model.moe.nodeLimit = Math.round(v); else delete w.model.moe.nodeLimit; })} hint={<Affects tags={['bytes']} text={t('workload.h.nodeLimit')} t={t} />} />
                  <NumberField label={t('workload.f.shared')} value={wl.model.moe.shared ?? 0} min={0} onChange={(v) => setW((w) => { if (!w.model.moe) return; if (v > 0) w.model.moe.shared = Math.round(v); else delete w.model.moe.shared; })} hint={<Affects tags={['compute']} text={t('workload.h.shared')} t={t} />} />
                  <NumberField label={t('workload.f.denseLayers')} value={wl.model.moe.denseLayers ?? 0} min={0} onChange={(v) => setW((w) => { if (!w.model.moe) return; if (v > 0) w.model.moe.denseLayers = Math.round(v); else delete w.model.moe.denseLayers; })} hint={<Affects tags={['bytes']} text={t('workload.h.denseLayers')} t={t} />} />
                  <NumberField label={t('workload.f.moeLayerInterval')} value={wl.model.moe.moeLayerInterval ?? 0} min={0} onChange={(v) => setW((w) => { if (!w.model.moe) return; if (v > 0) w.model.moe.moeLayerInterval = Math.round(v); else delete w.model.moe.moeLayerInterval; })} hint={<Affects tags={['bytes']} text={t('workload.h.moeLayerInterval')} t={t} />} />
                </>
              )}
              <NumberField label={t('workload.f.mlaLatent')} value={wl.model.mla?.dLatent ?? 0} min={0} onChange={(v) => setW((w) => { if (v <= 0) delete w.model.mla; else w.model.mla = { dLatent: Math.round(v), dRope: w.model.mla?.dRope ?? 64 }; })} hint={<Affects tags={['memory', 'bytes']} text={t('workload.h.mlaLatent')} t={t} />} />
              {wl.model.mla && <NumberField label={t('workload.f.mlaRope')} value={wl.model.mla.dRope} min={0} onChange={(v) => setW((w) => { if (w.model.mla) w.model.mla.dRope = Math.round(v); })} hint={<Affects tags={['memory']} text={t('workload.h.mlaRope')} t={t} />} />}
              {tr && wl.kind !== 'llm-inference' && (
                <Field label={t('workload.f.recompute')} hint={<Affects tags={['compute']} text={t('workload.h.recompute')} t={t} />}>
                  <Toggle label={tr.activationRecompute ? t('workload.f.recomputeOn') : t('workload.f.recomputeOff')} checked={!!tr.activationRecompute} onChange={(v) => setW((w) => { w.training!.activationRecompute = v; })} />
                  {tr.activationRecompute && <select className="input" style={{ marginTop: 4 }} value={tr.activationRecomputeMode ?? 'full'} onChange={(e) => setW((w) => { w.training!.activationRecomputeMode = e.target.value as 'full' | 'selective'; })}>
                    <option value="full">{t('workload.recomputeMode.full')}</option>
                    <option value="selective">{t('workload.recomputeMode.selective')}</option>
                  </select>}
                </Field>
              )}
            </div>
          </details>


        </div>
      ) : mode==='configuration' ? (
        <div style={{ gridColumn: '1 / -1' }}><Empty>{t('workload.empty')}</Empty></div>
      ) : null}

      {/* ── F. simulation result ── */}
      {mode==='simulation'&&(!wl||!placedGpuRack||!wa)&&<section className="workload-empty" data-workload-empty>
        <h3>{t(!wl?'workload.sim.noJobs':analysisPending?'workload.sim.calculating':!placedGpuRack?'workload.hardware.missing':'workload.sim.noResult')}</h3>
        {wl&&analysisPending?<p role="status">{t('workload.sim.recalculating')}</p>:<>
          <p>{!wl?t('workload.sim.noJobsBody'):!placedGpuRack?t(noHardware):analysisError||t('workload.sim.noResultBody')}</p>
          <button className="btn sm" data-ro-allow onClick={!wl||placedGpuRack||targetNeedsSelection?openConditions:()=>setPage('layout')}>{t(!wl?'workload.sim.openJobs':placedGpuRack||targetNeedsSelection?'workload.flow.parameters':'workload.hardware.openLayout')}</button>
        </>}
      </section>}
      {mode === 'simulation' && section === 'rehearsal' && wl && wa && analysis && placedGpuRack && (
        <div className="workload-rehearsal-stack">
          <WorkloadRehearsal key={`${project.id}/${wl.id}/${analysis.generatedAt}`} project={project} analysis={analysis} workload={wl} current={wa} />
          <WorkloadStorageStudy key={`${project.id}/${wl.id}`} project={project} analysis={analysis} workload={wl}
            hallIds={wa.computeHallIds} readOnly={readOnly} />
        </div>
      )}
      {section==='results' && wa && wl && placedGpuRack && (
        <section id="workload-results" className="workload-results" style={{ gridColumn: '1 / -1' }}>
          <h3>{t(inf?'workload.sim.inferenceTitle':tr?'workload.sim.trainingTitle':'workload.sim.estimateTitle')}</h3>
          {studyRack&&<p className="workload-run-basis">{cluster && `${cluster.name} · `}{pool?.fabricName && `${pool.fabricName} · `}{studyRack.name} · {t('workload.sim.gpuUse',{used:fmtInt(wa.allocatedGpus??wa.gpus),total:fmtInt(clusterGpus)})}{inf&&<> · {t(`workload.pred.mode.${inf.disaggregated?'disaggregated':'aggregated'}`)} · {t('workload.sim.tokenShape',{input:fmtInt(inf.inputTokens),output:fmtInt(inf.outputTokens)})}</>}</p>}
          {wa.networkReadiness && <div className="workload-result-warning" data-workload-wiring>
            <StatusLabel severity="warning">{t(`workload.wiring.${wa.networkReadiness.status}`, {
              missing: fmtInt(wa.networkReadiness.missingLinks), reach: fmtInt(wa.networkReadiness.outOfReach),
            })}</StatusLabel>
            <p>{t('workload.wiring.estimate')}</p>
            <button className="btn sm" data-ro-allow onClick={()=>openSimulation('network')}>{t('workload.wiring.open')}</button>
          </div>}
          {inf&&(wa.servedRequestsPerSec!=null||wa.inferenceXEvidence)&&<WorkloadTargets inference={inf} result={wa}/>}
          {(inf?wa.servedRequestsPerSec==null&&!wa.inferenceXEvidence:wa.memoryInfeasible)&&<div className="workload-result-warning" data-workload-unavailable>
            <StatusLabel severity="warning">{t('workload.sim.noEstimate')}</StatusLabel>
            {notesOf(wa)[0]&&<p>{notesOf(wa)[0]}</p>}
          </div>}
          {inf&&wa.gpusRequired!=null&&<div className="workload-resource-line">
            <span>{t('workload.sim.gpuRequired',{n:fmtInt(wa.gpusRequired)})}</span>
            {typeof wa.details?.computeCapacityRequestsPerSec === 'number' && <span>{t('workload.sim.capacity',{rps:fmt2(wa.details.computeCapacityRequestsPerSec)})}</span>}
            {wa.details?.networkCapacityEstimated === 1 && typeof wa.details.networkCapacityRequestsPerSec === 'number' && <span>{t('workload.trial.networkLimit', { rps: fmt2(wa.details.networkCapacityRequestsPerSec) })}</span>}
          </div>}
          <div className="workload-result-actions">
            {!inf||wa.servedRequestsPerSec!=null?<span className="workload-basis" data-workload-evidence>
              {t(Number(wa.details?.calibrationApplied ?? 0) === 1 ? 'workload.sim.calibrated' : wa.inferenceXBasis ? 'workload.sim.inferenceXBaseline' : wa.inferenceXRegression ? 'workload.sim.regression' : 'workload.sim.analytical')}
            </span>:null}
            {(inf||isTrainingKind(wl.kind))&&<button className="btn ghost sm" data-ro-allow onClick={()=>showSimulationSection('calibration')}>{t('workload.sim.reviewEvidence')}</button>}
            {inf && <>
              <button className="btn sm" data-ro-allow disabled={paretoLoading} onClick={runPareto}>{t(paretoLoading ? 'workload.pareto.running' : 'workload.pareto.run')}</button>
            </>}
            {tr && isTrainingKind(wl.kind) && <>
              <button className="btn sm" data-ro-allow disabled={trainLoading} onClick={() => {
                if (trainLoading) return;
                const request=++comparisonRequest.current;
                setTrainLoading(true);
                setParetoError('');
                // let the loading state paint before the synchronous sweep (≈ 0.4 ms per candidate, tens to hundreds of candidates)
                setTimeout(() => {
                  try {
                    if(request!==comparisonRequest.current||useApp.getState().project!==project)return;
                    const report = analyzeTrainingWorkloadTopologies(project, wl);
                    setTrainReport(report);
                    if (report) requestAnimationFrame(() => document.getElementById('workload-train-topology')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
                    else setParetoError(t('workload.sim.noResult'));
                  } catch(error){setParetoError(error instanceof Error?error.message:String(error));}
                  finally { if(request===comparisonRequest.current)setTrainLoading(false); }
                }, 0);
              }}>{t(trainLoading ? 'workload.trainSweep.running' : 'workload.trainSweep.run')}</button>
            </>}
          </div>
          {wa.inferenceXEvidence && <p className="hint" role="status">{t(`workload.sim.evidence.${wa.inferenceXEvidence}`)}</p>}
          {wa.inferenceXRegression && <p className="hint">{t('workload.sim.regressionRange', { low: fmt2(wa.inferenceXRegression.lowerRequestsPerSec), high: fmt2(wa.inferenceXRegression.upperRequestsPerSec) })}</p>}
          {wa.inferenceXBasis && <p className="workload-run-basis" data-workload-inferencex>
            {t(wa.inferenceXBasis.p99LatencyApplied ? 'workload.sim.inferenceXEstimatedP99' : 'workload.sim.inferenceXAnalyticalLatency')}{' '}
            {t('workload.sim.inferenceXRange', {
              low: fmt2(wa.inferenceXBasis.lowerRequestsPerSec), high: fmt2(wa.inferenceXBasis.upperRequestsPerSec),
              input: fmtInt(wa.inferenceXBasis.inputTokens), output: fmtInt(wa.inferenceXBasis.outputTokens),
              gpus: fmtInt(wa.inferenceXBasis.measuredGpus),
              ttft: fmt1(wa.inferenceXBasis.ttftP99Ms), tpot: fmt1(wa.inferenceXBasis.tpotP99Ms),
            })}{' '}
            <ExternalLink href={wa.inferenceXBasis.runUrl}>
              {t('workload.sim.inferenceXRun', { date: wa.inferenceXBasis.measuredAt ?? wa.inferenceXBasis.fetchedAt.slice(0, 10) })}
            </ExternalLink>
          </p>}
          {inf?.disaggregated && <PdSizingStudy key={`pd-sizing-${project.id}-${wl.id}`} project={project} workload={wl} readOnly={readOnly} />}
          {inf?.disaggregated && <ControlledPdComparison key={`controlled-pd-${project.id}-${wl.id}`} project={project}
            workload={wl} allocatedGpus={wa.gpus} accelerator={gpuRack?.compute?.gpuModel} />}
          {inf && (wa.servedRequestsPerSec != null || wa.inferenceXEvidence) && <WorkloadTrial key={`${project.id}-${wl.id}`} project={project} workload={wl} current={wa} peers={peerJobs(wl)} readOnly={readOnly} />}
          {paretoError && <p className="caption" role="alert"><StatusIcon severity="warning" /> {t('workload.pareto.error', { error: paretoError })}</p>}
          {inf && Number(wa.details?.topologyOutsideScaleUp ?? 0) > 0 && (
            <p className="caption"><StatusIcon severity="warning" /> {t('workload.res.outsideScaleUp')}</p>
          )}
          {inf && wl.calibration?.mode === 'inference' && Number(wa.details?.calibrationApplied ?? 0) === 0 && (
            <p className="caption"><StatusIcon severity="warning" /> {t('workload.res.staleCalibration')}</p>
          )}
          {wa.powerTrace.length>0&&<div className="workload-result-metrics">
            {wa.timeToTrainDays != null && <Stat label={t('workload.res.ttt')} value={days(wa.timeToTrainDays)} delta={<span><Term id="goodput">{t('workload.tag.goodput')}</Term> {fmtPct(wa.goodput)}</span>} />}
            {wa.tokensPerSec != null && <Stat label={<Term id="tokens-per-sec">{t('workload.res.tput')}</Term>} value={`${fmtInt(wa.tokensPerSec)} tok/s`} delta={<span><Term id="mfu">MFU</Term> {fmtPct(wa.mfu)}{wa.details?.calibrationApplied === 1 ? ` · ${t('workload.badge.calibrated')}` : ''}</span>} />}
            {wa.stepTimeS != null && <Stat label={t('workload.res.step')} value={`${fmt2(wa.stepTimeS)} s`} delta={`${t('workload.res.stepDelta', { pct: fmtPct((wa.commTimeS ?? 0) / Math.max(1e-9, wa.stepTimeS)) })}${typeof commEfficiency === 'number' ? t('workload.res.effComm', { pct: fmtPct(commEfficiency) }) : ''}`} />}
            {wa.totalTokensPerSec != null && <Stat label={t(wa.inferenceXEvidence ? 'workload.res.estimatedClusterTokens' : 'workload.res.clusterTokens')} value={`${fmtInt(wa.totalTokensPerSec)} tok/s`} delta={wa.computedTokensPerSec != null && wa.computedTokensPerSec < wa.totalTokensPerSec ? t('workload.res.clusterOutputCached', { output: fmtInt(wa.outputTokensPerSec), computed: fmtInt(wa.computedTokensPerSec) }) : t('workload.res.clusterOutput', { tps: fmtInt(wa.outputTokensPerSec) })} />}
            <Stat label={t('workload.res.power')} value={fmtPower(wa.avgPowerKW)} delta={t('workload.res.peak', { p: fmtPower(wa.peakPowerKW) })} />
            <Stat label={t('workload.res.energy')} value={`${fmtInt(wa.energyMWh)} MWh`} delta={`${fmtMoney(wa.energyCostUSD, project.pricing)}${wa.tokensPerKWh ? ` · ${fmtInt(wa.tokensPerKWh)} tok/kWh` : ''}`} />
          </div>}
          {(wa.powerTrace.length>0||notesOf(wa).length>0)&&<details className="workload-result-details">
            <summary>{t('workload.sim.technical')}</summary>
            {studyRack?.compute&&<p className="workload-run-basis">
              {t('workload.sim.hardwareBasis',{hbm:fmt1(studyRack.compute.gpuMemoryGB),scaleUp:studyRack.compute.scaleUp.family??studyRack.compute.scaleUp.kind,domain:studyRack.compute.scaleUp.domainSize})} <SourceBadge source={studyRack.source}/>
            </p>}
            <div className="workload-result-metrics">
            {inf && wa.details && (inf.disaggregated ? (
              <>
                <Stat label={t('workload.res.prefillTopology')} value={`TP${wa.details.prefillTp}/PP${wa.details.prefillPp}/DP${wa.details.prefillReplicas}/EP${wa.details.prefillEp}/CP${wa.details.prefillCp}`} delta={`${t('workload.res.instancesRequired', { n: wa.details.prefillReplicas ?? 0, g: wa.details.prefillInstanceGpus ?? 0, required: wa.details.prefillRequiredReplicas ?? wa.details.prefillReplicas ?? 0 })} · ${t(`workload.parallel.mapping.${wa.details.prefillExpertMapping ?? 'shared'}`)}`} />
                <Stat label={t('workload.res.decodeTopology')} value={`TP${wa.details.decodeTp}/PP${wa.details.decodePp}/DP${wa.details.decodeReplicas}/EP${wa.details.decodeEp}/CP${wa.details.decodeCp}`} delta={`${t('workload.res.instancesRequired', { n: wa.details.decodeReplicas ?? 0, g: wa.details.decodeInstanceGpus ?? 0, required: wa.details.decodeRequiredReplicas ?? wa.details.decodeReplicas ?? 0 })} · ${t(`workload.parallel.mapping.${wa.details.decodeExpertMapping ?? 'shared'}`)}`} />
              </>
            ) : (
              <Stat label={t('workload.res.aggregatedTopology')} value={`TP${wa.details.decodeTp}/PP${wa.details.decodePp}/DP${wa.details.decodeReplicas}/EP${wa.details.decodeEp}/CP${wa.details.decodeCp}`} delta={`${t('workload.res.instancesRequired', { n: wa.details.decodeReplicas ?? 0, g: wa.details.decodeInstanceGpus ?? 0, required: wa.details.decodeRequiredReplicas ?? wa.details.decodeReplicas ?? 0 })} · ${t(`workload.parallel.mapping.${wa.details.decodeExpertMapping ?? 'shared'}`)}`} />
            ))}
            </div>
          {wa.stepTimeS != null && wa.computeTimeS != null && (
            <div style={{ marginTop: 12 }}>
              <BarChart
                title={t('workload.res.breakdown')}
                data={[{ label: t('workload.res.oneStep'), values: { compute: wa.computeTimeS, comm: wa.commTimeS ?? 0, other: Math.max(0, wa.stepTimeS - wa.computeTimeS - (wa.commTimeS ?? 0)) } }]}
                series={[{ key: 'compute', name: t('workload.res.compute') }, { key: 'comm', name: t('workload.res.comm') }, { key: 'other', name: t('workload.res.other') }]}
                format={(v) => `${v.toFixed(2)} s`} labelWidth={60} rowHeight={40}
              />
            </div>
          )}
          {inf && <InferenceThroughputCharts inf={inf} wa={wa} t={t} />}
          {wa.powerTrace.length > 1 && (
            <div style={{ marginTop: 12 }}>
              <LineChart title={t('workload.res.profile')} series={[{ key: 'p', name: t('workload.res.itPower'), points: wa.powerTrace.map((p) => ({ x: p.t, y: p.powerKW })) }]}
                height={220} area xFormat={(v) => `${Math.round(v)}s`} yFormat={(v) => fmtPower(v)} yMin={0}
                refLines={analysis?.power ? [{ y: analysis.power.itDesignKW, label: t('workload.res.itDesign', { p: fmtPower(analysis.power.itDesignKW) }) }] : undefined} />
            </div>
          )}
          {notesOf(wa).length>0&&<ul className="hint">{notesOf(wa).map((note,i)=><li key={i}>{note}</li>)}</ul>}
          </details>}
          {tr && trainReport && trainReport.workloadId === wl.id && (
            <TrainingTopologyCard
              report={trainReport}
              t={t}
              onApply={(c) => {
                const patch = trainingCandidatePatch(trainReport, c);
                const changes = workloadPatchChanges(project.workloads, patch);
                if (!changes.length) { notify(t('workload.pareto.applyNoop'), 'info'); return; }
                if (!update((d) => { d.workloads = applyWorkloadPatch(project.workloads, patch).map((w) => structuredClone(w)); })) return;
                notify(t('workload.trainSweep.applied', { changes: changes.map((x) => `${x.field} ${x.from}→${x.to}`).join(', ') }), 'ok');
              }}
            />
          )}
          {inf && paretoReport && (
            <InferenceWorkloadParetoCard
              report={paretoReport}
              t={t}
              onApply={(point) => {
                const patch = paretoPointPatch(paretoReport, point);
                const changes = workloadPatchChanges(project.workloads, patch);
                if (!changes.length) { notify(t('workload.pareto.applyNoop'), 'info'); return; }
                // structuredClone mirrors the share editors above: the patch returns plain objects, so nothing
                // from the immer draft leaks back into the store.
                if (!update((d) => { d.workloads = applyWorkloadPatch(project.workloads, patch).map((w) => structuredClone(w)); })) return;
                notify(t('workload.pareto.applied', { changes: changes.map((c) => `${c.field} ${c.from}→${c.to}`).join(', ') }), 'ok');
              }}
            />
          )}
        </section>
      )}

        {mode === 'simulation' && section === 'results' && <WorkloadTrialHistory key={project.id} project={project} />}
        {section==='results'&&wa&&placedGpuRack&&<details className="workload-method task-reference" style={{ gridColumn: '1 / -1' }}>
          <summary>{t('workload.intro.method')}</summary>
          <p className="hint">{t('workload.intro.what')}</p>
        <div className="fields-2">
          <div>
            <div className="section-title"><span><Icon name="check" size={12} /> {t('workload.intro.det.title')}</span><span className="line" /></div>
            <ul className="hint" style={{ margin: '4px 0 0', paddingLeft: 18 }}>
              <li><Affects tags={['compute']} text={t('workload.intro.det.compute')} t={t} /></li>
              <li><Affects tags={['memory']} text={t('workload.intro.det.memory')} t={t} /></li>
              <li><Affects tags={['bytes']} text={t('workload.intro.det.bytes')} t={t} /></li>
              <li><Affects tags={['power']} text={t('workload.intro.det.power')} t={t} /></li>
            </ul>
          </div>
          <div>
            <div className="section-title"><span><Icon name="warning" size={12} /> {t('workload.intro.cal.title')}</span><span className="line" /></div>
            <p className="hint" style={{ margin: '4px 0 0' }}><Affects tags={['calib']} text={t('workload.intro.cal.body')} t={t} /></p>
            <p className="hint" style={{ margin: '6px 0 0' }}><Term id="moe">MoE</Term> — {t('workload.intro.moe')}</p>
          </div>
        </div>
        </details>}

      {/* ── D. benchmark calibration ── */}
      {section==='calibration' && wl && wa && studyRack && (wl.kind !== 'hpc-simulation') && (
        <div id="workload-calibration" style={{ gridColumn: '1 / -1' }}><CalibrationCard key={`${project.id}:${wl.id}:${wl.kind}:${wl.presetId}:${studyRack.id}`} wl={wl} wa={wa} gpuRack={studyRack} setW={setW} t={t} locale={locale} notify={notify} showResults={()=>showSimulationSection('results')} /></div>
      )}
      {section==='calibration'&&wl?.kind==='hpc-simulation'&&wa&&<p className="workload-empty">{t('workload.sim.calibrationUnavailable')}</p>}

      {/* ── E. optional reverse-sizing what-if ── */}
      {section==='sizing' && wl && (
        <div id="workload-sizing" className="card wl-form" style={{ gridColumn: '1 / -1' }} data-ro-allow>
          <h3>{t('workload.size.title')}</h3>
          <div className="fields-2">
            <div>
              <SelectField label={t('workload.size.target')} value={targetKind} options={[{ value: 'train-days', label: t('workload.size.trainDays') }, { value: 'tokens-per-s', label: t('workload.size.tps') }]} onChange={setTargetKind} />
              {targetKind === 'train-days' ? (
                <NumberField label={t('workload.size.days')} unit={t('workload.u.days')} min={1} value={targetDays} onChange={setTargetDays} />
              ) : (
                <NumberField label={t('workload.size.tpsTarget')} unit="tok/s" step={100000} min={1} value={targetTps} onChange={setTargetTps} />
              )}
              <NumberField label={<Term id="mfu">{t('workload.size.mfu')}</Term>} step={0.01} min={0} max={1} value={mfuOverride} onChange={setMfuOverride} hint={t('workload.size.mfuHint', { mfu, src: wl.calibration?.mode === 'training' ? t('workload.size.mfuCalibration') : wl.training?.mfuAssumed ? t('workload.size.mfuBlueprint') : mfuDef.citation })} />
              <div className="field"><label>{t('workload.size.gpuRack')}</label><div className="row"><span>{gpuRack?.name ?? gpuRackId}</span>{gpuRack && <SourceBadge source={gpuRack.source} />}</div></div>
            </div>
            <div>
              {sizing ? (
                <>
                  <div className="grid-2">
                    <Stat label={t('workload.size.gpus')} value={fmtInt(sizing.gpus)} delta={t('workload.size.gpusDelta', { racks: fmtInt(sizing.racks), gpus: gpuRack?.compute?.gpus ?? 0 })} />
                    <Stat label={t('workload.size.pods')} value={fmtInt(sizing.pods)} delta={t('workload.size.podsDelta', { n: racksPerGroup })} />
                    <Stat label={t('workload.size.it')} value={`${fmt2(sizing.itMW)} MW`} delta={t('workload.size.itDelta', { pct: fmtPct(NETWORK_SHARE) })} />
                    <Stat label={t('workload.size.area')} value={`${fmtInt(sizing.areaM2)} m²`} delta={t('workload.size.areaDelta')} />
                  </div>
                  <p className="caption">{sizing.note}. {t('workload.size.peak', { peak: fmt1(sizing.peak / 1e15), prec: precision })} <span className="badge src-estimate">{t('workload.size.estimate')}</span></p>
                  <div className="row" style={{ marginTop: 6 }} data-ro-allow>
                    <button className="btn" disabled={readOnly} onClick={storeSuggestion}><Icon name="architecture" size={13} />{t('workload.size.store')}</button>
                    {sizingSuggestion && <span className="pill good"><span className="dot" />{t('workload.size.saved', { name: sizingSuggestion.workloadName, gpus: fmtInt(sizingSuggestion.gpus), pods: sizingSuggestion.pods })}</span>}
                    {sizingSuggestion && <button className="btn ghost sm" onClick={() => setSizingSuggestion(null)}>{t('workload.size.clear')}</button>}
                  </div>
                </>
              ) : (
                <Empty>{wl.kind === 'llm-inference' ? t('workload.size.emptyInf') : t('workload.size.emptyTrain')}</Empty>
              )}
            </div>
          </div>
        </div>
      )}


    </div></PanelTabs></div>
  );
}

// ───────────── benchmark calibration card ─────────────

type CalMode = 'row' | 'user';
type PerformanceCurveMetric = 'cluster' | 'efficiency' | 'per-gpu';

function CalibrationCard({ wl, wa, gpuRack, setW, t, locale, notify, showResults }: {
  wl: WorkloadBlueprint; wa: WorkloadAnalysis | undefined; gpuRack: CatalogItem; setW: (fn: (w: WorkloadBlueprint) => void) => boolean;
  showResults: () => void;
  t: Translate; locale: 'en' | 'ko'; notify: (text: string, kind?: 'info' | 'error' | 'ok') => void;
}) {
  const training = isTrainingKind(wl.kind);
  const staticRows = useMemo(() => BENCHMARKS.filter((b) => (training ? !/inference/i.test(b.suite) : /inference/i.test(b.suite))), [training]);
  const [liveRows, setLiveRows] = useState<BenchmarkRow[]>([]);
  const [predictionReport, setPredictionReport] = useState<InferenceXPredictionReport>();
  const [performanceCurves, setPerformanceCurves] = useState<InferenceXPerformanceCurveReport>();
  const [performanceCurveMetric, setPerformanceCurveMetric] = useState<PerformanceCurveMetric>('cluster');
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveError, setLiveError] = useState('');
  const [liveFetch, setLiveFetch] = useState<{ at: string; count: number }>();
  const liveRequest = useRef(0);
  const cacheRequest = useRef(0);
  const [cacheRows, setCacheRows] = useState<InferenceXCacheBenchmark[]>([]);
  const [cacheLoading, setCacheLoading] = useState(false);
  const [cacheError, setCacheError] = useState('');
  const [cacheRowId, setCacheRowId] = useState(wl.inference?.prefixCacheTrace?.benchmarkId ?? '');
  const rows = useMemo(() => [...liveRows, ...staticRows], [liveRows, staticRows]);
  const [mode, setMode] = useState<CalMode>('row');
  const [scope, setScope] = useState<'matching' | 'all'>(wl.presetId ? 'matching' : 'all');
  const [rowId, setRowId] = useState('');
  const gpuModel = gpuRack.compute?.gpuModel;
  const sameAccelerator = (b: BenchmarkRow) => {
    const source = acceleratorPeakSource(acceleratorCatalogId(b.accelerator));
    return !!source && source.gpuModel === gpuModel;
  };
  const visibleRows = useMemo(() => {
    const rankCache = new Map<string, number>();
    const rank = (b: BenchmarkRow) => {
      let r = rankCache.get(b.id);
      if (r !== undefined) return r;
      const source = acceleratorPeakSource(acceleratorCatalogId(b.accelerator));
      r = 4 * Number(b.model === wl.presetId) + 2 * Number(!!source && source.gpuModel === gpuModel) + Number(b.sourceType.startsWith('measured'));
      rankCache.set(b.id, r);
      return r;
    };
    return (scope === 'matching' ? rows.filter((b) => b.model === wl.presetId) : [...rows]).sort((a, b) => rank(b) - rank(a));
  }, [rows, scope, wl.presetId, gpuModel]);
  const [userTps, setUserTps] = useState(0);
  const [userGpus, setUserGpus] = useState(0);
  const [userAcc, setUserAcc] = useState(gpuRack.id);
  const [userPrec, setUserPrec] = useState<CalibrationPrecision>(wl.training?.precision ?? 'fp8');
  const [userIntv, setUserIntv] = useState(0);
  const [userLabel, setUserLabel] = useState('');
  const [override, setOverride] = useState(false);
  const row = mode==='row' ? visibleRows.find((b) => b.id === rowId) : undefined;
  const inferenceXModel = inferenceXModelName(wl.presetId);
  const readOnly = useReadOnly();

  useEffect(() => () => { liveRequest.current++; cacheRequest.current++; }, []);

  const loadInferenceX = async () => {
    if (training || !wl.presetId || !wl.inference || !inferenceXModel) return;
    const request = ++liveRequest.current;
    setLiveLoading(true);
    setLiveError('');
    try {
      const response = await api.inferenceXBenchmarks(wl.presetId, true);
      if (request !== liveRequest.current) return;
      setLiveFetch({ at: response.fetchedAt, count: response.rows.length });
      const match = { presetId: wl.presetId, gpuRack, inference: wl.inference, targetAccelerators: wa?.gpus };
      const report = predictInferenceXPerformance(response.rows, match);
      const curves = inferenceXPerformanceCurves(response.rows, match);
      const placedPrediction = report?.predictions.find((prediction) => prediction.placedHardware);
      const predictedRow = report && placedPrediction ? inferenceXPredictionBenchmark(report, placedPrediction, wl.presetId) : undefined;
      const ranked = rankInferenceXBenchmarks(response.rows, match);
      const displayRows = predictedRow ? [predictedRow, ...ranked] : ranked;
      setPredictionReport(report);
      setPerformanceCurves(curves);
      setLiveRows(displayRows);
      setRowId('');
      const message = ranked.length ? t('workload.cal.inferenceXLoaded', { n: ranked.length, model: response.model }) : t('workload.cal.inferenceXEmpty');
      notify(message, ranked.length ? 'ok' : 'info');
    } catch (error) {
      if (request !== liveRequest.current) return;
      const message = error instanceof Error ? error.message : String(error);
      setLiveError(message);
      notify(t('workload.cal.inferenceXFailed'), 'error');
    } finally {
      if (request === liveRequest.current) setLiveLoading(false);
    }
  };

  const loadInferenceXCache = async () => {
    if (training || !wl.presetId || !wl.inference || !inferenceXModel) return;
    const request = ++cacheRequest.current;
    setCacheLoading(true);
    setCacheError('');
    try {
      const response = await api.inferenceXAgenticBenchmarks(wl.presetId);
      if (request !== cacheRequest.current) return;
      const ranked = rankInferenceXCacheBenchmarks(response.rows, { presetId: wl.presetId, gpuRack, inference: wl.inference });
      setCacheRows(ranked);
      if (ranked[0]) setCacheRowId(ranked[0].benchmarkId);
      notify(ranked.length ? t('workload.cache.loaded', { n: ranked.length, model: response.model }) : t('workload.cache.empty'), ranked.length ? 'ok' : 'info');
    } catch (error) {
      if (request !== cacheRequest.current) return;
      const message = error instanceof Error ? error.message : String(error);
      setCacheError(message);
      notify(t('workload.cache.failed'), 'error');
    } finally {
      if(request===cacheRequest.current)setCacheLoading(false);
    }
  };

  const selectedCache = cacheRows.find((x) => x.benchmarkId === cacheRowId);
  const placedPrediction = predictionReport?.predictions.find((prediction) => prediction.placedHardware);
  const frontierFor = (curve: InferenceXPerformanceCurveReport['curves'][number]) => performanceCurveMetric === 'cluster'
    ? curve.clusterFrontier
    : performanceCurveMetric === 'efficiency'
      ? curve.efficiencyFrontier
      : curve.throughputFrontier;
  const performanceValue = (point: InferenceXPerformanceCurvePoint) => performanceCurveMetric === 'cluster'
    ? point.projectedClusterOutputTokensPerSec
    : performanceCurveMetric === 'efficiency'
      ? point.outputTokensPerSecPerMW!
      : point.outputTokensPerSecPerGpu;
  const performanceCurveRows: InferenceXPerformanceCurvePoint[] = performanceCurves?.curves.flatMap(frontierFor)
    .sort((a, b) => a.interactivityTokPerSecPerUser - b.interactivityTokPerSecPerUser) ?? [];
  const cacheCurveRows = useMemo(() => {
    const anchor = selectedCache ?? cacheRows[0];
    if (!anchor) return [];
    const matching = cacheRows.filter((x) => x.hardware === anchor.hardware
      && x.framework === anchor.framework
      && x.precision === anchor.precision
      && x.disaggregated === anchor.disaggregated
      && x.offloadMode === anchor.offloadMode
      && x.concurrency != null);
    const byConcurrency = new Map<number, InferenceXCacheBenchmark>();
    for (const point of matching) if (!byConcurrency.has(point.concurrency!)) byConcurrency.set(point.concurrency!, point);
    return [...byConcurrency.values()].sort((a, b) => a.concurrency! - b.concurrency!);
  }, [cacheRows, selectedCache]);
  const applyCache = () => {
    if (!selectedCache || readOnly) return;
    if (!setW((w) => {
      if (!w.inference) return;
      w.inference.prefixCacheTrace = {
        benchmarkId: selectedCache.benchmarkId,
        source: selectedCache.source,
        sourceUrl: selectedCache.sourceUrl,
        accelerator: selectedCache.accelerator,
        framework: selectedCache.framework,
        precision: selectedCache.precision,
        concurrency: selectedCache.concurrency,
        offloadMode: selectedCache.offloadMode,
        gpuHitRate: selectedCache.gpuHitRate,
        cpuHitRate: selectedCache.cpuHitRate,
        externalHitRate: selectedCache.externalHitRate,
        theoreticalHitRate: selectedCache.theoreticalHitRate,
        outputTokensPerSecPerGpu: selectedCache.outputTokensPerSecPerGpu,
        measuredAt: selectedCache.measuredAt,
      };
    })) return;
    notify(t('workload.cache.applied'), 'ok');
  };
  const clearCache = () => {
    if(!setW((w) => { if (w.inference) delete w.inference.prefixCacheTrace; }))return;
    notify(t('workload.cache.cleared'), 'info');
  };

  const libraryVersion = useApp((s) => s.libraryVersion);
  const catalogExtensions = useApp((s) => s.project.catalogExtensions);
  const accOptions = useMemo(() => {
    const racks = catalogItems().filter((i) => i.category === 'gpu-rack' && (i.compute?.gpus ?? 0) > 0).map((i) => ({ value: i.id, label: i.name }));
    const nodes = NODE_SPECS.filter((n) => n.gpu).map((n) => ({ value: n.id, label: n.name }));
    return [...racks, ...nodes];
  }, [libraryVersion, catalogExtensions]);

  const input: BenchmarkRow | UserMeasurement | undefined = mode === 'row'
    ? row
    : userTps > 0 && userGpus > 0
      ? { tokensPerSec: userTps, gpus: userGpus, acceleratorCatalogId: userAcc, precision: training ? userPrec : undefined, interactivityTokPerSecPerUser: !training && userIntv > 0 ? userIntv : undefined, label: userLabel || undefined }
      : undefined;
  const result = useMemo(() => (input ? calibrateFromBenchmark(wl, input, gpuRack) : undefined), [input, wl, gpuRack]);
  const scaleW = result && training ? scaleWarning(result.sourceGpus, wa?.gpus ?? 0) : undefined;
  const warnings: CalibrationWarning[] = result ? [...result.warnings, ...(scaleW ? [scaleW] : [])] : [];
  const hardBlock = warnings.some((w) => w.severity === 'block' && w.code !== 'kind-mismatch');
  const kindBlock = warnings.some((w) => w.severity === 'block' && w.code === 'kind-mismatch');
  const modelMismatch = !training&&mode==='row'&&!!row&&!!wl.presetId&&row.model!==wl.presetId;
  const value = training ? result?.mfu : result?.tokensPerSecPerGpu;
  const canApply = !readOnly && !!result && value !== undefined && !modelMismatch && !hardBlock && (!kindBlock || override);
  const srcName = acceleratorPeakSource(result?.sourceAcceleratorCatalogId)?.name ?? gpuRack.name;

  const apply = () => {
    if (!result || !input || !canApply) return;
    if (!setW((w) => {
      const rec = calibrationRecord(result, input, scaleW ? [scaleW] : [], locale, wl);
      rec.appliedAt = new Date().toISOString();
      if (kindBlock && override) rec.warnings = [...(rec.warnings ?? []), t('workload.cal.overrideNote')];
      w.calibration = rec;
      if (training && w.training && result.mfu !== undefined) w.training.mfuAssumed = Math.min(1, result.mfu);
    })) return;
    notify(t('workload.cal.appliedToast', { name: wl.name }), 'ok');
    showResults();
  };
  const clear = () => {
    if(!setW((w) => { delete w.calibration; if (w.training) delete w.training.mfuAssumed; }))return;
    notify(t('workload.cal.clearedToast', { name: wl.name }), 'info');
  };

  return (
    <div id="inferencex-calibration" className="workload-calibration wl-form">
      <h3 className="row wrap" style={{ gap: 8 }}>
        {t('workload.cal.title')}
        {wl.calibration ? <span className={`badge ${wa && Number(wa.details?.calibrationApplied ?? 0) === 0 ? 'src-estimate' : 'src-public-spec'}`}>{t(wa && Number(wa.details?.calibrationApplied ?? 0) === 0 ? 'workload.badge.staleCalibration' : 'workload.badge.calibrated')}</span> : <span className="badge src-estimate">{t('workload.badge.uncalibrated')}</span>}
      </h3>
      <p className="workload-run-basis">{t('workload.sim.calibrationScope',{rack:gpuRack.name})}</p>
      {!training && <InferenceXImport t={t} />}

      {wl.calibration && (
        <div className="workload-calibration-current">
          <div className="row wrap" style={{ gap: 8 }}>
            <strong>{t('workload.cal.current')}</strong>
            {wl.calibration.mode === 'training' && wl.calibration.tflopsPerGpu != null && <span>{t('workload.cal.currentTraining', { tflops: fmtInt(wl.calibration.tflopsPerGpu / 1e12), mfu: fmtPct(wl.training?.mfuAssumed, 1) })}</span>}
            {wl.calibration.mode === 'inference' && wl.calibration.tokensPerSecPerGpu != null && <span>{t('workload.cal.currentInference', { tok: fmtInt(wl.calibration.tokensPerSecPerGpu), intv: wl.calibration.interactivityTokPerSecPerUser ?? '–' })}</span>}
            <span className="grow" />
            <button className="btn sm" disabled={readOnly} onClick={clear}>{t('workload.cal.clear')}</button>
          </div>
          <div className="hint" style={{ fontSize: 11.5, marginTop: 4 }}>{t('workload.cal.sourceLabel')}: {wl.calibration.source}</div>
          {wl.calibration.conditions && <div className="hint" style={{ fontSize: 11.5 }}>{wl.calibration.conditions}</div>}
          {wl.calibration.transfer && <div className="hint" style={{ fontSize: 11.5 }}>{t('workload.cal.transferLabel')}: {wl.calibration.transfer}</div>}
          {wl.calibration.warnings?.map((w, i) => <div key={i} className="hint" style={{ fontSize: 11.5 }}><StatusIcon severity="warning" /> {w}</div>)}
          {wa && Number(wa.details?.calibrationApplied ?? 0) === 0 && <div className="hint" style={{ marginTop: 4 }}><StatusIcon severity="warning" /> {t('workload.res.staleCalibration')}</div>}
        </div>
      )}

      <div className="row wrap" style={{ marginBottom: 8 }}>
        <Seg wrap value={mode} options={[{ value: 'row', label: t('workload.cal.modeRow') }, { value: 'user', label: t('workload.cal.modeUser') }]} onChange={value=>{setMode(value);setOverride(false);}} />
      </div>
      <div className="workload-calibration-grid">
        <div className="workload-calibration-source">
          {mode === 'row' ? (
            <>
              <div className="workload-evidence-controls" data-ro-allow>
                {wl.presetId&&<SelectField label={t('workload.sim.filterLabel')} value={scope} options={[{value:'matching',label:t('workload.sim.sameModel')},{value:'all',label:t('workload.sim.allModels')}]} onChange={value=>{setScope(value);setRowId('');setOverride(false);}}/>}
                {inferenceXModel&&!training&&<button className="btn sm" data-ro-allow data-workload-refresh disabled={liveLoading} onClick={loadInferenceX}><Icon name="refresh" size={13} />{liveLoading?t('workload.cal.inferenceXLoading'):t('workload.cal.inferenceXLoad')}</button>}
              </div>
              {liveFetch && <p className="hint" role="status">{t('workload.data.fetched', { date: new Date(liveFetch.at).toLocaleString(locale === 'ko' ? 'ko-KR' : 'en-US'), n: liveFetch.count })}</p>}
              {liveError && <p className="caption"><StatusIcon severity="warning" /> {t('workload.cal.inferenceXError', { error: liveError })}</p>}
              {visibleRows.length ? <DataTable
                maxHeight={300}
                columns={[
                { key: 'm', header: t('workload.sim.evidenceSource'), render: (b: BenchmarkRow) => <><button className="btn ghost sm workload-benchmark-select" data-ro-allow data-workload-benchmark={b.id} aria-label={t('workload.sim.pickBenchmark',{model:findModelPreset(b.model)?.name??b.model,accelerator:b.accelerator})} aria-pressed={rowId===b.id} onClick={()=>{setRowId(b.id);setOverride(false);}}>{findModelPreset(b.model)?.name??b.model}</button><small>{b.suite.replace(' (datacenter, closed)', '').replace('SemiAnalysis InferenceX (formerly InferenceMAX)', 'InferenceX')} · {t(`workload.src.${b.sourceType}`)}</small></> },
                { key: 'y', header: t('workload.cal.col.system'), render: (b) => <>{b.accelerator}{b.accelerators?<small>{fmtInt(b.accelerators)} GPU</small>:null}{sameAccelerator(b)&&<small className="workload-same-accelerator">{t('workload.sim.sameAccelerator')}</small>}</> },
                { key: 'p', header: t('workload.cal.col.perGpu'), num: true, render: (b) => (b.derived?.tflopsPerGpu ? `${fmtInt(b.derived.tflopsPerGpu)} TF/s` : b.derived?.tokensPerSecPerGpu ? `${fmtInt(b.derived.outputTokensPerSecPerGpu ?? b.derived.tokensPerSecPerGpu)} tok/s` : '–') },
                ]}
                rows={visibleRows}
                rowKey={(b) => b.id}
                selectedKeys={row ? [row.id] : []}
              /> : <p className="hint" role="status">{t(scope==='matching'?'workload.sim.noMatchingEvidence':'workload.sim.noEvidence')}</p>}
            </>
          ) : (
            <div className="fields-2">
              <NumberField label={training ? t('workload.cal.userTps') : t('workload.cal.userOutTps')} unit="tok/s" step={1000} min={0} value={userTps} onChange={setUserTps} />
              <NumberField label={t('workload.cal.userGpus')} min={0} value={userGpus} onChange={(v) => setUserGpus(Math.round(v))} />
              <SelectField label={t('workload.cal.userAcc')} value={userAcc} options={accOptions} onChange={setUserAcc} />
              {training
                ? <SelectField label={t('workload.f.precision')} value={userPrec} options={[{ value: 'fp4', label: 'FP4' }, { value: 'fp8', label: 'FP8' }, { value: 'bf16', label: 'BF16' }]} onChange={setUserPrec} />
                : <NumberField label={t('workload.cal.userIntv')} unit="tok/s/user" min={0} value={userIntv} onChange={setUserIntv} />}
              <TextField label={t('workload.cal.userLabel')} value={userLabel} onChange={setUserLabel} />
            </div>
          )}
        </div>
        <div className="workload-calibration-preview" data-workload-calibration-preview>
          <h4>{t('workload.sim.calibrationPreview')}</h4>
          {result ? (
            <>
              {mode==='row'&&row&&<p className="workload-evidence-origin">
                <strong>{row.accelerator}</strong> · {t(`workload.src.${row.sourceType}`)} · {row.round} · <ExternalLink href={row.sourceUrl}>{t('workload.cal.sourceLink')}</ExternalLink>{row.resultId?` · ${row.resultId}`:''}
              </p>}
              <div className="grid-2">
                {training ? (
                  <>
                    <Stat label={t('workload.cal.tflops')} value={result.tflopsPerGpu != null ? `${fmtInt(result.tflopsPerGpu / 1e12)} TFLOP/s` : '–'} delta={result.sourceTokensPerSecPerGpu != null ? t('workload.cal.srcTokens', { tok: fmt1(result.sourceTokensPerSecPerGpu) }) : undefined} />
                    <Stat label={<Term id="mfu">{t('workload.cal.mfu')}</Term>} value={fmtPct(result.mfu, 1)} delta={result.sourcePeakFlops ? t('workload.cal.basis', { prec: (result.sourcePrecision ?? '').toUpperCase(), peak: fmtInt(result.sourcePeakFlops / 1e12), acc: srcName }) : undefined} />
                    <Stat label={t('workload.cal.targetTflops')} value={result.targetTflopsPerGpu != null ? `${fmtInt(result.targetTflopsPerGpu / 1e12)} TFLOP/s` : '–'} delta={t('workload.cal.targetDelta', { rack: gpuRack.name, prec: (wl.training?.precision ?? '').toUpperCase(), factor: fmt2(result.transferFactor) })} />
                    <Stat label={t('workload.cal.sourceType')} value={t(`workload.src.${result.sourceType ?? 'user'}`)} delta={t('workload.cal.derivedNote')} />
                  </>
                ) : (
                  <>
                    <Stat label={<Term id="tokens-per-sec">{t('workload.sim.candidateOutput')}</Term>} value={result.tokensPerSecPerGpu != null ? `${fmtInt(result.tokensPerSecPerGpu)} tok/s` : '–'} delta={gpuRack.name} />
                    <Stat label={t('workload.cal.interactivity')} value={result.interactivityTokPerSecPerUser ? `≤ ${fmt1(result.interactivityTokPerSecPerUser)}` : '–'} delta={t('workload.cal.interactivityDelta', { intv: fmt1(1000 / Math.max(1, wl.inference?.tpotSloMs ?? 1)) })} />
                  </>
                )}
              </div>
              {training&&(locale==='ko'?result.transferKo:result.transferEn)&&<p className="caption">{locale==='ko'?result.transferKo:result.transferEn}</p>}
              {!training&&result.transferFactor!=null&&result.transferFactor!==1&&<p className="caption">{t('workload.sim.bandwidthAdjustment',{factor:fmt2(result.transferFactor)})}</p>}
              {result.conditions && <details className="workload-result-details"><summary>{t('workload.sim.measurementConditions')}</summary><p className="caption">{result.conditions}{row?.task?` · ${row.task}`:''}</p>{row&&/MLPerf/.test(row.suite)&&<p className="caption">{t('workload.mlperf.notice')}</p>}</details>}
              {modelMismatch&&<p className="warn-text" role="status">{t('workload.sim.modelMismatch')}</p>}
              {warnings.length > 0 && (
                <ul className="hint" style={{ margin: '6px 0 0', paddingLeft: 0, listStyle: 'none' }}>
                  {warnings.map((w, i) => (
                    <li key={i} style={{ fontSize: 11.5, marginBottom: 3 }}><StatusIcon severity={w.severity === 'block' ? 'error' : w.severity === 'warn' ? 'warning' : 'info'} /> {locale === 'ko' ? w.ko : w.en}</li>
                  ))}
                </ul>
              )}
              <div className="section-actions" style={{ marginTop: 8, gap: 8 }}>
                {kindBlock && !hardBlock && <Toggle label={t('workload.cal.override')} checked={override} onChange={setOverride} />}
                <button className="btn primary" disabled={!canApply} onClick={apply}><Icon name="check" size={13} />{t('workload.sim.applyCalibration')}</button>
              </div>
            </>
          ) : (
            <p className="hint">{mode === 'row' ? t('workload.sim.pickEvidence') : t('workload.cal.enterMeasurement')}</p>
          )}
        </div>
      </div>
      {!training && predictionReport && (
        <div className="card" style={{ background: 'var(--surface-2)', marginTop: 12 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <h3 style={{ margin: 0 }}>{t('workload.pred.title')}</h3>
            <span className="badge src-estimate">{t('workload.pred.derived')}</span>
          </div>
          <p className="hint">{t('workload.pred.intro')}</p>
          <p className="caption">{t('workload.pred.target', {
            model: predictionReport.model,
            precision: predictionReport.precision.toUpperCase(),
            mode: t(`workload.pred.mode.${predictionReport.servingMode}`),
            isl: fmtInt(predictionReport.target.isl),
            osl: fmtInt(predictionReport.target.osl),
            intv: fmt1(predictionReport.target.interactivityTokPerSecPerUser),
            tp: predictionReport.target.tp,
            ep: predictionReport.target.ep,
          })}</p>
          {predictionReport.target.accelerators ? <p className="caption">{t('workload.pred.clusterScale', { n: fmtInt(predictionReport.target.accelerators) })}</p> : null}
          <DataTable
            maxHeight={280}
            columns={[
              { key: 'g', header: t('workload.pred.col.gpu'), render: (prediction: InferenceXHardwarePrediction) => <span style={{ fontWeight: prediction.placedHardware ? 700 : undefined }}>{prediction.accelerator}{prediction.placedHardware ? ` · ${t('workload.pred.placed')}` : ''}</span> },
              { key: 'p', header: t('workload.pred.col.predicted'), num: true, render: (prediction) => prediction.predictedOutputTokensPerSecPerGpu == null ? '–' : `${fmtInt(prediction.predictedOutputTokensPerSecPerGpu)} tok/s/GPU` },
              { key: 'r', header: t('workload.pred.col.band'), num: true, render: (prediction) => prediction.lowerOutputTokensPerSecPerGpu == null || prediction.upperOutputTokensPerSecPerGpu == null ? '–' : `${fmtInt(prediction.lowerOutputTokensPerSecPerGpu)}–${fmtInt(prediction.upperOutputTokensPerSecPerGpu)}` },
              { key: 'e', header: t('workload.pred.col.evidence'), num: true, render: (prediction) => t('workload.pred.evidenceCount', { groups: prediction.conditionGroups, rows: prediction.measuredRows }) },
              { key: 'v', header: t('workload.pred.col.validation'), num: true, render: (prediction) => prediction.validationMedianAbsolutePercentageError == null ? t('workload.pred.noValidation') : t('workload.pred.validationValue', { median: fmtPct(prediction.validationMedianAbsolutePercentageError, 1), p90: fmtPct(prediction.validationP90AbsolutePercentageError, 1), n: prediction.validationCases }) },
              { key: 'q', header: t('workload.pred.col.coverage'), render: (prediction) => <span className={`badge ${prediction.quality === 'measured-near' || prediction.quality === 'interpolated' ? 'src-public-spec' : 'src-estimate'}`}>{t(`workload.pred.quality.${prediction.quality}`)}</span> },
            ]}
            rows={predictionReport.predictions}
            rowKey={(prediction) => prediction.hardware}
          />
          {performanceCurves && (
            <div id="inferencex-performance" className="card" style={{ background: 'var(--surface-1)', marginTop: 12, scrollMarginTop: 72 }}>
              <div className="row wrap" style={{ gap: 8 }}>
                <h4 style={{ margin: 0 }}>{t('workload.curve.title')}</h4>
                <span className="badge src-public-spec">{t('workload.curve.measured')}</span>
                <span className="grow" />
                <span data-ro-allow><Seg
                  value={performanceCurveMetric}
                  options={[
                    { value: 'cluster', label: t('workload.curve.metric.cluster') },
                    { value: 'efficiency', label: t('workload.curve.metric.efficiency') },
                    { value: 'per-gpu', label: t('workload.curve.metric.perGpu') },
                  ]}
                  onChange={setPerformanceCurveMetric}
                /></span>
              </div>
              <p className="hint">{t('workload.curve.intro')}</p>
              <p className="caption">{t('workload.curve.sweepAxes', {
                ptp: performanceCurves.sweepAxes.prefillTp.join('/'), pep: performanceCurves.sweepAxes.prefillEp.join('/'),
                pdpa: performanceCurves.sweepAxes.prefillDpAttention.map((value) => t(value ? 'workload.curve.on' : 'workload.curve.off')).join('/'),
                pw: performanceCurves.sweepAxes.prefillWorkers.join('/') || '–', ppool: performanceCurves.sweepAxes.prefillGpuCounts.join('/') || '–',
                dtp: performanceCurves.sweepAxes.decodeTp.join('/'), dep: performanceCurves.sweepAxes.decodeEp.join('/'),
                ddpa: performanceCurves.sweepAxes.decodeDpAttention.map((value) => t(value ? 'workload.curve.on' : 'workload.curve.off')).join('/'),
                dw: performanceCurves.sweepAxes.decodeWorkers.join('/') || '–', dpool: performanceCurves.sweepAxes.decodeGpuCounts.join('/') || '–',
                conc: performanceCurves.sweepAxes.concurrency.length, spec: performanceCurves.sweepAxes.specMethods.join('/'),
              })}</p>
              {performanceCurves.targetAccelerators ? <p className="caption">{t('workload.curve.clusterProjection', { gpus: fmtInt(performanceCurves.targetAccelerators) })}</p> : null}
              <div className="row wrap" style={{ gap: 6, marginBottom: 8 }}>
                {performanceCurves.curves.map((curve) => (
                  <span key={curve.servingMode} className="badge">
                    {t(`workload.pred.mode.${curve.servingMode}`)} · ISL {fmtInt(curve.isl)} / OSL {fmtInt(curve.osl)} · {curve.exactTargetShape ? t('workload.curve.exact') : t('workload.curve.nearest')}
                  </span>
                ))}
              </div>
              {performanceCurves.curves.length > 1 && !performanceCurves.directlyComparable && (
                <p className="caption"><StatusIcon severity="warning" /> {t('workload.curve.shapeWarning')}</p>
              )}
              {performanceCurves.curves.length === 1 && (
                <p className="caption"><StatusIcon severity="info" /> {t('workload.curve.singleMode')}</p>
              )}
              {performanceCurves.curves.length > 1 && (
                <p className="caption"><StatusIcon severity="info" /> {t('workload.curve.modeCaveat')}</p>
              )}
              {performanceCurveMetric === 'efficiency' && performanceCurves.curves.some((curve) => curve.efficiencyFrontier.length === 0) && (
                <p className="caption"><StatusIcon severity="info" /> {t('workload.curve.partialPower', {
                  modes: performanceCurves.curves.filter((curve) => curve.efficiencyFrontier.length === 0).map((curve) => t(`workload.pred.mode.${curve.servingMode}`)).join(', '),
                })}</p>
              )}
              {performanceCurveRows.length > 0 ? (
                <LineChart
                  title={performanceCurveMetric === 'cluster' ? t('workload.curve.chartCluster') : performanceCurveMetric === 'efficiency' ? t('workload.curve.chartEfficiency') : t('workload.curve.chartPerGpu')}
                  series={performanceCurves.curves.map((curve) => ({
                    key: curve.servingMode,
                    name: t(`workload.pred.mode.${curve.servingMode}`),
                    color: curve.servingMode === 'aggregated' ? 'var(--series-1)' : 'var(--series-3)',
                    points: frontierFor(curve).map((point) => ({
                      x: point.interactivityTokPerSecPerUser,
                      y: performanceValue(point),
                    })),
                  })).filter((series) => series.points.length > 0)}
                  height={280}
                  xFormat={(value) => t('workload.curve.xValue', { n: fmt1(value) })}
                  yFormat={(value) => performanceCurveMetric === 'cluster' ? `${fmtInt(value)} tok/s` : performanceCurveMetric === 'efficiency' ? fmtTokensPerMW(value) : `${fmtInt(value)} tok/s/GPU`}
                  yMin={0}
                  xRefLines={[{ x: 1000 / Math.max(1, wl.inference?.tpotSloMs ?? 1), label: t('workload.curve.targetSlo') }]}
                  showPoints
                />
              ) : (
                <Empty>{t(performanceCurveMetric === 'cluster' ? 'workload.curve.noFeasible' : 'workload.curve.noPower')}</Empty>
              )}
              {performanceCurveRows.length > 0 && (
                <details style={{ marginTop: 10 }}>
                  <summary className="secondary" style={{ cursor: 'pointer' }}>{t('workload.curve.pointsTitle', { n: performanceCurveRows.length })}</summary>
                  <p className="caption">{t('workload.curve.pointsIntro')}</p>
                  <DataTable
                    maxHeight={300}
                    columns={[
                      { key: 'm', header: t('workload.curve.col.mode'), render: (point: InferenceXPerformanceCurvePoint) => t(`workload.pred.mode.${point.servingMode}`) },
                      { key: 'i', header: t('workload.curve.col.interactivity'), num: true, render: (point) => `${fmt1(point.interactivityTokPerSecPerUser)} tok/s/user` },
                      { key: 'v', header: performanceCurveMetric === 'cluster' ? t('workload.curve.col.cluster') : performanceCurveMetric === 'efficiency' ? t('workload.curve.col.efficiency') : t('workload.curve.col.perGpu'), num: true, render: (point) => performanceCurveMetric === 'cluster' ? `${fmtInt(point.projectedClusterOutputTokensPerSec)} tok/s` : performanceCurveMetric === 'efficiency' && point.outputTokensPerSecPerMW != null ? fmtTokensPerMW(point.outputTokensPerSecPerMW) : `${fmtInt(point.outputTokensPerSecPerGpu)} tok/s/GPU` },
                      { key: 'd', header: t('workload.curve.col.decodePerGpu'), num: true, render: (point) => `${fmtInt(point.decodeOutputTokensPerSecPerGpu)} tok/s` },
                      { key: 's', header: 'ISL / OSL', render: (point) => `${fmtInt(point.isl)} / ${fmtInt(point.osl)}` },
                      { key: 't', header: t('workload.curve.col.topology'), render: (point) => point.servingMode === 'disaggregated'
                        ? `P TP${point.prefillTp}/EP${point.prefillEp}/W${point.prefillWorkers}${point.prefillDpAttention ? '/DPA' : ''} (${point.prefillGpus || '–'}G) · D TP${point.decodeTp}/EP${point.decodeEp}/W${point.decodeWorkers}${point.decodeDpAttention ? '/DPA' : ''} (${point.decodeGpus || '–'}G)`
                        : `TP${point.decodeTp}/EP${point.decodeEp} · ${Math.max(point.prefillGpus, point.decodeGpus) || '–'} GPU` },
                      { key: 'a', header: t('workload.curve.col.placement'), render: (point) => t('workload.curve.placement', { unit: point.deploymentGpus, copies: point.deploymentCopies, used: point.placedGpus, idle: point.idleGpus }) },
                      { key: 'c', header: t('workload.curve.col.concurrency'), num: true, render: (point) => point.concurrency ?? '–' },
                      { key: 'f', header: t('workload.curve.col.framework'), render: (point) => `${point.framework}${point.specMethod ? ` · ${point.specMethod}` : ''}` },
                      { key: 'p', header: t('workload.curve.col.power'), num: true, render: (point) => point.powerWPerGpu == null ? '–' : `${fmtInt(point.powerWPerGpu)} W/GPU` },
                      { key: 'r', header: t('workload.curve.col.source'), render: (point) => <ExternalLink href={point.sourceUrl}>{point.repetitions > 1 ? t('workload.curve.runs', { n: point.repetitions }) : t('workload.curve.run')}</ExternalLink> },
                    ]}
                    rows={performanceCurveRows}
                    rowKey={(point) => `${point.servingMode}-${point.id}`}
                  />
                </details>
              )}
              <p className="caption" style={{ marginBottom: 0 }}>{t('workload.curve.caveat')}</p>
            </div>
          )}
          {placedPrediction?.holdout.length ? (
            <details style={{ marginTop: 10 }}>
              <summary className="secondary" style={{ cursor: 'pointer' }}>{t('workload.pred.holdoutTitle', { n: placedPrediction.holdout.length })}</summary>
              <p className="caption">{t('workload.pred.holdoutIntro')}</p>
              <DataTable
                maxHeight={260}
                columns={[
                  { key: 'c', header: t('workload.pred.col.condition'), render: (validation: typeof placedPrediction.holdout[number]) => `${validation.framework} · ISL ${fmtInt(validation.isl)} / OSL ${fmtInt(validation.osl)}${validation.interactivityTokPerSecPerUser ? ` · ${fmt1(validation.interactivityTokPerSecPerUser)} tok/s/user` : ''}` },
                  { key: 'm', header: t('workload.pred.col.measured'), num: true, render: (validation) => fmtInt(validation.measuredOutputTokensPerSecPerGpu) },
                  { key: 'p', header: t('workload.pred.col.heldoutPredicted'), num: true, render: (validation) => fmtInt(validation.predictedOutputTokensPerSecPerGpu) },
                  { key: 'e', header: t('workload.pred.col.error'), num: true, render: (validation) => fmtPct(validation.absolutePercentageError, 1) },
                ]}
                rows={placedPrediction.holdout}
                rowKey={(validation) => validation.conditionKey}
              />
            </details>
          ) : null}
          <p className="caption" style={{ marginBottom: 0 }}>
            <strong>{t('workload.pred.creditLabel')}:</strong> {t('workload.pred.credit')} · <ExternalLink href="https://inferencex.semianalysis.com/">{t('workload.pred.dashboard')}</ExternalLink> · <ExternalLink href="https://github.com/SemiAnalysisAI/InferenceX">{t('workload.pred.repository')}</ExternalLink><br />
            {t('workload.pred.method')}
          </p>
        </div>
      )}
      {!training && wl.inference && (
        <div className="card" style={{ background: 'var(--surface-2)', marginTop: 12 }}>
          <div className="row wrap" style={{ gap: 8 }}>
            <h3 style={{ margin: 0 }}>{t('workload.cache.title')}</h3>
            {wl.inference.prefixCacheTrace && <span className="badge src-public-spec">{t('workload.cache.appliedBadge')}</span>}
            <span className="grow" />
            {wl.inference.prefixCacheTrace && <button className="btn sm" onClick={clearCache}>{t('workload.cache.clear')}</button>}
          </div>
          <p className="hint">{t('workload.cache.intro')}</p>
          {wl.inference.prefixCacheTrace && (
            <p className="caption">
              <strong>{wl.inference.prefixCacheTrace.source}</strong> · {wl.inference.prefixCacheTrace.accelerator} · {t('workload.cache.concurrency', { n: wl.inference.prefixCacheTrace.concurrency ?? '–' })} · {t('workload.cache.rates', {
                gpu: fmtPct(wl.inference.prefixCacheTrace.gpuHitRate, 1),
                remote: fmtPct(Math.max(wl.inference.prefixCacheTrace.cpuHitRate ?? 0, wl.inference.prefixCacheTrace.externalHitRate ?? 0), 1),
              })}
            </p>
          )}
          <div className="row wrap" style={{ gap: 8, marginBottom: 8 }}>
            <button className="btn sm" data-ro-allow disabled={!inferenceXModel || cacheLoading} onClick={loadInferenceXCache}><Icon name="refresh" size={13} />{cacheLoading ? t('workload.cache.loading') : t('workload.cache.load')}</button>
            <span className="hint">{inferenceXModel ? t('workload.cache.hint', { model: inferenceXModel }) : t('workload.cal.inferenceXUnsupported')}</span>
          </div>
          {cacheError && <p className="caption"><StatusIcon severity="warning" /> {t('workload.cal.inferenceXError', { error: cacheError })}</p>}
          {cacheRows.length > 0 && (
            <>
              <AgenticPdComparison rows={cacheRows} rack={gpuRack} allocatedGpus={wa?.gpus}/>
              <DataTable
                maxHeight={260}
                columns={[
                  { key: 'a', header: t('workload.cal.col.system'), render: (r: InferenceXCacheBenchmark) => <span title={`${r.framework ?? ''} ${r.precision ?? ''}`}>{r.accelerator}</span> },
                  { key: 'c', header: t('workload.cache.col.concurrency'), num: true, render: (r) => r.concurrency ?? '–' },
                  { key: 'g', header: t('workload.cache.col.gpu'), num: true, render: (r) => fmtPct(r.gpuHitRate, 1) },
                  { key: 'h', header: t('workload.cache.col.host'), num: true, render: (r) => fmtPct(Math.max(r.cpuHitRate ?? 0, r.externalHitRate ?? 0), 1) },
                  { key: 't', header: t('workload.cache.col.theoretical'), num: true, render: (r) => r.theoreticalHitRate == null ? '–' : fmtPct(r.theoreticalHitRate, 1) },
                  { key: 'o', header: t('workload.cache.col.output'), num: true, render: (r) => r.outputTokensPerSecPerGpu == null ? '–' : fmtInt(r.outputTokensPerSecPerGpu) },
                ]}
                rows={cacheRows}
                rowKey={(r) => r.benchmarkId}
                selectedKeys={selectedCache ? [selectedCache.benchmarkId] : []}
                onRowClick={(r) => setCacheRowId(r.benchmarkId)}
              />
              {cacheCurveRows.length > 1 && (
                <div className="grid-2" style={{ marginTop: 10 }}>
                  <LineChart
                    title={t('workload.cache.hitCurve')}
                    series={[
                      { key: 'gpu', name: t('workload.cache.col.gpu'), points: cacheCurveRows.map((r) => ({ x: r.concurrency!, y: r.gpuHitRate * 100 })) },
                      { key: 'effective', name: t('workload.cache.effectiveHit'), points: cacheCurveRows.map((r) => ({ x: r.concurrency!, y: Math.min(1, r.gpuHitRate + Math.max(r.cpuHitRate ?? 0, r.externalHitRate ?? 0)) * 100 })) },
                    ]}
                    height={210}
                    xFormat={(v) => t('workload.cache.usersAxis', { n: fmtInt(v) })}
                    yFormat={(v) => `${fmt1(v)}%`}
                    yMin={0}
                    yMax={100}
                  />
                  {cacheCurveRows.some((r) => r.outputTokensPerSecPerGpu != null) && (
                    <LineChart
                      title={t('workload.cache.outputCurve')}
                      series={[{ key: 'output', name: t('workload.cache.col.output'), points: cacheCurveRows.filter((r) => r.outputTokensPerSecPerGpu != null).map((r) => ({ x: r.concurrency!, y: r.outputTokensPerSecPerGpu! })) }]}
                      height={210}
                      xFormat={(v) => t('workload.cache.usersAxis', { n: fmtInt(v) })}
                      yFormat={(v) => `${fmtInt(v)} tok/s/GPU`}
                      yMin={0}
                    />
                  )}
                </div>
              )}
              {selectedCache && (
                <div className="section-actions" style={{ gap: 8, marginTop: 8 }}>
                  <span className="caption">{selectedCache.framework ?? '–'} · {selectedCache.precision ?? '–'} · {selectedCache.disaggregated ? t('workload.serving.disaggregated') : t('workload.serving.aggregated')}{selectedCache.offloadMode ? ` · offload ${selectedCache.offloadMode}` : ''} · <ExternalLink href={selectedCache.sourceUrl ?? ''}>{t('workload.cal.sourceLink')}</ExternalLink></span>
                    <button className="btn primary" onClick={applyCache}><Icon name="check" size={13} />{t('workload.cache.apply')}</button>
                </div>
              )}
            </>
          )}
          <p className="caption" style={{ marginBottom: 0 }}>{t('workload.cache.caveat')}</p>
        </div>
      )}
    </div>
  );
}
