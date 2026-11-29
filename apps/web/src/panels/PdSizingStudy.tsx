import { useEffect, useRef, useState } from 'react';
import {
  applyWorkloadPatch, inferencePromptTokens, pdSizingPatch, workloadPatchIsNoop,
  type PdSizingCandidate, type PdSizingReport, type Project, type WorkloadBlueprint,
} from '@aidc/core';
import { fmt2, fmtInt, fmtPct } from '../app/format.ts';
import { useT } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { StatusIcon } from '../ui/controls.tsx';
import type { PdSizingStudyResult, WorkloadStudyRequest } from '../workers/workloadStudy.worker.ts';
import './pdSizing.css';

type Study = { status: 'running' | 'error' } | { status: 'complete'; report?: PdSizingReport };
type Translate = ReturnType<typeof useT>;

function SizingOption({ candidate, baseline, title, t, onApply }: {
  candidate: PdSizingCandidate;
  baseline?: PdSizingCandidate;
  title: string;
  t: Translate;
  onApply?: () => void;
}) {
  const counts = { p: fmtInt(candidate.prefillReplicas), d: fmtInt(candidate.decodeReplicas) };
  const shared = candidate.prefillNodes + candidate.decodeNodes - candidate.nodes;
  const showHostSplit = shared > 0 || candidate.prefillNodes !== candidate.prefillReplicas || candidate.decodeNodes !== candidate.decodeReplicas;
  const comparable = baseline?.measuredP99 === candidate.measuredP99 ? baseline : undefined;
  const metrics = [
    { key: 'output', value: fmtInt(candidate.outputTokensPerSec), unit: 'tok/s' },
    { key: 'capacity', value: fmt2(candidate.maxRequestsPerSec), unit: 'req/s' },
    { key: 'ttft', value: fmt2(candidate.ttftMs), unit: 'ms', delta: comparable && candidate.ttftMs - comparable.ttftMs },
    { key: 'tpot', value: fmt2(candidate.tpotMs), unit: 'ms', delta: comparable && candidate.tpotMs - comparable.tpotMs },
  ];
  return <article className="pd-sizing-option">
    <div className="pd-sizing-counts">
      <p className="pd-sizing-option-label">{title}</p>
      <h5>{t('workload.pdSizing.replicas', counts)}</h5>
      <p className="hint">{t('workload.pdSizing.nodes', { nodes: fmtInt(candidate.nodes), gpus: fmtInt(candidate.gpus) })}</p>
      {showHostSplit && <p className="hint">
        {t('workload.pdSizing.nodeSplit', { p: fmtInt(candidate.prefillNodes), d: fmtInt(candidate.decodeNodes) })}
        {shared > 0 && ` · ${t('workload.pdSizing.sharedNodes', { n: fmtInt(shared) })}`}
      </p>}
    </div>
    <dl className="pd-sizing-metrics">
      {metrics.map(({ key, value, unit, delta }) => <div key={key}>
        <dt>{t(`workload.pdSizing.metric.${key}`)}</dt>
        <dd>{value} <small>{unit}</small></dd>
        {delta != null && Math.abs(delta) >= 0.005 && <dd className={delta < 0 ? 'pd-sizing-improved' : 'hint'}>
          {delta < 0 ? '−' : '+'}{fmt2(Math.abs(delta))} {unit}
        </dd>}
      </div>)}
    </dl>
    <div className="pd-sizing-option-action">
      {onApply && <button className="btn sm" onClick={onApply} aria-label={t('workload.pdSizing.applyNamed', counts)}>
        {t('workload.pdSizing.apply')}
      </button>}
    </div>
    <p className="hint pd-sizing-evidence">
      {t(`workload.pdSizing.basis.${candidate.basis}`)}
      {candidate.measuredP99 && ` · ${t('workload.pdSizing.p99')}`}
      {candidate.evidence && ` · ${t(`workload.pdSizing.evidence.${candidate.evidence}`)}`}
    </p>
  </article>;
}

