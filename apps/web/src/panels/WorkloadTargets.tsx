import type { WorkloadAnalysis, WorkloadBlueprint } from '@aidc/core';
import { fmt2, fmtInt } from '../app/format.ts';
import { useT } from '../i18n/index.ts';
import { StatusLabel } from '../ui/controls.tsx';

export function WorkloadTargets({ inference, result }: { inference: NonNullable<WorkloadBlueprint['inference']>; result: WorkloadAnalysis }) {
  const t = useT();
  const rows = [
    { id: 'requests', expected: inference.requestsPerSec, actual: result.servedRequestsPerSec, unit: 'req/s', minimum: true },
    { id: 'ttft', expected: inference.ttftSloMs, actual: result.ttftMs, unit: 'ms', minimum: false },
    { id: 'tpot', expected: inference.tpotSloMs, actual: result.tpotMs, unit: 'ms', minimum: false },
  ];
  return <table className="workload-targets" aria-label={t('workload.sim.targets')} data-workload-targets>
    <thead><tr><th scope="col">{t('workload.sim.metric')}</th><th scope="col">{t('workload.sim.target')}</th><th scope="col">{t('workload.sim.estimated')}</th><th scope="col">{t('workload.sim.status')}</th></tr></thead>
    <tbody>{rows.map(({ id, expected, actual, unit, minimum }) => {
      const usable = actual != null && Number.isFinite(actual);
      const meets = usable && (minimum ? actual + 1e-6 >= expected : actual <= expected + 1e-6);
      const format = (value: number) => Number.isInteger(value) ? fmtInt(value) : fmt2(value);
      return <tr key={id}>
        <th scope="row">{t(`workload.sim.${id}`)}</th>
        <td>{format(expected)} {unit}</td>
        <td>{usable ? `${format(actual)} ${unit}` : '–'}</td>
        <td><StatusLabel severity={usable ? meets ? 'good' : 'warning' : 'info'}>{t(!usable ? 'workload.sim.unavailable' : meets ? 'workload.sim.met' : 'workload.sim.missed')}</StatusLabel></td>
      </tr>;
    })}</tbody>
  </table>;
}
