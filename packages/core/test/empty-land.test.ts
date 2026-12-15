import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, analyzeProjectSummary, createEmptyProject, createReferenceProject, defaultEnergySettings, findCatalogItem, resolveCatalog, setActiveCatalog, type Project } from '../src/index.ts';
import { builtHallIds } from '../src/engines/context.ts';
import { regionArea } from '../src/facility/geometry.ts';

// An empty project is empty land. It came to $17.1 M of capex: the shell of its (empty) hall, and a power plant for the hall's
// own 50 kW of lighting — two 154 kV substation bays, two 2.5 MW generators, two 3 MVA transformers and two LV switchgear
// line-ups — with a schedule of 233 days to build it. The samples carry the same thing in their "Example Hall 2 (Expansion)",
// which holds nothing: $2.4 M of shell for nothing in it.
//
// A hall that holds no equipment is not built: no shell, no BMS, no fire protection, no lighting. And with no IT to power
// there is no plant. What holds something is a building; what holds IT gets a plant.
describe('an empty project is empty land', () => {
  afterEach(() => setActiveCatalog(null));
  const analyse = (p: Project) => { setActiveCatalog(resolveCatalog(p)); return analyzeProject(p); };
  const line = (a: ReturnType<typeof analyzeProject>, itemId: string) => a.cost.bom.find((l) => l.itemId === itemId);

  it('costs nothing, powers nothing, and builds nothing', () => {
    const empty = createEmptyProject();
    expect(empty.halls.length).toBeGreaterThan(0); // its hall is on the plan…
    expect(empty.equipment).toHaveLength(0);       // … with nothing in it
    expect([...builtHallIds(empty)]).toEqual([]);
    const a = analyse(empty);
    expect(a.cost.bom).toEqual([]);
    expect(a.cost.capexUSD).toBe(0);
    expect(a.cost.byDomain).toEqual({ it: 0, network: 0, cabling: 0, power: 0, cooling: 0, facility: 0, labor: 0, contingency: 0 });
    expect(a.cost.opexUSDPerYear).toBe(0);
    expect(a.cost.tcoUSD5y).toBe(0);
    expect(a.power).toMatchObject({ itNameplateKW: 0, itDesignKW: 0, ancillaryKW: 0, facilityKW: 0, utilityRequiredMVA: 0 });
    expect(a.power.ups.units).toBe(0);
    expect(a.power.generators.units).toBe(0);
    expect(a.power.transformers.units).toBe(0);
    expect(a.schedule.tasks).toEqual([]);
    expect(a.schedule.readyForServiceDate).toBe(empty.schedule.projectStart);
    expect(a.schedule.totalLaborHours).toBe(0);
    expect(analyzeProjectSummary(empty)).toMatchObject({ gpus: 0, racks: 0, itMW: 0, capexUSD: 0, readyForService: empty.schedule.projectStart });
    expect(defaultEnergySettings(empty).auxiliaryKW).toBe(0);
  });

  it('a hall with no equipment in it is not built: the sample\'s "expansion" hall is land', () => {
    const { project } = createReferenceProject({ pods: 1 });
    const expansion = project.halls.find((h) => !project.equipment.some((e) => e.hallId === h.id))!;
    expect(expansion.name).toMatch(/Expansion/);
    const a = analyse(project);
    const built = project.halls.filter((h) => h.id !== expansion.id);
    const builtArea = built.reduce((s, h) => s + regionArea(h), 0);
    for (const itemId of ['shell', 'bms', 'fire']) expect(line(a, itemId)?.qty, itemId).toBeCloseTo(builtArea, 6);
    // the lighting of one hall
    expect(a.power.ancillaryKW).toBeCloseTo(a.power.itDesignKW * 0.006 + 50 * built.length, 9);
    expect(defaultEnergySettings(project).auxiliaryKW).toBe(50 * built.length);
    // the same as the project with that hall taken out
    const without = { ...project, halls: built };
    expect(analyse(without).cost.capexUSD).toBeCloseTo(a.cost.capexUSD, 6);
    expect(analyse(without).schedule.readyForServiceDate).toBe(a.schedule.readyForServiceDate);
    // and fitted out: the shell task is the built halls' area
    expect(a.schedule.tasks.find((t) => t.id === 'shell')!.qty).toBe(Math.round(builtArea));
    // and it cost a building before
    expect(a.cost.capexUSD + builtArea > 0 ? true : false).toBe(true);
    expect(line(a, 'shell')!.totalUSD).toBeGreaterThan(0);
  });

  it('what holds something is a building — even before it holds IT: its shell, its lighting, and no plant', () => {
    const empty = createEmptyProject();
    const hall = empty.halls[0];
    const crah = 'crah-generic-400';
    empty.equipment.push({ id: 'crah-1', tag: 'CRAH-1', catalogId: crah, hallId: hall.id, position: { x: hall.width / 2, y: hall.depth / 2 }, createdAt: new Date().toISOString() } as unknown as Project['equipment'][number]);
    const a = analyse(empty);
    const area = regionArea(hall);
    for (const itemId of ['shell', 'bms', 'fire']) expect(line(a, itemId)?.qty, itemId).toBeCloseTo(area, 6);
    expect(line(a, 'crah-generic-400')?.qty).toBe(1);
    expect(a.power.ancillaryKW).toBeCloseTo(50, 2);
    // no IT rack to power (the unit's own management port is 0.1 kW of network load, and not a plant's worth): no UPS, no
    // generators, no transformers, no substation to bring in their power
    expect(a.power.itDesignKW).toBeLessThan(1);
    expect(a.power.ups.units).toBe(0);
    expect(a.power.generators.units).toBe(0);
    expect(a.power.transformers.units).toBe(0);
    expect(line(a, 'hv-substation')).toBeUndefined();
    expect(line(a, 'lv-switchgear')).toBeUndefined();
    expect(line(a, 'elec-bos')).toBeUndefined();
    // but a hall is fitted out
    expect(a.schedule.tasks.map((t) => t.id)).toContain('shell');
    expect(a.schedule.tasks.find((t) => t.id === 'shell')!.qty).toBe(Math.round(area));
  });

  it('the plant comes with the first IT', () => {
    const empty = createEmptyProject();
    const hall = empty.halls[0];
    const rack = createReferenceProject({ pods: 1 }).project.equipment.find((e) => findCatalogItem(e.catalogId)?.category === 'gpu-rack')!;
    empty.equipment.push({ ...structuredClone(rack), id: 'rack-1', tag: 'RACK-1', hallId: hall.id, position: { x: 2, y: 2 }, podId: undefined, rowId: undefined });
    const a = analyse(empty);
    expect(a.power.itDesignKW).toBeGreaterThan(0);
    expect(a.power.transformers.units).toBeGreaterThan(0);
    expect(line(a, 'hv-substation')).toBeDefined();
    expect(a.schedule.tasks.length).toBeGreaterThan(3);
  });
});
