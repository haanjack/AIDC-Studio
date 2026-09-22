import { describe, expect, it } from 'vitest';
import {
  createNvidiaReferenceProject, evaluateRackPowerChecks, resultsToIssues, standardsPreset,
  type CatalogItem, type Ctx, type EquipmentInstance, type Placed, type Project, type StandardsPresetId,
} from '../src/index.ts';

/**
 * A rack that declares nothing must not borrow the hall profile's power shelf.
 *
 * `rackFormOf` falls back to `profile.rackForm` and `rackPowerOf` to `profile.rackPower`, so `shelfClassOf` used to
 * hand an undeclared rack a shelf class. `shelfBasisFor` then had no `item.powerShelf` to overlay and returned the
 * PURE class values, which the checks reported against a real, cited document.
 *
 * Measured before the fix on the 10 kW rack below:
 *   orv3-hpr-liquid  PW-02 [pass]    basis=standard  orv3-hpr-shelf-33kw@0.3
 *                    "shelf output 33 kW / 49 V = 673.5 A vs output connector 700 A"
 *   orv3-air-dhx     PW-02 [finding] basis=standard  orv3-output-connector@2.0
 *                    "shelf output 18 kW / 47.5 V = 378.9 A vs output connector 360 A"
 * The rack has no 33 kW shelf, no 49 V output and no 700 A connector; the second one is a false FINDING.
 */

const BASE = createNvidiaReferenceProject().project;

function mkItem(o: Partial<CatalogItem> & { id: string }): CatalogItem {
  return {
    category: 'gpu-rack', vendor: 'Generic', model: o.id, name: o.id, description: '',
    dims: { w: 0.6, d: 1.2, h: 2.3 }, weightKg: 600, clearance: { front: 1, rear: 1, sides: 0 },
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

function mkCtx(project: Project, items: CatalogItem[]): Ctx {
  const hall = project.halls[0];
  const placed: Placed[] = items.map((item, k) => ({
    e: { id: `eq-${k}`, catalogId: item.id, hallId: hall.id, tag: `R${k}`, position: { x: 1, y: 1 }, rotationDeg: 0 } as EquipmentInstance,
    item, hall,
  }));
  return { project, placed, unknown: [], halls: new Map([[hall.id, hall]]), byHall: new Map([[hall.id, placed]]), byPod: new Map(), gpus: 0, gpuRack: undefined, acceleratorChips: 0 };
}

const pw = (kw: number) => ({ nameplateKW: kw, typicalKW: kw, idleKW: 0, peakKW: kw, feeds: 2, voltageV: 415 }) as CatalogItem['power'];

/** Declares no `formFactor.rack`, no `rackPower` and no `powerShelf` — everything would come from the profile. */
const undeclared = mkItem({ id: 'undeclared-10kw', power: pw(10) });

/** The same rack with a declared ORv3 HPR frame and busbar: the checks must still run in full. */
const declared = mkItem({
  id: 'declared-85kw', power: pw(85),
  formFactor: { rack: 'orv3-hpr', unitPitchMm: 48, heightUnits: 44, usableUnits: 44, implementation: 'orv3-frame-meta@1.3', payloadKg: 1400, payloadExcludesFrame: true, crossBraceAboveKg: 800, itShelfKgPerSet: 80 },
  rackPower: { interface: 'dc-busbar', nominalV: 50, rangeV: [46, 52] },
} as Partial<CatalogItem> & { id: string });

const powerRows = (preset: StandardsPresetId, item: CatalogItem) =>
  evaluateRackPowerChecks(mkCtx(mkProject(preset), [item])).filter((x) => x.family === 'power');

describe('a rack that declares nothing does not inherit the hall profile shelf', () => {
  it('reports one not-modelled PW-01 row instead of shelf checks built from profile defaults', () => {
    const rows = powerRows('orv3-hpr-liquid', undeclared);
    expect(rows.map((x) => x.ruleId)).toEqual(['PW-01']);
    expect(rows[0].status).toBe('not-modelled');
    expect(rows[0].severity).toBe('info');
    expect(rows[0].messageEn).toContain('declares neither a rack form nor a power interface');
    expect(rows[0].message).toContain('셸프');
  });

  it('cites no standard: there is no document that describes this rack', () => {
    const [row] = powerRows('orv3-hpr-liquid', undeclared);
    expect(row.standardId).toBeUndefined();
    expect(row.basis).toBe('estimate');
    expect(row.verification).toBe('unverified');
  });

  it('never invents the ORv3 HPR shelf numbers it used to report', () => {
    const joined = powerRows('orv3-hpr-liquid', undeclared).map((x) => x.messageEn ?? '').join(' ');
    // the pure SHELF_BASIS['hpr-33kw'] values, none of which this rack declares
    expect(joined).not.toContain('673.5');
    expect(joined).not.toContain('700 A');
    expect(joined).not.toContain('ORv3 HPR 33 kW Power Shelf');
  });

  it('no longer raises the false 378.9 A connector finding under the ORv3 air profile', () => {
    const rows = powerRows('orv3-air-dhx', undeclared);
    expect(rows.filter((x) => x.ruleId === 'PW-02')).toEqual([]);
    expect(rows.filter((x) => x.status === 'finding' && x.ruleId !== 'PW-04')).toEqual([]);
  });

  it('stays report-only and never becomes an issue', () => {
    const rows = powerRows('orv3-hpr-liquid', undeclared);
    expect(resultsToIssues(rows).filter((i) => i.check?.ruleId === 'PW-01')).toEqual([]);
  });

  it('a rack that declares its form and busbar keeps every shelf-based check', () => {
    const rows = powerRows('orv3-hpr-liquid', declared);
    expect(rows.map((x) => x.ruleId).sort()).toEqual(['PW-01', 'PW-02', 'PW-05', 'PW-06', 'PW-07']);
    expect(rows.find((x) => x.ruleId === 'PW-01')?.status).toBe('finding');
  });

  it('an AC-PDU profile is unaffected: no DC shelf applies there by design', () => {
    expect(powerRows('eia-air', undeclared)).toEqual([]);
  });
});
