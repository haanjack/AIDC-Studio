import { describe, expect, it } from 'vitest';
import {
  createNvidiaReferenceProject, evaluateRackPowerChecks, resultsToIssues, standardsPreset,
  type CatalogItem, type Ctx, type EquipmentInstance, type Placed, type Project, type StandardsPresetId,
} from '../src/index.ts';

/**
 * Nineteen-inch AC racks are the largest remaining hole in standards coverage: of the 29 platforms a
 * template offers, 24 get no power and no rack rows, and 21 of those are AC.
 *
 * This is NOT the vendor-shelf data gap. The DC shelf rules genuinely do not apply to an AC rack —
 * PW-01 / PW-02 / PW-05 judge a DC busbar power shelf, which it does not have by design. What was
 * wrong was saying nothing at all, which reads as "checked and clean". PW-11 says which checks do not
 * apply and why, and cites no standard, because EIA-310 is recorded as a paid standard that was not
 * read and nothing else describes an AC rack's limits.
 */

const BASE = createNvidiaReferenceProject().project;

function mkItem(o: Partial<CatalogItem> & { id: string }): CatalogItem {
  return {
    category: 'gpu-rack', vendor: 'Generic', model: o.id, name: o.id, description: '',
    dims: { w: 0.6, d: 1.2, h: 2.0 }, weightKg: 400, clearance: { front: 1, rear: 1, sides: 0 },
    cost: { capexUSD: 0, installHours: 0, leadTimeWeeks: 0 }, source: 'public-spec', ...o,
  } as CatalogItem;
}

function mkProject(preset: StandardsPresetId): Project {
  const p = structuredClone(BASE);
  p.halls = [p.halls[0]];
  p.standards = { ...standardsPreset(preset), strictness: 'gate', inferred: false };
  p.busways = [];
  p.containments = [];
  p.power.distributionVoltageV = 415;
  p.power.deratingFactor = 1;
  p.power.mechanicalOnUps = true;
  return p;
}

function mkCtx(project: Project, item: CatalogItem): Ctx {
  const hall = project.halls[0];
  const placed: Placed[] = [{
    e: { id: 'eq-0', catalogId: item.id, hallId: hall.id, tag: 'R0', position: { x: 1, y: 1 }, rotationDeg: 0 } as EquipmentInstance,
    item, hall,
  }];
  return { project, placed, unknown: [], halls: new Map([[hall.id, hall]]), byHall: new Map([[hall.id, placed]]), byPod: new Map(), gpus: 0, gpuRack: undefined, acceleratorChips: 0 };
}

const pw = (kw: number) => ({ nameplateKW: kw, typicalKW: kw, idleKW: 0, peakKW: kw, feeds: 2, voltageV: 415 }) as CatalogItem['power'];
const rows = (preset: StandardsPresetId, item: CatalogItem) =>
  evaluateRackPowerChecks(mkCtx(mkProject(preset), item)).filter((x) => x.family === 'power');

/** Declares the 19-inch form itself, so being AC is the ITEM's statement, not the hall's. */
const declaredAc = mkItem({
  id: 'ac-rack-20kw', power: pw(20),
  formFactor: { rack: 'eia-310-19', unitPitchMm: 44.45, heightUnits: 42, usableUnits: 42 },
  rackPower: { interface: 'ac-pdu', nominalV: 415, rangeV: [380, 440] },
} as Partial<CatalogItem> & { id: string });

/** Declares a DC busbar: the AC row must not touch it. */
const declaredDc = mkItem({
  id: 'dc-rack-20kw', power: pw(20),
  formFactor: { rack: 'orv3-hpr', unitPitchMm: 48, heightUnits: 44, usableUnits: 44 },
  rackPower: { interface: 'dc-busbar', nominalV: 50, rangeV: [46, 52] },
} as Partial<CatalogItem> & { id: string });

/** Declares nothing: AC only because the profile says so. */
const undeclared = mkItem({ id: 'undeclared-20kw', power: pw(20) });

describe('a declared AC rack says why the shelf checks do not apply', () => {
  it('reports exactly one not-modelled PW-11 row', () => {
    const r = rows('eia-air', declaredAc);
    expect(r.map((x) => `${x.ruleId}:${x.status}`)).toEqual(['PW-11:not-modelled']);
    expect(r[0].severity).toBe('info');
    expect(r[0].messageEn).toContain('do not apply');
    expect(r[0].message).toContain('AC');
  });

  it('cites no standard: EIA-310 is a paid standard the catalog records as not read', () => {
    const [row] = rows('eia-air', declaredAc);
    expect(row.standardId).toBeUndefined();
    expect(row.basis).toBe('estimate');
    expect(row.verification).toBe('unverified');
  });

  it('stays report-only and never becomes an issue', () => {
    expect(resultsToIssues(rows('eia-air', declaredAc)).filter((i) => i.check?.ruleId === 'PW-11')).toEqual([]);
  });

  it('points at the fields that would make a real AC check possible', () => {
    const [row] = rows('eia-air', declaredAc);
    expect(row.suggestionEn).toContain('pduRatingA');
  });
});

describe('the row is the item’s statement, not the hall’s', () => {
  it('a rack that declares nothing stays silent on the AC side', () => {
    // it is AC only because the profile says so, and the hall does not decide what a rack is —
    // the same line drawn for the shelf path
    expect(rows('eia-air', undeclared)).toEqual([]);
  });

  it('a DC busbar rack never gets this row', () => {
    expect(rows('orv3-hpr-liquid', declaredDc).map((x) => x.ruleId)).not.toContain('PW-11');
  });

  it('a rack that declares AC keeps the row even under a DC hall profile', () => {
    // the item's own declaration decides what it is; the hall profile does not override it
    expect(rows('orv3-hpr-liquid', declaredAc).map((x) => x.ruleId)).toContain('PW-11');
  });

  it('only compute racks carry it: a hall\u2019s service and network racks are AC too', () => {
    const storage = mkItem({ ...declaredAc, id: 'ac-storage', category: 'storage-rack' } as Partial<CatalogItem> & { id: string });
    expect(rows('eia-air', storage)).toEqual([]);
  });
});
