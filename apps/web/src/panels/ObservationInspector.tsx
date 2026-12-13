import { useEffect, useMemo, useRef, useState } from 'react';
import { assessObservation, OBSERVATION_UNITS, validateMonitoringRule, type MonitoringRule, type ObservationHistory, type ObservationMetric, type OperationsAsset, type OperationsInventory, type StoredObservation } from '@aidc/core';
import { api, downloadText } from '../app/api.ts';
import { useApp } from '../store/appStore.ts';
import { useReadOnly } from '../ui/Collab.tsx';
import { useI18n } from '../i18n/index.ts';
import { NumberField } from '../ui/controls.tsx';

export function ObservationInspector({ asset, inventory, metric, observation, dataKind, now, refreshKey }: {
  asset: OperationsAsset; inventory: OperationsInventory; metric: ObservationMetric; observation?: StoredObservation;
  dataKind: 'synthetic' | 'unspecified'; now: number; refreshKey: number;
}) {
  const { t, num, date } = useI18n(), project = useApp(s => s.project), update = useApp(s => s.update), online = useApp(s => s.serverOnline), readOnly = useReadOnly();
  const storedRule = project.monitoringRules?.find(r => r.assetId === asset.id && r.metric === metric);
  const [rule, setRule] = useState<MonitoringRule>(() => storedRule ?? { assetId: asset.id, metric, staleAfterMin: 15 });
  const [dirty, setDirty] = useState(false), [error, setError] = useState(''), [hours, setHours] = useState(24), [history, setHistory] = useState<ObservationHistory | null>(null), [loading, setLoading] = useState(false), [historyError, setHistoryError] = useState('');
  useEffect(() => { setRule(storedRule ?? { assetId: asset.id, metric, staleAfterMin: 15 }); setDirty(false); setError(''); }, [asset.id, metric, storedRule]);
  const parsedEnd = Date.parse(observation?.observedAt ?? '');
  const end = Number.isFinite(parsedEnd) ? new Date(parsedEnd).toISOString() : new Date(now).toISOString(), from = new Date(Date.parse(end) - hours * 3600000).toISOString();
  useEffect(() => {
    let active = true; setHistory(null); setHistoryError('');
    if (!online) { setLoading(false); return; }
    setLoading(true);
    api.operationsHistory(project.id, { assetId: asset.id, metric, from, to: end, limit: 500, dataKind }).then(r => { if (active) setHistory(r); }).catch(() => { if (active) setHistoryError(t('monitor.historyError')); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [project.id, asset.id, metric, dataKind, from, end, online, refreshKey, t]);
  const status = assessObservation(observation, storedRule, now), patch = (value: Partial<MonitoringRule>) => { setRule(r => ({ ...r, ...value })); setDirty(true); setError(''); };
  let valid = true; try { validateMonitoringRule(rule, inventory); } catch { valid = false; }
  return <section className="asset-observation">
    <h3>{t('monitor.observation')}</h3>
    <div className="asset-reading" data-ro-allow><strong>{observation ? `${num(observation.value, 1)} ${observation.unit}` : '—'}</strong><span>{t(`monitor.freshness.${status.freshness}`)} · {t(`monitor.condition.${status.condition}`)}</span></div>
    {observation && <dl className="asset-metadata"><div><dt>{t('operations.observedAt')}</dt><dd>{date(observation.observedAt)}{status.ageMin !== null && status.ageMin >= 0 && ` · ${t('monitor.age', { n: num(status.ageMin) })}`}</dd></div><div><dt>{t('operations.source')}</dt><dd>{observation.source} · {t(`monitor.kind.${observation.dataKind}`)}</dd></div><div><dt>{t('monitor.receivedAt')}</dt><dd>{date(observation.receivedAt)}</dd></div></dl>}
    <details className="asset-rule"><summary>{t('monitor.rule')}</summary><p className="hint">{t('monitor.ruleHint')}</p>
      <fieldset disabled={readOnly}><div className="asset-fields">
        <label className="asset-optional-limit"><input type="checkbox" checked={rule.min !== undefined} onChange={e => patch({ min: e.target.checked ? observation?.value ?? 0 : undefined })} />{t('monitor.minEnabled')}</label>
        {rule.min !== undefined && <NumberField label={t('monitor.min')} unit={OBSERVATION_UNITS[metric]} step={.1} value={rule.min} onChange={min => patch({ min })} />}
        <label className="asset-optional-limit"><input type="checkbox" checked={rule.max !== undefined} onChange={e => patch({ max: e.target.checked ? observation?.value ?? 100 : undefined })} />{t('monitor.maxEnabled')}</label>
        {rule.max !== undefined && <NumberField label={t('monitor.max')} unit={OBSERVATION_UNITS[metric]} step={.1} value={rule.max} onChange={max => patch({ max })} />}
        <NumberField label={t('monitor.staleAfter')} unit="min" value={rule.staleAfterMin} min={.1} max={10080} onChange={staleAfterMin => patch({ staleAfterMin })} />
      </div>{(!valid || error) && <p className="error" role="alert">{error || t('monitor.ruleError')}</p>}
      <div className="row wrap"><button className="btn" disabled={!storedRule} onClick={() => update(p => { p.monitoringRules = p.monitoringRules?.filter(r => r.assetId !== asset.id || r.metric !== metric); })}>{t('monitor.removeRule')}</button><button className="btn primary" disabled={!valid || !dirty} onClick={() => { try { validateMonitoringRule(rule, inventory); update(p => { p.monitoringRules = [...(p.monitoringRules ?? []).filter(r => r.assetId !== asset.id || r.metric !== metric), { ...rule }]; }); setDirty(false); } catch { setError(t('monitor.ruleError')); } }}>{t('monitor.saveRule')}</button></div>
      </fieldset>
    </details>
    <section className="asset-history" data-ro-allow><div className="cable-heading"><h3>{t('monitor.history')}</h3><label>{t('monitor.period')}<select value={hours} onChange={e => setHours(Number(e.target.value))}>{[1, 24, 168].map(h => <option key={h} value={h}>{t('monitor.hours', { n: h })}</option>)}</select></label></div>
      <p className="hint">{t('monitor.historyRange', { from: date(from), to: date(end) })}</p>
      {!online ? <p className="hint">{t('operations.offlineHistory')}</p> : loading ? <p role="status">{t('monitor.loading')}</p> : historyError ? <p role="alert" className="error">{historyError}</p> : !history?.observations.length ? <p className="hint">{t('monitor.noHistory')}</p> : <>
        <ObservationHistoryChart observations={history.observations} metric={metric} rule={storedRule} />
        <p className="hint">{t(history.truncated ? 'monitor.truncated' : 'monitor.historyCount', { n: history.observations.length })}</p>
        <button className="btn sm" onClick={() => downloadText(JSON.stringify({ schema: 'aidc.observations/1', dataKind, observations: history.observations, truncated: history.truncated }, null, 2), 'observation-history.json', 'application/json')}>{t('monitor.exportHistory')}</button>
        <details><summary>{t('monitor.historyTable')}</summary><div className="table-wrap"><table><thead><tr><th>{t('operations.observedAt')}</th><th>{t('operations.value')}</th><th>{t('operations.source')}</th></tr></thead><tbody>{history.observations.map(o => <tr key={o.id}><td>{date(o.observedAt)}</td><td>{num(o.value, 1)} {o.unit}</td><td>{o.source}</td></tr>)}</tbody></table></div></details>
      </>}
    </section>
  </section>;
}

export function ObservationHistoryChart({ observations, metric, rule }: { observations: StoredObservation[]; metric: ObservationMetric; rule?: MonitoringRule }) {
  const { t, num, locale } = useI18n(), root = useRef<HTMLDivElement>(null), [width, setWidth] = useState(600);
  useEffect(() => { if (!root.current) return; const observer = new ResizeObserver(([e]) => setWidth(Math.max(260, e.contentRect.width))); observer.observe(root.current); return () => observer.disconnect(); }, []);
  const model = useMemo(() => {
    const points = observations.map(o => ({ at: Date.parse(o.observedAt), value: o.value })).filter(p => Number.isFinite(p.at) && Number.isFinite(p.value));
    // every timestamp must be finite before it reaches minAt / maxAt (an Invalid Date would throw in toISOString / Intl)
    if (!points.length || points.some(p => !Number.isFinite(p.at))) return null;
    const values = [...points.map(p => p.value), ...[rule?.min, rule?.max].filter((v): v is number => v !== undefined)], low = Math.min(...values), high = Math.max(...values), pad = Math.max(1, (high - low) * .1);
    return { points, low: low - pad, high: high + pad, minAt: points[0].at, maxAt: points.at(-1)!.at };
  }, [observations, rule]);
  if (!model) return null;
  const w = width, h = 200, l = 50, r = 35, top = 20, bottom = 35;
  const x = (at: number) => model.minAt === model.maxAt ? (w + l - r) / 2 : l + (at - model.minAt) / (model.maxAt - model.minAt) * (w - l - r), y = (v: number) => top + (model.high - v) / (model.high - model.low) * (h - top - bottom);
  const time = new Intl.DateTimeFormat(locale === 'ko' ? 'ko-KR' : 'en-US', model.maxAt-model.minAt>=86400000?{month:'numeric',day:'numeric'}:{hour:'2-digit',minute:'2-digit',hour12:false});
  const lines: typeof model.points[] = [];
  for (const p of model.points) { const prev = lines.at(-1)?.at(-1); if (!prev || p.at - prev.at > (rule?.staleAfterMin ?? 15) * 60000) lines.push([p]); else lines.at(-1)!.push(p); }
  return <div className="asset-history-chart" ref={root}><svg viewBox={`0 0 ${w} ${h}`} role="img" aria-label={t('monitor.historyChart')}>
    <text x="4" y="12">{OBSERVATION_UNITS[metric]}</text>
    {[0, .5, 1].map(f => { const v = model.low + f * (model.high - model.low); return <g key={f}><line x1={l} x2={w - r} y1={y(v)} y2={y(v)} stroke="var(--border)" /><text x={l - 8} y={y(v) + 4} textAnchor="end">{num(v, 1)}</text></g>; })}
    {[rule?.min, rule?.max].filter((v): v is number => v !== undefined).map((v, i) => <line key={i} x1={l} x2={w - r} y1={y(v)} y2={y(v)} stroke="var(--serious)" strokeDasharray="5 4"><title>{`${t('monitor.userLimit')}: ${v} ${OBSERVATION_UNITS[metric]}`}</title></line>)}
    {lines.map((line, i) => <polyline key={i} points={line.map(p => `${x(p.at)},${y(p.value)}`).join(' ')} stroke="var(--accent)" fill="none" strokeWidth="2" />)}
    {model.points.map(p => <circle key={p.at} cx={x(p.at)} cy={y(p.value)} r="3" fill="var(--accent)"><title>{`${new Date(p.at).toISOString()} · ${p.value}`}</title></circle>)}
    {(model.minAt === model.maxAt ? [model.minAt] : [model.minAt, (model.minAt + model.maxAt) / 2, model.maxAt]).map(at => <text key={at} x={x(at)} y={h - 8} textAnchor="middle">{time.format(at)}</text>)}
  </svg><p className="hint">{t('monitor.gapHint')}</p></div>;
}
