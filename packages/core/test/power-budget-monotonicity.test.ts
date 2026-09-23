import { describe, expect, it } from 'vitest';
import {
  autoSizeHall, createEmptyProject, createNvidiaReferenceProject, defaultWaveStart,
  layoutOptionsFromProject, resolveLayoutTemplate, type AutoSizeRequest, type Project,
} from '../src/index.ts';

/**
 * Bisection over pod count is only correct if admission is monotone in pod count, and admission is
 * `utilityRequiredMVA <= utilityAvailableMVA` where `utilityRequiredMVA = facilityKW / 0.95 / 1000`
 * and the available side is fixed by the budget. So the whole property reduces to one curve:
 * **facilityKW must not fall as pods rise.** The budget never has to be varied to test it.
 *
 * The design doc recorded this as unresolved because the sweep that justified bisection covered a
 * single project. Measured 2026-09-23 across differing geometries, pods 1–24, 96 candidates: no
 * decrease anywhere.
 *
 *   reference orv3-hpr-liquid   steps 1,459–2,422 kW
 *   empty eia-air (19-inch air) steps   790–1,796 kW
 *   empty orv3-air-dhx          identical curve to eia-air
 *   empty orw-liquid-sidecar    steps 1,950–2,244 kW
 *
 * This guards the property continuously instead of trusting a one-off measurement. It is still
 * evidence, not proof: keep-outs, non-rectangular outlines, multi-column halls and pods 25–32 are
 * not swept here, which is why the solver's runtime `verifyMonotonic` probe stays.
 */

/** Exactly what the solver's `buildCandidate` builds, so this is the curve admission reads. */
function loadAt(project: Project, hallId: string, templateId: string, pods: number): number | null {
  const clone = structuredClone(project);
  const hall = clone.halls.find((h) => h.id === hallId)!;
  const tpl = resolveLayoutTemplate(templateId, { project: clone })!;
  const o = layoutOptionsFromProject(clone, hall);
  const req: AutoSizeRequest = {
    templateId,
    template: { ...tpl.pod, cduCatalogId: o.template.cduCatalogId, cduRedundancy: o.template.cduRedundancy, oversubscription: o.template.oversubscription },
    pods,
    services: { spineRacks: 'auto', storageRacks: 0, cpuRacks: 0, mgmtRacks: 0 },
    crahCatalogId: o.crahCatalogId,
    marginM: 1, podsPerWave: 2, waveStart: defaultWaveStart(clone, hall.id),
    autoSize: true, crahStrategy: tpl.defaults.crahStrategy, servicesZone: 'auto',
    grid: { auto: true, orientation: 'x', columns: 1 }, crahWalls: 'auto', budgets: 'hold',
  };
  const r = autoSizeHall(clone, hall.id, req);
  return r.ok ? r.analysis.power.facilityKW : null;
}

function sweep(project: Project, hallId: string, templateId: string, maxPods: number) {
  const kw: (number | null)[] = [];
  for (let n = 1; n <= maxPods; n++) kw.push(loadAt(project, hallId, templateId, n));
  return kw;
}

/** Every step from one pod count to the next, skipping counts that did not fit geometrically. */
function steps(kw: (number | null)[]): { from: number; delta: number }[] {
  const out: { from: number; delta: number }[] = [];
  for (let i = 1; i < kw.length; i++) {
    const a = kw[i - 1];
    const b = kw[i];
    if (a == null || b == null) continue;
    out.push({ from: i, delta: b - a });
  }
  return out;
}

function expectMonotone(kw: (number | null)[], label: string) {
  const s = steps(kw);
  const drops = s.filter((x) => x.delta < -1e-6);
  expect(drops.map((d) => `${label} ${d.from}->${d.from + 1}: ${d.delta.toFixed(1)} kW`)).toEqual([]);
  // and it must actually rise: an all-flat curve would satisfy "no decrease" while making
  // bisection meaningless, so assert the load genuinely grows with pods
  expect(Math.max(...s.map((x) => x.delta)), label).toBeGreaterThan(0);
}

describe('admission is monotone in pod count', () => {
  it('the reference project: facility load never falls as pods rise', () => {
    const p = createNvidiaReferenceProject({ pods: 1 }).project;
    const kw = sweep(p, p.halls[0].id, 'std-orv3-hpr-liquid-du', 16);
    expectMonotone(kw, 'orv3-hpr-liquid');
    // the step is deliberately NOT uniform: grid-growth pod counts add more than the others
    const d = steps(kw).map((x) => x.delta);
    expect(Math.max(...d)).toBeGreaterThan(Math.min(...d) * 1.2);
  });

  it('a different geometry holds too: 19-inch air racks on an empty site', () => {
    const p = createEmptyProject({ preset: 'eia-air' });
    expectMonotone(sweep(p, p.halls[0].id, 'std-eia-air-du', 16), 'eia-air');
  });

  it('and wide racks, whose footprint and step size both differ', () => {
    const p = createEmptyProject({ preset: 'orw-liquid-sidecar' });
    expectMonotone(sweep(p, p.halls[0].id, 'std-orw-liquid-sidecar-du', 12), 'orw-liquid-sidecar');
  });
});
