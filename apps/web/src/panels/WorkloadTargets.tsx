import type { WorkloadAnalysis, WorkloadBlueprint } from '@aidc/core';
import { fmt2, fmtInt } from '../app/format.ts';
import { useT } from '../i18n/index.ts';
import { StatusLabel } from '../ui/controls.tsx';

type Inference = Pick<NonNullable<WorkloadBlueprint['inference']>, 'requestsPerSec' | 'ttftSloMs' | 'tpotSloMs'>;
type TargetResult = Pick<WorkloadAnalysis, 'servedRequestsPerSec' | 'ttftMs' | 'tpotMs' | 'networkReadiness' | 'inferenceXEvidence'>;

function targetRows(inference: Inference, result: TargetResult) {
  return [
    { id: 'requests', expected: inference.requestsPerSec, actual: result.servedRequestsPerSec, unit: 'req/s', minimum: true },
    { id: 'ttft', expected: inference.ttftSloMs, actual: result.ttftMs, unit: 'ms', minimum: false },
    { id: 'tpot', expected: inference.tpotSloMs, actual: result.tpotMs, unit: 'ms', minimum: false },
  ];
}

function targetStatus(expected: number, actual: number | undefined, minimum: boolean) {
  if (actual == null || !Number.isFinite(actual) || actual < 0 || !Number.isFinite(expected) || expected <= 0) return 'unavailable';
  return (minimum ? actual + 1e-6 >= expected : actual <= expected + 1e-6) ? 'met' : 'missed';
}

export function workloadTargetStatus(inference: Inference, result: TargetResult) {
  const statuses = targetRows(inference, result).map(({ expected, actual, minimum }) => targetStatus(expected, actual, minimum));
  if (result.networkReadiness) return 'unverified';
  if (result.inferenceXEvidence) return 'evidenceUnverified';
  return statuses.includes('missed') ? 'missed' : statuses.includes('unavailable') ? 'unavailable' : 'met';
}

export function WorkloadTargets({ inference, result }: { inference: Inference; result: WorkloadAnalysis }) {
  const t = useT();
  const overall = workloadTargetStatus(inference, result);
  return <>
    <p className="workload-target-verdict"><StatusLabel severity={overall === 'met' ? 'good' : overall === 'missed' || overall === 'unverified' || overall === 'evidenceUnverified' ? 'warning' : 'info'}>{t(`workload.sim.overall.${overall}`)}</StatusLabel></p>
    <table className="data workload-targets" aria-label={t('workload.sim.targets')} data-workload-targets>
      <thead><tr><th scope="col">{t('workload.sim.metric')}</th><th scope="col" className="num">{t('workload.sim.target')}</th><th scope="col" className="num">{t('workload.sim.estimated')}</th><th scope="col">{t('workload.sim.status')}</th></tr></thead>
      <tbody>{targetRows(inference, result).map(({ id, expected, actual, unit, minimum }) => {
        const estimate = targetStatus(expected, actual, minimum);
        const status = result.inferenceXEvidence && !minimum && estimate !== 'unavailable' ? 'latencyEstimate' : estimate;
        const format = (value: number) => Number.isInteger(value) ? fmtInt(value) : fmt2(value);
        return <tr key={id}>
          <th scope="row">{t(`workload.sim.${id}`)}</th>
          <td className="num">{format(expected)} {unit}</td>
          <td className="num">{status !== 'unavailable' && actual != null ? `${format(actual)} ${unit}` : '–'}</td>
          <td><StatusLabel severity={status === 'met' ? 'good' : status === 'missed' ? 'warning' : 'info'}>{t(`workload.sim.${status}`)}</StatusLabel></td>
        </tr>;
      })}</tbody>
    </table>
  </>;
}
