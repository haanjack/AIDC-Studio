import { useEffect, useRef, useState } from 'react';
import type { Project, TrainingBandwidthRequest, projectTrainingBandwidthStudy } from '@aidc/core';
import { useI18n } from '../i18n/index.ts';
import { libraryCache, useApp } from '../store/appStore.ts';
import { DataTable, NumberField, Section, SelectField, Stat } from '../ui/controls.tsx';
import type { NetworkStudyJob } from '../workers/networkStudy.worker.ts';

type Result = NonNullable<ReturnType<typeof projectTrainingBandwidthStudy>>;

export function TrainingBandwidthStudy({ workloadId }: { workloadId: string }) {
  const project = useApp(state => state.project);
  const libraryVersion = useApp(state => state.libraryVersion);
  const { t, num } = useI18n();
  const [scope, setScope] = useState<TrainingBandwidthRequest['scope']>('port');
  const [referenceGbps, setReferenceGbps] = useState(800);
  const [targetMode, setTargetMode] = useState<'relative' | 'absolute'>('relative');
  const [allowedSlowdownPct, setAllowedSlowdownPct] = useState(5);
  const [targetStepS, setTargetStepS] = useState(8);
  const [exchangeWindowMs, setExchangeWindowMs] = useState(0);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState('');
  const [snapshot, setSnapshot] = useState<{ project: Project; libraryVersion: number; result: Result }>();
  const workerRef = useRef<Worker | undefined>(undefined);

  const reset = () => {
    workerRef.current?.terminate();
    workerRef.current = undefined;
    setNotice('');
    setRunning(false);
    setSnapshot(undefined);
  };
  useEffect(() => () => workerRef.current?.terminate(), []);

  const run = () => {
    reset();
    const request: TrainingBandwidthRequest = {
      scope, referenceGbps, allowedSlowdownPct,
      targetStepS: targetMode === 'absolute' ? targetStepS : undefined,
      exchangeWindowMs: exchangeWindowMs || undefined,
    };
    try {
      const worker = new Worker(new URL('../workers/networkStudy.worker.ts', import.meta.url), { type: 'module' });
      workerRef.current = worker;
      setRunning(true);
      const finish = (reply?: { bandwidth?: Result; error?: string }) => {
        if (workerRef.current !== worker) return;
        worker.terminate();
        workerRef.current = undefined;
        setRunning(false);
        if (project !== useApp.getState().project || libraryVersion !== useApp.getState().libraryVersion) {
          setNotice('network.bandwidth.stale');
        } else if (reply?.bandwidth) {
          setSnapshot({ project, libraryVersion, result: reply.bandwidth });
        } else {
          setNotice(reply && !reply.error ? 'network.bandwidth.unavailable' : 'network.bandwidth.failed');
        }
      };
      worker.onmessage = (event: MessageEvent<{ bandwidth?: Result; error?: string }>) => finish(event.data);
      worker.onerror = () => finish();
      worker.onmessageerror = () => finish();
      worker.postMessage({ project, library: { items: libraryCache.items, cables: libraryCache.cables },
        bandwidth: { workloadId, request } } satisfies NetworkStudyJob);
    } catch {
      reset();
      setNotice('network.bandwidth.failed');
    }
  };
  const result = snapshot?.project === project && snapshot.libraryVersion === libraryVersion ? snapshot.result : undefined;
  const unit = scope === 'port' ? t('network.bandwidth.portUnit') : t('network.bandwidth.serverUnit');
  const value = (n: number | undefined, digits = 2) => n === undefined ? '—' : num(n, digits);
  const lineRate = (rate: number) => rate > 0 && rate < 0.1 ? `<${num(0.1, 1)}` : num(rate, 1);

  return <div data-training-bandwidth data-ro-allow>
    <Section title={t('network.bandwidth.title')}>
      <div className="fields-2">
        <SelectField label={t('network.bandwidth.scope')} value={scope}
          options={(['port', 'server'] as const).map(option => ({ value: option, label: t(`network.bandwidth.${option}`) }))}
          onChange={next => { reset(); setScope(next); }} />
        <NumberField label={t('network.bandwidth.reference')} unit="Gb/s" value={referenceGbps} min={1}
          onChange={next => { reset(); setReferenceGbps(next); }} />
        <SelectField label={t('network.bandwidth.target')} value={targetMode}
          options={(['relative', 'absolute'] as const).map(option => ({ value: option, label: t(`network.bandwidth.${option}`) }))}
          onChange={next => { reset(); setTargetMode(next); }} />
        {targetMode === 'absolute'
          ? <NumberField key="time" label={t('network.bandwidth.targetSeconds')} unit="s" value={targetStepS} min={0.001} step="any"
            onChange={next => { reset(); setTargetStepS(next); }} />
          : <NumberField key="slowdown" label={t('network.bandwidth.slowdown')} unit="%" value={allowedSlowdownPct} min={0} step={0.5}
            onChange={next => { reset(); setAllowedSlowdownPct(next); }} />}
        <NumberField label={t('network.bandwidth.window')} unit="ms" value={exchangeWindowMs} min={0} step="any"
          hint={t('network.bandwidth.windowHint')} onChange={next => { reset(); setExchangeWindowMs(next); }} />
      </div>
      <div className="row wrap">
        <button className="btn primary" disabled={running} onClick={run}>{t(running ? 'network.bandwidth.running' : 'network.bandwidth.run')}</button>
      </div>
      {(notice || (snapshot && !result)) && <p role="status" className="hint">
        {t(notice || 'network.bandwidth.stale')}
      </p>}
      {result && <div data-training-bandwidth-result>
        {result.memory?.fits === false ? <p className="workload-result-warning" role="status">{t('network.bandwidth.memory', {
          needed: num(result.memory.totalGBPerGpu, 1), usable: num(result.memory.usableHbmGB, 1),
        })}</p> : result.requiredGbps === undefined ? <p className="workload-result-warning" role="status">
          {t(result.maxStepS < result.idealStepS ? 'network.bandwidth.unreachable' : 'network.bandwidth.noEstimate', {
            target: num(result.maxStepS, 3), floor: num(result.idealStepS, 3),
          })}
        </p> : !result.usesScaleOut && <p role="status">{t('network.bandwidth.noScaleOut')}</p>}
        {result.usesScaleOut && result.memory?.fits !== false && result.requiredGbps !== undefined && result.stepRateGbps !== undefined && <>
          <div className="workload-result-metrics" role="status">
            <Stat label={t('network.bandwidth.required')} value={`${lineRate(result.requiredGbps)} ${unit}`}
              delta={scope === 'server' ? t('network.bandwidth.serverBasis', {
                rate: lineRate(result.requiredGbps / result.portsPerServer), ports: num(result.portsPerServer),
              }) : undefined} />
            <Stat label={t('network.bandwidth.installed')} value={`${lineRate(result.installedGbps)} ${unit}`}
              delta={t(result.installedMeetsTarget ? 'network.bandwidth.installedOk' : 'network.bandwidth.installedShort')} />
            <Stat label={t('network.bandwidth.minimum')} value={result.minimumGbps === undefined ? '—' : `${lineRate(result.minimumGbps)} ${unit}`}
              delta={result.minimumGbps === undefined ? t('network.bandwidth.noMatch') : undefined} />
          </div>
          <p className="hint">
            {t('network.bandwidth.stepRate', { seconds: num(result.maxStepS, 3), rate: lineRate(result.stepRateGbps), unit })}
            {result.windowRateGbps !== undefined && <> {t('network.bandwidth.windowRate', {
              ms: num(exchangeWindowMs, 3), rate: lineRate(result.windowRateGbps), unit,
            })}</>}
            {exchangeWindowMs > 0 && !result.crossesServer && <> {t('network.bandwidth.local')}</>}
          </p>
        </>}
        <p className="hint">{t('network.bandwidth.basis', {
          tokens: num(result.sequenceTokens), gpus: num(result.activeGpus), tp: result.topology.tp,
          cp: result.topology.cp, pp: result.topology.pp, ep: result.topology.ep, dp: num(result.dataParallelReplicas), batch: num(result.batchTokens),
        })}</p>
        {Math.abs(result.requestedBatchTokens - result.batchTokens) > 0.5 && <p className="hint">{t('network.bandwidth.fullBatch', {
          requested: num(result.requestedBatchTokens), actual: num(result.batchTokens),
        })}</p>}
        {result.networking && <p className="hint">{t('network.bandwidth.wiring')}</p>}
        {result.usesScaleOut && <p>
          {t('network.bandwidth.load', { rate: lineRate(result.reference.rateGbps), unit, total: num(result.reference.scaleOutAveragePortGbps, 1) })}
          {result.crossesServer && <> {t('network.bandwidth.cpLoad', {
            mb: num(result.exchangeGB * 1000, 1), avg: num(result.reference.cpAveragePortGbps, 1),
          })}</>}
        </p>}
        <DataTable rows={result.rows} rowKey={row => String(row.rateGbps)} columns={[
          { key: 'rate', header: unit, num: true, render: row => row.rateGbps === referenceGbps
            ? <strong>{num(row.rateGbps, 1)}</strong> : num(row.rateGbps, 1) },
          { key: 'step', header: t('network.bandwidth.step'), num: true, render: row => value(row.stepS, 3) },
          { key: 'delta', header: t('network.bandwidth.delta'), num: true, render: row =>
            row.rateGbps === referenceGbps ? t('network.bandwidth.baseline') : `${row.stepDeltaPct > 0 ? '+' : ''}${value(row.stepDeltaPct, 1)}%` },
          { key: 'cp', header: t('network.bandwidth.cp'), num: true, render: row => value(row.cpNetworkS, 3) },
          { key: 'dp', header: t('network.bandwidth.dp'), num: true, render: row => value(row.dpNetworkS, 3) },
          { key: 'exchange', header: t('network.bandwidth.exchange'), num: true, render: row => value(row.exchangeMs) },
        ]} />
        <p className="hint">{t('network.bandwidth.method')}</p>
      </div>}
    </Section>
  </div>;
}