export function PdSizingStudy({ project, workload, readOnly }: {
  project: Project;
  workload: WorkloadBlueprint;
  readOnly: boolean;
}) {
  const t = useT();
  const benchmarkBaseline = useApp(state => state.benchmarkBaseline);
  const libraryVersion = useApp(state => state.libraryVersion);
  const [study, setStudy] = useState<Study>();
  const running = useRef<Worker | null>(null);
  const section = useRef<HTMLElement>(null);
  const inf = workload.inference;
  const report = study?.status === 'complete' ? study.report : undefined;

  useEffect(() => {
    setStudy(undefined);
    return () => {
      running.current?.terminate();
      running.current = null;
    };
  }, [project, workload, benchmarkBaseline, libraryVersion]);

  useEffect(() => {
    if (report) section.current?.scrollIntoView({ block: 'nearest' });
  }, [report]);

  const matchesInputs = () => {
    const state = useApp.getState();
    return state.project === project && state.benchmarkBaseline === benchmarkBaseline && state.libraryVersion === libraryVersion;
  };

  const run = () => {
    if (running.current || !matchesInputs()) return;
    setStudy({ status: 'running' });
    try {
      const worker = new Worker(new URL('../workers/workloadStudy.worker.ts', import.meta.url), { type: 'module' });
      running.current = worker;
      const finish = ({ report, error }: PdSizingStudyResult) => {
        worker.terminate();
        if (running.current !== worker) return;
        running.current = null;
        if (matchesInputs()) setStudy(error ? { status: 'error' } : { status: 'complete', report });
      };
      worker.onmessage = ({ data }: MessageEvent<PdSizingStudyResult>) => finish(data);
      worker.onerror = event => finish({ error: event.message || 'Worker failed' });
      worker.onmessageerror = () => finish({ error: 'Invalid result' });
      worker.postMessage({ kind: 'pd-sizing', project, workload, library: libraryCache, benchmarkBaseline } satisfies WorkloadStudyRequest);
    } catch {
      running.current?.terminate();
      running.current = null;
      setStudy({ status: 'error' });
    }
  };

  const applyOption = (candidate: PdSizingCandidate) => {
    if (readOnly || !report) return undefined;
    const patch = pdSizingPatch(report, candidate);
    if (workloadPatchIsNoop(project.workloads, patch)) return undefined;
    return () => {
      if (!matchesInputs()) return;
      const { update, notify } = useApp.getState();
      const workloads = applyWorkloadPatch(project.workloads, patch);
      if (!update(draft => { draft.workloads = structuredClone(workloads); })) return;
      notify(t('workload.pdSizing.applied', { p: fmtInt(candidate.prefillReplicas), d: fmtInt(candidate.decodeReplicas) }), 'ok');
    };
  };

  if (!inf) return null;
  const fixedPrefill = inf.prefillParallelism?.dp ?? inf.parallelism?.dp;
  const fixedDecode = inf.decodeParallelism?.dp ?? inf.parallelism?.dp;
  const prompt = inferencePromptTokens(inf);
  return <section ref={section} className="pd-sizing" aria-label={t('workload.pdSizing.title')} data-pd-sizing>
    <div className="pd-sizing-heading">
      <h4>{t('workload.pdSizing.title')}</h4>
      <button className="btn sm" data-ro-allow disabled={study?.status === 'running'} onClick={run}>
        {t(study?.status === 'running' ? 'workload.pdSizing.running' : 'workload.pdSizing.run')}
      </button>
    </div>
    <p className="hint">{t('workload.pdSizing.scope', { hit: fmtPct(prompt.hitRatio) })}</p>
    {fixedPrefill != null && fixedDecode != null && <p className="pd-sizing-fixed" data-pd-sizing-fixed>
      {t('workload.pdSizing.fixed', { p: fmtInt(fixedPrefill), d: fmtInt(fixedDecode) })}
    </p>}
    <div aria-live="polite">
      {study?.status === 'error' && <p className="caption" role="alert"><StatusIcon severity="warning" /> {t('workload.pdSizing.error')}</p>}
      {study?.status === 'complete' && !report && <p className="caption">{t('workload.pdSizing.status.unavailable')}</p>}
      {report && (report.minimum ? <>
        <SizingOption candidate={report.minimum}
          title={t(report.searchLimited ? 'workload.pdSizing.bestEvaluated' : 'workload.pdSizing.minimum')} t={t} onApply={applyOption(report.minimum)} />
        {report.extraNode && <SizingOption candidate={report.extraNode} baseline={report.minimum}
          title={t('workload.pdSizing.extra')} t={t} onApply={applyOption(report.extraNode)} />}
        {!report.extraNode && !report.searchLimited && <p className="caption">{t('workload.pdSizing.noExtra')}</p>}
      </> : !report.searchLimited && <p className="caption" role="status">{t(`workload.pdSizing.status.${report.status}`, { gpus: fmtInt(report.allocatedGpus) })}</p>)}
      {report?.searchLimited && <p className="caption" role="status"><StatusIcon severity="warning" /> {t('workload.pdSizing.searchLimit', { n: fmtInt(report.evaluated) })}</p>}
      {report?.minimum && report.estimatedNodes && <p className="caption">{t('workload.pdSizing.estimatedNodes')}</p>}
    </div>
  </section>;
}
