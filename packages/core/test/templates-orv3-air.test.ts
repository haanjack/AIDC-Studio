import { describe, expect, it } from 'vitest';
import {
  createNvidiaReferenceProject, evaluateRackPowerChecks, findCatalogItem, findLayoutTemplate,
  platformEligibility, standardsPreset, templateIdForPreset,
  type CatalogItem, type Ctx, type EquipmentInstance, type Placed, type Project, type StandardsPresetId,
} from '../src/index.ts';

/**
 * The plain 21-inch OU (`orv3`) form had a standards profile, a frame, an 18 kW shelf and a
 * purpose-built door heat exchanger, but no layout template and no placeable compute rack — a user
 * who selected the `orv3-air-dhx` profile could not build the pod it describes.
 *
 * The parts interlock at 30 kW by design: two 18 kW shelves give 15 kW each at N+1, and 2 × 15 kW is
 * exactly the `rdhx-door-orv3` rating. This pins that interlock, and pins the airflow condition that
 * comes with a fully loaded shelf.
 */

const RACK_ID = 'ubb8-oam-air-orv3-4x';
const TEMPLATE_ID = 'std-orv3-air-dhx-du';
const BASE = createNvidiaReferenceProject().project;

function mkProject(preset: StandardsPresetId, edit: (p: Project) => void = () => {}): Project {
  const p = structuredClone(BASE);
  p.halls = [p.halls[0]];
  p.standards = { ...standardsPreset(preset), strictness: 'gate', inferred: false };
  p.busways = [];
  p.containments = [];
  p.power.distributionVoltageV = 415;
  p.power.deratingFactor = 1;
  p.power.mechanicalOnUps = true;
  edit(p);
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

const rack = () => findCatalogItem(RACK_ID)!;
const rows = (p: Project) => evaluateRackPowerChecks(mkCtx(p, rack()));
const rule = (p: Project, id: string) => rows(p).find((x) => x.ruleId === id);

describe('21-inch OU air pod: the composed rack', () => {
  it('is registered as a generic 21-inch OU rack on the 48 V busbar', () => {
    const r = rack();
    expect(r.vendor).toBe('Generic');
    expect(r.formFactor?.rack).toBe('orv3');
    expect(r.rackPower?.interface).toBe('dc-busbar');
    expect(r.meta?.rackClass).toBe('accel-node-8x');
    expect(r.cooling?.liquidFraction).toBe(0);
  });

  it('carries 4 nodes at 27.2 kW and declares the 2 power shelves the checks read', () => {
    const r = rack();
    expect(r.power?.nameplateKW).toBeCloseTo(27.2, 6);
    expect(r.meta?.nodesPerRack).toBe(4);
    expect((r.meta?.powerShelves as { count: number }).count).toBe(2);
    // 4 × 8 U nodes + 2 × 1 OU shelves + 2 × 2 OU battery shelves, in a 44-unit frame
    expect(r.meta?.ruUsed).toBe(38);
    expect(r.meta?.ruCap).toBe(44);
  });
});

describe('21-inch OU air pod: the 30 kW interlock', () => {
  it('PW-01 limits the rack to 2 × 15 kW at N+1, which the 27.2 kW rack meets', () => {
    const pw01 = rule(mkProject('orv3-air-dhx'), 'PW-01')!;
    expect(pw01.limit).toBe(30);
    expect(pw01.designValue).toBeCloseTo(27.2, 6);
    expect(pw01.status).toBe('pass');
    // the door heat exchanger the profile pairs with is rated for exactly this
    expect(findCatalogItem('rdhx-door-orv3')!.doorHx!.ratedKW).toBe(30);
  });

  it('the unit budget fits the frame', () => {
    expect(rule(mkProject('orv3-air-dhx'), 'RK-01')?.status ?? 'pass').toBe('pass');
  });

  it('PW-02: a full 18 kW shelf needs airflow — 379 A against a 360 A still-air connector', () => {
    const still = rule(mkProject('orv3-air-dhx'), 'PW-02')!;
    expect(still).toMatchObject({ status: 'finding', designValue: 378.9, limit: 360 });
    const moving = rule(mkProject('orv3-air-dhx', (p) => (p.halls[0].facility = { shelfAirflowLFM: 300 })), 'PW-02')!;
    expect(moving).toMatchObject({ status: 'pass', limit: 500 });
  });
});

describe('21-inch OU air pod: the template', () => {
  it('is a standard template whose default platform is eligible for its own slot', () => {
    const t = findLayoutTemplate(TEMPLATE_ID)!;
    expect(t.group).toBe('standard');
    expect(t.profile?.rackForm).toBe('orv3');
    expect(t.pod.gpuRackCatalogId).toBe(RACK_ID);
    expect(platformEligibility(TEMPLATE_ID, 'primary', RACK_ID)?.eligible).toBe(true);
  });

  it('the orv3-air-dhx preset now maps to its own template instead of the liquid default', () => {
    expect(templateIdForPreset('orv3-air-dhx')).toBe(TEMPLATE_ID);
  });

  it('uses no aisle containment: the rear doors remove the heat at the rack', () => {
    expect(findLayoutTemplate(TEMPLATE_ID)!.pod.containment).toBe('none');
  });
});
