import { OBSERVATION_UNITS, type InfrastructureObservation, type OperationsInventory, type ObservationMetric } from './assets.ts';

/** User-defined review limits, not manufacturer safety or control setpoints. */
export interface MonitoringRule {
  assetId: string;
  metric: ObservationMetric;
  min?: number;
  max?: number;
  staleAfterMin: number;
}
export function validateMonitoringRule(rule: MonitoringRule, inventory: OperationsInventory): void {
  if (!rule || !inventory.assets.some(a => a.id === rule.assetId) || !Object.hasOwn(OBSERVATION_UNITS,rule.metric)
    || !Number.isFinite(rule.staleAfterMin) || rule.staleAfterMin < .1 || rule.staleAfterMin > 10080
    || [rule.min, rule.max].some(v => v !== undefined && !Number.isFinite(v))
    || (rule.min !== undefined && rule.max !== undefined && rule.min > rule.max)
    || (rule.metric.endsWith('Pct') && [rule.min, rule.max].some(v => v !== undefined && (v < 0 || v > 100)))
    || (rule.metric !== 'temperatureC' && [rule.min, rule.max].some(v => v !== undefined && v < 0))) throw new Error('monitoring-rule');
}
export function assessObservation(observation: InfrastructureObservation | undefined, rule: MonitoringRule | undefined, nowMs = Date.now()) {
  if (!observation) return { freshness: 'missing' as const, condition: 'missing' as const, ageMin: null };
  if (rule && (rule.assetId !== observation.assetId || rule.metric !== observation.metric)) rule = undefined;
  const ageMin = (nowMs - Date.parse(observation.observedAt)) / 60000;
  const freshness = !Number.isFinite(ageMin) || ageMin < -1 ? 'future' as const : ageMin > (rule?.staleAfterMin ?? 15) ? 'stale' as const : 'fresh' as const;
  const condition = rule?.min !== undefined && observation.value < rule.min ? 'below' as const : rule?.max !== undefined && observation.value > rule.max ? 'above' as const
    : rule?.min !== undefined || rule?.max !== undefined ? 'within' as const : 'unconfigured' as const;
  return { freshness, condition, ageMin };
}

/** Explicit synthetic input for demonstrations. It is never ingested or treated as a real meter automatically. */
export function createSyntheticObservations(inventory: OperationsInventory, at = new Date().toISOString()): InfrastructureObservation[] {
  const anchor = Math.floor(Date.parse(at) / 60000) * 60000;
  if (!Number.isFinite(anchor)) throw new Error('observation-time');
  const choices = [
    { asset: inventory.assets.find(a => a.category === 'ups'), metric: 'temperatureC' as const, stale: false, value: (i: number) => 31 + i * 1.1 },
    { asset: inventory.assets.find(a => a.category === 'battery'), metric: 'socPct' as const, stale: false, value: (i: number) => 86 - i * 3.2 },
    { asset: inventory.assets.find(a => a.category === 'mech' && a.refId === 'mech') ?? inventory.assets.find(a => a.category === 'mech'), metric: 'temperatureC' as const, stale: true, value: (i: number) => 32 + Math.sin(i / 2) * 1.5 },
  ];
  return choices.flatMap(c => !c.asset ? [] : Array.from({ length: 13 }, (_, i) => {
    const observedAt = new Date(anchor - (c.stale ? 120 : 0) * 60000 - (12 - i) * 5 * 60000).toISOString();
    return { id: `synthetic:${c.asset!.id}:${c.metric}:${observedAt}`, assetId: c.asset!.id, metric: c.metric, value: Math.round(c.value(i) * 10) / 10,
      unit: c.metric === 'socPct' ? '%' : '°C', observedAt, source: 'AIDC synthetic showcase', dataKind: 'synthetic' as const };
  }));
}
