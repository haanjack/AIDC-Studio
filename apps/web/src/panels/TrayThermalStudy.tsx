import { useMemo, useState } from 'react';
import {
  estimateTrayThermals, EXAMPLE_TRAY_THERMAL_ASSUMPTIONS, TRAY_THERMAL_INPUT_BOUNDS,
  type CduRehearsalResult, type TrayThermalAssumptions, type TrayThermalEstimate,
} from '@aidc/core';
import { downloadText } from '../app/api.ts';
import { useI18n } from '../i18n/index.ts';
import { LineChart } from '../ui/charts.tsx';
import { DataTable, NumberField, SelectField, StatusLabel, TextField } from '../ui/controls.tsx';

const inputs: [keyof TrayThermalAssumptions, string?][] = [
  ['weakestFlowPct', '%'], ['gpuBaselineC', '°C'], ['hbmBaselineC', '°C'], ['gpuLimitC', '°C'], ['hbmLimitC', '°C'],
  ['computeSharePct', '%'], ['flowSensitivePct', '%'], ['flowExponent'], ['gpuTimeConstantSec', 's'], ['hbmTimeConstantSec', 's'],
];

export function TrayThermalStudy({ result }: { result: CduRehearsalResult }) {
  const { t, num } = useI18n();
  const [rackId, setRackId] = useState('');
  const [assumptions, setAssumptions] = useState(EXAMPLE_TRAY_THERMAL_ASSUMPTIONS);
  const [measuredByRack, setMeasuredByRack] = useState<Record<string, string>>({});
  const [sweepFlowMin, setSweepFlowMin] = useState(60);
  const [sweepFlowMax, setSweepFlowMax] = useState(100);
  const [sweepTemperatureC, setSweepTemperatureC] = useState(5);
  const [fullWindow, setFullWindow] = useState(false);
  const rack = result.trayThermalRacks.find(item => item.id === rackId)
    ?? result.trayThermalRacks.find(item => item.tag === result.pumpRecovery?.lowestRack.tag)
    ?? result.trayThermalRacks[0];
  const measuredText = rack ? measuredByRack[rack.id] ?? '' : '';
  const measured = useMemo(() => {
    if (!rack || !measuredText.trim()) return undefined;
    const values = measuredText.trim().split(/[\s,]+/).map(Number);
    const total = values.reduce((sum, value) => sum + value, 0);
    return values.length === rack.trayCount && Number.isFinite(total) && total > 0 &&
      values.every(value => Number.isFinite(value) && value >= 0) ? values : null;
  }, [rack, measuredText]);
  const trays = useMemo(() => rack ? estimateTrayThermals(rack, assumptions, measured ?? undefined) : [], [rack, assumptions, measured]);
  const sweep = useMemo(() => {
    if (!rack) return [];
    const flowCases = [...new Set(Array.from({ length: 5 }, (_, i) =>
      sweepFlowMin + (sweepFlowMax - sweepFlowMin) * i / 4))];
    const offsets = [...new Set([-sweepTemperatureC, 0, sweepTemperatureC])];
    return flowCases.flatMap(weakestFlowPct => offsets.map(offset => {
      const gpuBaselineC = assumptions.gpuBaselineC + offset;
      const hbmBaselineC = assumptions.hbmBaselineC + offset;
      const valid = [gpuBaselineC, hbmBaselineC].every(t => t >= 0 && t <= 150);
      const estimate = valid ? estimateTrayThermals(rack, { ...assumptions, weakestFlowPct, gpuBaselineC, hbmBaselineC })[0] : undefined;
      return { weakestFlowPct, gpuBaselineC, hbmBaselineC, estimate };
    }));
  }, [rack, assumptions, sweepFlowMin, sweepFlowMax, sweepTemperatureC]);
  if (!rack || !trays.length) return null;

  const formatTemp = (value: number) => num(value, 1) + ' °C';
  const formatFlow = (value: number) => num(value, 1) + ' L/min';
  const formatTime = (value: number) => t('maintenance.seconds', { n: num(value, 2) });
  const sensor = (estimate: TrayThermalEstimate | undefined, name: 'gpu' | 'hbm', limit: number) => {
    const reading = estimate?.thermal?.[name];
    if (!reading) return <StatusLabel severity="info">{t('maintenance.tray.unavailable')}</StatusLabel>;
    const label = reading.initialC >= limit ? t('maintenance.tray.already')
      : reading.firstLimitSec === null ? t('maintenance.tray.below')
      : t('maintenance.tray.crossing', { time: formatTime(reading.firstLimitSec) });
    return <StatusLabel severity={reading.firstLimitSec === null ? 'good' : 'warning'}>{formatTemp(reading.peakC)} · {label}</StatusLabel>;
  };
  const lowest = trays.reduce((a, b) => a.minimumFlowLpm <= b.minimumFlowLpm ? a : b);
  const chart = lowest.thermal?.points.filter(point => fullWindow || point.second <= 10) ?? [];
  const flow = lowest.flowPoints.filter(point => fullWindow || point.second <= 10);
  const lastFlow = flow.at(-1);
  if (!fullWindow && rack.durationSec > 10 && lastFlow && lastFlow.second < 10) flow.push({ ...lastFlow, second: 10 });

  return <details className="maintenance-racks">
    <summary>{t('maintenance.tray.title')}</summary>
    <div data-tray-thermal-study data-ro-allow>
      <p className="hint">{t('maintenance.tray.assumptions')}</p>
      <div className="maintenance-fields">
        <SelectField label={t('maintenance.tray.rack')} value={rack.id}
          options={result.trayThermalRacks.map(item => ({ value: item.id, label: item.tag }))} onChange={setRackId} />
        {inputs.slice(0, 5).map(([key, unit]) => {
          const [min, max] = TRAY_THERMAL_INPUT_BOUNDS[key];
          return <NumberField key={key} label={t(`maintenance.tray.${key}`)} value={assumptions[key]} min={min} max={max}
            step="any" unit={unit} onChange={value => setAssumptions(previous => ({ ...previous, [key]: value }))} />;
        })}
      </div>
      <details className="maintenance-racks">
        <summary>{t('maintenance.tray.calibration')}</summary>
        <div className="maintenance-fields">
          {inputs.slice(5).map(([key, unit]) => {
            const [min, max] = TRAY_THERMAL_INPUT_BOUNDS[key];
            return <NumberField key={key} label={t(`maintenance.tray.${key}`)} value={assumptions[key]} min={min} max={max}
              step="any" unit={unit} onChange={value => setAssumptions(previous => ({ ...previous, [key]: value }))} />;
          })}
        </div>
        <TextField label={t('maintenance.tray.measuredFlow', { n: num(rack.trayCount) })} value={measuredText}
          hint={measured === null ? <span role="alert">{t('maintenance.tray.invalidMeasured')}</span> : t('maintenance.tray.measuredHint')}
          onChange={value => setMeasuredByRack(previous => ({ ...previous, [rack.id]: value }))} />
      </details>
      <div className="maintenance-charts">
        <LineChart title={t('maintenance.tray.flowTimeline')} xFormat={formatTime} yFormat={formatFlow} step
          refLines={[{ y: lowest.normalFlowLpm, label: t('maintenance.normalFlow') }]}
          actions={rack.durationSec > 10 ? <label className="check"><input type="checkbox" checked={fullWindow} onChange={event => setFullWindow(event.target.checked)} />
            {t('maintenance.tray.fullWindow')}</label> : undefined}
          series={[{ key: 'flow', name: t('maintenance.tray.minimumFlow'), points: flow.map(point => ({ x: point.second, y: point.flowLpm })) }]} />
        {chart.length > 0 ? <LineChart title={t('maintenance.tray.timeline')} xFormat={formatTime} yFormat={formatTemp}
          yMin={Math.floor(Math.min(assumptions.gpuLimitC, assumptions.hbmLimitC, ...chart.flatMap(point => [point.gpuC, point.hbmC])) / 5) * 5}
          refLines={assumptions.gpuLimitC === assumptions.hbmLimitC
            ? [{ y: assumptions.gpuLimitC, label: t('maintenance.tray.commonLimit') }]
            : [{ y: assumptions.gpuLimitC, label: t('maintenance.tray.gpuLimitC') }, { y: assumptions.hbmLimitC, label: t('maintenance.tray.hbmLimitC') }]}
          series={[
            { key: 'gpu', name: t('maintenance.tray.gpu'), points: chart.map(point => ({ x: point.second, y: point.gpuC })) },
            { key: 'hbm', name: t('maintenance.tray.hbm'), points: chart.map(point => ({ x: point.second, y: point.hbmC })) },
          ]} /> : <p className="hint">{t('maintenance.tray.temperatureUnavailable')}</p>}
      </div>
      <details className="maintenance-racks">
        <summary>{t('maintenance.tray.trays', { n: num(trays.length) })}</summary>
        <DataTable rows={trays} rowKey={row => String(row.number)} maxHeight={340} columns={[
          { key: 'tray', header: t('maintenance.tray.branch'), render: row => num(row.number) },
          { key: 'normal', header: t('maintenance.normalFlow'), num: true, render: row => formatFlow(row.normalFlowLpm) },
          { key: 'minimum', header: t('maintenance.tray.minimumFlow'), num: true, render: row => formatFlow(row.minimumFlowLpm) },
          { key: 'gpu', header: t('maintenance.tray.gpu'), render: row => sensor(row, 'gpu', assumptions.gpuLimitC) },
          { key: 'hbm', header: t('maintenance.tray.hbm'), render: row => sensor(row, 'hbm', assumptions.hbmLimitC) },
        ]} />
      </details>
      <h4>{t('maintenance.tray.sweep')}</h4>
      <div className="maintenance-fields">
        <NumberField label={t('maintenance.tray.sweepMin')} value={sweepFlowMin} min={10} max={sweepFlowMax} unit="%" onChange={setSweepFlowMin} />
        <NumberField label={t('maintenance.tray.sweepMax')} value={sweepFlowMax} min={sweepFlowMin} max={100} unit="%" onChange={setSweepFlowMax} />
        <NumberField label={t('maintenance.tray.sweepTemp')} value={sweepTemperatureC} min={0} max={25} unit="°C" onChange={setSweepTemperatureC} />
      </div>
      <DataTable rows={sweep} rowKey={row => `${row.weakestFlowPct}:${row.gpuBaselineC}:${row.hbmBaselineC}`} maxHeight={420} columns={[
        { key: 'flow', header: t('maintenance.tray.weakestFlowPct'), num: true, render: row => num(row.weakestFlowPct, 1) + '%' },
        { key: 'baseline', header: t('maintenance.tray.baselinePair'), render: row => `${formatTemp(row.gpuBaselineC)} / ${formatTemp(row.hbmBaselineC)}` },
        { key: 'gpu', header: t('maintenance.tray.gpu'), render: row => sensor(row.estimate, 'gpu', assumptions.gpuLimitC) },
        { key: 'hbm', header: t('maintenance.tray.hbm'), render: row => sensor(row.estimate, 'hbm', assumptions.hbmLimitC) },
      ]} />
      <p className="hint">{t('maintenance.tray.modelHint')}</p>
      <button className="btn sm" onClick={() => downloadText(JSON.stringify({
        model: 'tray-thermal-sensitivity/1', rehearsal: result.input, rack, assumptions, measuredTrayFlows: measured ?? undefined, trays, sweep,
      }, null, 2), `${rack.tag}-tray-thermal.json`, 'application/json')}>{t('maintenance.export')}</button>
    </div>
  </details>;
}
