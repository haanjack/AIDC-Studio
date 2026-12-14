import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, createNvidiaReferenceProject, findCatalogItem, resolveCatalog, setActiveCatalog, type Project } from '../src/index.ts';
import { unitsFor } from '../src/engines/context.ts';

// A water-cooled chiller plant gives its condenser heat to cooling towers. The design counted the mode's COP and its water
// use, but sized no tower — there was no such item in the catalog — so the BOM of a water-cooled plant was the air-cooled
// one's, to the line: the same air-cooled chillers and nothing to reject their heat, nothing to procure or to install.
describe('a water-cooled chiller plant', () => {
  const base = createNvidiaReferenceProject({ pods: 1 }).project;
  type Mode = Project['cooling']['heatRejection'];
  const analyse = (mode: Mode, chillerRedundancy: Project['cooling']['chillerRedundancy'] = 'N+1') => {
    const p = structuredClone(base);
    p.cooling.heatRejection = mode;
    p.cooling.chillerRedundancy = chillerRedundancy;
    setActiveCatalog(resolveCatalog(p));
    return analyzeProject(p);
  };
  const coolingLines = (a: ReturnType<typeof analyzeProject>) => a.cost.bom.filter((line) => line.domain === 'cooling');
  const task = (a: ReturnType<typeof analyzeProject>, id: string) => a.schedule.tasks.find((t) => t.id === id);
  afterEach(() => setActiveCatalog(null));

  it('is sized with its towers — the cooling load and the compressors\' input, in the plant\'s redundancy', () => {
    const a = analyse('water-cooled-chiller');
    const towers = a.cooling.towers!;
    expect(towers.unitKW).toBe(findCatalogItem('coolingtower-1500')!.capacity!.coolingKW);
    expect(towers.requiredKW).toBeCloseTo(a.cooling.chillers.requiredKW * (1 + 1 / 6), 9);
    expect(unitsFor(towers.requiredKW, towers.unitKW, 'N+1').n).toBeGreaterThan(1);
    expect(towers.units).toBe(unitsFor(towers.requiredKW, towers.unitKW, 'N+1').units);
    expect(a.cooling.dryCoolers!.units).toBe(0);
    // one tower out, and the rest still take the condenser heat; with none to spare, only what the heat asks for
    expect(towers.units * towers.unitKW - towers.unitKW).toBeGreaterThanOrEqual(towers.requiredKW - 1e-9);
    expect(analyse('water-cooled-chiller', 'N').cooling.towers!.units).toBe(unitsFor(towers.requiredKW, towers.unitKW, 'N').units);
    expect(analyse('water-cooled-chiller', '2N').cooling.towers!.units).toBe(unitsFor(towers.requiredKW, towers.unitKW, '2N').units);
  });

  it('has the towers in its bill of materials — the chillers as before, and these besides', () => {
    const water = analyse('water-cooled-chiller'), air = analyse('air-cooled-chiller');
    const line = (a: typeof water, id: string) => coolingLines(a).find((l) => l.itemId === id);
    expect(line(water, 'coolingtower-1500')?.qty).toBe(water.cooling.towers!.units);
    expect(line(water, 'chiller-ac-1500')?.qty).toBe(line(air, 'chiller-ac-1500')?.qty);
    expect(line(air, 'coolingtower-1500')).toBeUndefined();
    // the cooling domain is the air-cooled one's and the towers'
    expect(water.cost.byDomain.cooling - air.cost.byDomain.cooling).toBeCloseTo(line(water, 'coolingtower-1500')!.totalUSD, 6);
    expect(line(water, 'coolingtower-1500')!.totalUSD).toBeCloseTo(line(water, 'coolingtower-1500')!.qty * findCatalogItem('coolingtower-1500')!.cost!.capexUSD, 6);
  });

  it('procures and installs them', () => {
    const water = analyse('water-cooled-chiller'), air = analyse('air-cooled-chiller');
    const procure = task(water, 'proc-tower')!;
    expect(procure.name).toMatch(/^Procure cooling towers \(\d+ wk lead\)$/);
    expect(procure.durationDays).toBe(findCatalogItem('coolingtower-1500')!.cost!.leadTimeWeeks * 7);
    expect(task(air, 'proc-tower')).toBeUndefined();
    expect(task(water, 'cooling-plant')!.dependsOn).toContain('proc-tower');
    // and their installation is the plant's labour: 120 h a cell
    expect(task(water, 'cooling-plant')!.laborHours! - task(air, 'cooling-plant')!.laborHours!).toBe(water.cooling.towers!.units * 120);
  });

  it.each(['air-cooled-chiller', 'dry-cooler', 'hybrid'] as Mode[])('has none in %s', (mode) => {
    const a = analyse(mode);
    expect(a.cooling.towers).toBeUndefined();
    expect(coolingLines(a).some((l) => l.itemId === 'coolingtower-1500')).toBe(false);
    expect(task(a, 'proc-tower')).toBeUndefined();
  });
});
