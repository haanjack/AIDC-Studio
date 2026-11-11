import { describe, expect, it } from 'vitest';
import {
  createNvidiaReferenceProject, generateHallLayout, resolveLayoutTemplate, roundUpToGrid,
  resultsToIssues, standardsCheckReport, standardsPreset, type HallLayoutOptions, type Project,
} from '../src/index.ts';

/**
 * A rack on a vendor busbar must SAY that the shelf-based power checks did not run.
 *
 * `nvidia-gb300-nvl72` (136 kW) used to produce zero power and zero rack rows while the generic
 * `rackscale-liquid-72` (97.4 kW) in the same hall reported PW-01 over its 82.5 kW shelf capacity —
 * the vendor rack looked clean only because nothing was checked. The cause is the catalog item
 * (no declared `powerShelf`), not the template: swapping the platform inside one template
 * reproduces it either way.
 */
function report(templateId: string, presetId: string, platform: string) {
  const t = resolveLayoutTemplate(templateId)!;
  const { project: base } = createNvidiaReferenceProject({ pods: 1 });
  const p: Project = structuredClone(base);
  p.standards = { ...standardsPreset(presetId as never), strictness: 'gate', inferred: false };
  const hall = p.halls[0];
  hall.itPowerBudgetKW = 1e9;
  hall.liquidCoolingBudgetKW = 1e9;
  hall.airCoolingBudgetKW = 1e9;
  p.site.utility.forEach((u) => (u.capacityMVA = 1e6));
  const opts: HallLayoutOptions = {
    hall, pods: 2, template: { ...t.pod, gpuRackCatalogId: platform },
    services: { spineRacks: 'auto', storageRacks: 2, cpuRacks: 1, mgmtRacks: 1 },
    crahCatalogId: 'vertiv-cw375', crahs: 'auto', crahRedundancy: 'N+1', marginM: 1, podsPerWave: 2,
    spinePlacement: 'central-end', templateId: t.id, crahStrategy: t.defaults.crahStrategy,
    servicesZone: t.defaults.servicesZone,
  };
  const probe = generateHallLayout(opts);
  hall.width = roundUpToGrid(probe.requiredWidth, 0.6);
  hall.depth = roundUpToGrid(probe.requiredDepth, 0.6);
  hall.keepouts = [];
  const layout = generateHallLayout(opts);
  p.equipment = layout.equipment;
  p.containments = layout.containments;
  return standardsCheckReport(p);
}
const power = (r: ReturnType<typeof report>) => r.results.filter((x) => x.family === 'power');

describe('vendor-busbar racks report why the power checks did not run', () => {
  it('a vendor-busbar rack gets one not-modelled PW-01 row instead of silence', () => {
    const r = report('std-orv3-hpr-rackscale-du', 'orv3-hpr-liquid', 'nvidia-gb300-nvl72');
    const pw = power(r);
    expect(pw.length).toBe(1);
    expect(pw[0].ruleId).toBe('PW-01');
    expect(pw[0].status).toBe('not-modelled');
    expect(pw[0].severity).toBe('info');
    // no standard is cited: the rack declares no shelf, so there is no document to judge it against
    expect(pw[0].standardId).toBeUndefined();
    expect(pw[0].basis).toBe('estimate');
    expect(pw[0].message).toContain('셸프');
    expect(pw[0].messageEn).toContain('vendor-busbar');
  });

  it('a not-modelled row stays in the report and never becomes an issue', () => {
    const r = report('std-orv3-hpr-rackscale-du', 'orv3-hpr-liquid', 'nvidia-gb300-nvl72');
    // the report carries { results, facility }; issues are derived from the results
    const issues = resultsToIssues(r.results).filter((i) => i.check?.ruleId === 'PW-01');
    expect(issues).toEqual([]);
  });

  it('a declared generic rack keeps every shelf-based check', () => {
    const pw = power(report('std-orv3-hpr-rackscale-du', 'orv3-hpr-liquid', 'rackscale-liquid-72'));
    expect(pw.map((x) => x.ruleId).sort()).toEqual(['PW-01', 'PW-02', 'PW-05', 'PW-06', 'PW-07']);
    expect(pw.find((x) => x.ruleId === 'PW-01')?.status).toBe('finding');
  });

  it('an AC-PDU rack says the DC shelf checks do not apply, instead of saying nothing', () => {
    // Until 2026-09-23 this expected [] — silence. The shelf rules still do not apply (an AC rack has
    // no DC power shelf by design), but silence reads as "checked and clean", which is how 21 of the
    // 29 offered platforms looked. PW-11 says which checks do not apply and why.
    const pw = power(report('std-eia-air-du', 'eia-air', 'amd-mi300x-air-4x'));
    expect(pw.map((x) => `${x.ruleId}:${x.status}`)).toEqual(['PW-11:not-modelled']);
    expect(pw[0].severity).toBe('info');
    // no standard is cited: EIA-310 is a paid standard the catalog records as not read
    expect(pw[0].standardId).toBeUndefined();
  });
});
