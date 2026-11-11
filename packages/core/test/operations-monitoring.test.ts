import { describe, expect, it } from 'vitest';
import { assessObservation, createSyntheticObservations, validateMonitoringRule, validateObservations, validateObservationHistory, type InfrastructureObservation, type MonitoringRule, type OperationsInventory } from '../src/index.ts';
const at = '2026-11-05T03:00:00Z', now = Date.parse(at);
const inventory: OperationsInventory = { schema: 'aidc.assets/1', assets: [
  { id: 'power:ups-1', name: 'UPS group', kind: 'power-element', category: 'ups' },
  { id: 'power:batt-1', name: 'UPS battery', kind: 'power-element', category: 'battery' },
  { id: 'power:mech', name: 'Cooling plant', kind: 'power-element', category: 'mech', refId: 'mech' },
], relationships: [] };
const o: InfrastructureObservation = { id: 'obs', assetId: inventory.assets[0].id, metric: 'temperatureC', value: 35, unit: '°C', observedAt: at, source: 'file' };
const rule: MonitoringRule = { assetId: o.assetId, metric: o.metric, max: 40, staleAfterMin: 15 };
describe('observation interpretation without fake health claims', () => {
  it('keeps freshness separate from user ranges, including missing, old and future measurements', () => {
    expect(assessObservation(undefined, rule, now)).toMatchObject({ freshness: 'missing', condition: 'missing' });
    expect(assessObservation(o, undefined, now)).toMatchObject({ freshness: 'fresh', condition: 'unconfigured' });
    expect(assessObservation(o, rule, now + 15 * 60000)).toMatchObject({ freshness: 'fresh', condition: 'within' });
    expect(assessObservation({ ...o, value: 41 }, rule, now + 16 * 60000)).toMatchObject({ freshness: 'stale', condition: 'above' });
    expect(assessObservation(o, rule, now - 2 * 60000).freshness).toBe('future');
    expect(() => validateMonitoringRule({ ...rule, min: 50 }, inventory)).toThrow();
    expect(() => validateMonitoringRule({ ...rule, staleAfterMin: Infinity }, inventory)).toThrow();
  });
  it('labels synthetic samples explicitly and produces separate, deterministic scenarios for range and age review', () => {
    const samples = createSyntheticObservations(inventory, at);
    expect(samples).toHaveLength(39); expect(createSyntheticObservations(inventory, at)).toEqual(samples);
    expect(validateObservations(samples, inventory).every(s => s.dataKind === 'synthetic')).toBe(true);
    expect(assessObservation(samples[12], rule, now)).toMatchObject({ freshness: 'fresh', condition: 'above' });
    expect(assessObservation(samples[38], undefined, now).freshness).toBe('stale');
    expect(validateObservations([o], inventory)[0].dataKind).toBe('unspecified');
    expect(() => validateObservations([{ ...o, dataKind: 'verified' }], inventory)).toThrow();
    expect(() => validateObservations([{ ...o, metric: '__proto__' }], inventory)).toThrow();
  });
  it('bounds and normalizes history requests and forbids mixing data kinds or using prototype keys', () => {
    const q = { assetId: o.assetId, metric: o.metric, from: '2026-11-05T11:00:00+09:00', to: at };
    expect(validateObservationHistory(q)).toMatchObject({ from: '2026-11-05T02:00:00.000Z', limit: 500, dataKind: 'unspecified' });
    for (const bad of [{ ...q, limit: 2001 }, { ...q, from: 'invalid' }, { ...q, from: '2026-11-06T00:00:00Z' }, { ...q, metric: 'constructor' }, { ...q, dataKind: 'any' }]) expect(() => validateObservationHistory(bad)).toThrow();
  });
});

it('validates imported memory and traffic readings and their review limits',()=>{
 for(const [metric,unit,value] of [['memoryUsedGB','GB',1536],['memoryUtilizationPct','%',82],['rxGbps','Gb/s',402],['txGbps','Gb/s',398]] as const){
  expect(validateObservations([{...o,metric,unit,value}],inventory)[0].value).toBe(value);
  expect(()=>validateMonitoringRule({...rule,metric,min:0,max:value},inventory)).not.toThrow();
  expect(()=>validateObservations([{...o,metric,unit,value:-1}],inventory)).toThrow();
  expect(()=>validateObservations([{...o,metric,unit:'wrong',value}],inventory)).toThrow();
 }
 expect(()=>validateObservations([{...o,metric:'memoryUtilizationPct',unit:'%',value:101}],inventory)).toThrow();
 expect(()=>validateMonitoringRule({...rule,metric:'memoryUtilizationPct',max:101},inventory)).toThrow();
 expect(()=>validateMonitoringRule({...rule,metric:'rxGbps',min:-1},inventory)).toThrow();
});
