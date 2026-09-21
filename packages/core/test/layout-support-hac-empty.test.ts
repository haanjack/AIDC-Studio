import { describe, expect, it } from 'vitest';
import { generateHallLayout, resolveLayoutTemplate, type HallLayoutOptions, type Project, createNvidiaReferenceProject } from '../src/index.ts';

/**
 * A support HAC must never be an empty enclosure.
 *
 * `placeSupport` (layout/generate.ts) used to emit the containment, the services pod and the row stride that reserves its
 * depth even when no services rack was planned for it, so a hall grew around a box holding zero racks and the zone reported
 * rows / reserve positions that do not exist. Reported from the viewer: an empty hot aisle next to a populated DU.
 */
function base(pods: number, extra: Partial<HallLayoutOptions> = {}): { project: Project; opts: HallLayoutOptions } {
  const { project } = createNvidiaReferenceProject({ pods: 1, calibrate: false });
  const hall = { ...project.halls[0], width: 0, depth: 0, keepouts: [] };
  const t = resolveLayoutTemplate('rack-scale-liquid-du')!;
  const opts: HallLayoutOptions = {
    hall,
    pods,
    template: t.pod,
    services: { spineRacks: 'auto', storageRacks: 8, cpuRacks: 4, mgmtRacks: 2 },
    crahCatalogId: 'vertiv-cw375',
    crahs: 'auto',
    crahRedundancy: 'N+1',
    marginM: 1,
    podsPerWave: 2,
    templateId: 'rack-scale-liquid-du',
    ...extra,
  };
  return { project, opts };
}

const supportContainments = (l: { containments: { id: string; podId?: string }[] }) => l.containments.filter((c) => /^cont-pod-services-\d+$/.test(c.id));

describe('support HAC is never generated empty', () => {
  it('no services racks at all → no support HAC, no stride, an info issue explaining why', () => {
    const { opts } = base(2, {
      columns: 1,
      servicesZone: 'support-hac',
      spinePlacement: 'central-end',
      services: { spineRacks: 'auto', storageRacks: 0, cpuRacks: 0, mgmtRacks: 0 },
    });
    const l = generateHallLayout(opts);

    expect(supportContainments(l)).toEqual([]);
    // the mode cannot work, so it falls back like the single-row / cold-aisle cases
    expect(l.zone?.mode).not.toBe('support-hac');
    expect(l.issues).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: `layout-zone-support-empty-${opts.hall.id}`, severity: 'info' }),
    ]));
    // no phantom reserve positions attributed to a support HAC that does not exist
    expect((l.reservations ?? []).some((r) => r.zone === 'support-hac')).toBe(false);
    // and the hall is not padded by the support stride
    const withoutZone = generateHallLayout(base(2, { columns: 1, servicesZone: 'end-band', spinePlacement: 'central-end', services: { spineRacks: 'auto', storageRacks: 0, cpuRacks: 0, mgmtRacks: 0 } }).opts);
    expect(l.requiredDepth).toBeCloseTo(withoutZone.requiredDepth, 6);
  });

  it('fewer services racks than units → only the units that got racks are contained', () => {
    const { opts } = base(4, {
      columns: 1,
      servicesZone: 'support-hac',
      spinePlacement: 'central-end',
      services: { spineRacks: 'auto', storageRacks: 1, cpuRacks: 0, mgmtRacks: 0 },
    });
    const l = generateHallLayout(opts);

    const racksIn = (podId: string) => l.equipment.filter((e) => e.podId === podId).length;
    for (const c of supportContainments(l)) expect(racksIn(c.podId!), c.id).toBeGreaterThan(0);
    // the mode still applies — this is not the all-empty fallback
    expect(l.zone?.mode).toBe('support-hac');
    expect(supportContainments(l).length).toBeGreaterThan(0);
    expect(supportContainments(l).length).toBeLessThan(4);
  });

  it('services racks present → every unit still gets its support HAC (unchanged behaviour)', () => {
    const { opts } = base(4, { columns: 1, servicesZone: 'support-hac', spinePlacement: 'central-end' });
    const l = generateHallLayout(opts);

    expect(supportContainments(l).length).toBe(4);
    expect(l.zone?.mode).toBe('support-hac');
    expect(l.issues.some((i) => i.id.startsWith('layout-zone-support-empty'))).toBe(false);
  });
});
