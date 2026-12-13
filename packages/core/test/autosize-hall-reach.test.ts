// Auto-size and the placement review ask for "the cable runs of this hall the network could not reach". The answer was found by
// reading the tags out of the display labels and matching them against the hall's equipment tags. A duplicated hall carries the
// same tags as its source, so a run that is unreachable in the twin was charged to the source hall as well: the auto-size retries
// could never reach zero for it, and the placement review reported a regression for a hall where nothing changed.
import { describe, expect, it } from 'vitest';
import { analyzeProject, createNvidiaReferenceProject, duplicateHall, findCatalogItem, hallUnreachableRuns } from '../src/index.ts';
import type { CableRun, Project, ProjectAnalysis } from '../src/index.ts';

describe('unreachable runs of one hall', () => {
  /** a fresh twin every time: the cases move racks */
  const twinOf = () => {
    const project = createNvidiaReferenceProject().project;
    const copied = duplicateHall(project, project.halls[0].id, { withLayout: true });
    const twin = copied.project as Project;
    return { twin, source: twin.halls[0], copy: twin.halls.find((h) => h.id === copied.hallId)!, tagsOf: (hallId: string) => new Set(twin.equipment.filter((e) => e.hallId === hallId).map((e) => e.tag)) };
  };
  const networkRack = (twin: Project, hallId: string) => twin.equipment.find((e) => e.hallId === hallId && findCatalogItem(e.catalogId)?.category === 'network-rack')!;

  it('the twin really carries the same tags as its source', () => {
    const { twin, source, copy, tagsOf } = twinOf();
    expect(copy.id).not.toBe(source.id);
    expect(tagsOf(copy.id).size).toBeGreaterThan(0);
    expect([...tagsOf(copy.id)].sort()).toEqual([...tagsOf(source.id)].sort());
    expect(hallUnreachableRuns(twin, analyzeProject(twin), source.id)).toEqual([]);
    expect(hallUnreachableRuns(twin, analyzeProject(twin), copy.id)).toEqual([]);
  });

  it('a run that is unreachable in the twin is counted for the twin only', () => {
    const { twin, source, copy } = twinOf();
    const rack = networkRack(twin, copy.id);
    rack.position = { x: rack.position.x + 3000, y: rack.position.y };
    const analysis = analyzeProject(twin);
    const flagged = analysis.network.cableRuns.filter((r) => r.unreachable === true);
    expect(flagged.length).toBeGreaterThan(0);
    expect(flagged.every((r) => r.fromId === rack.id || r.toId === rack.id)).toBe(true);

    expect(hallUnreachableRuns(twin, analysis, source.id)).toEqual([]);
    const runs = hallUnreachableRuns(twin, analysis, copy.id);
    expect(runs).toHaveLength(flagged.length);
    // the display labels of those runs, as the network analysis lists them
    const tag = (id: string) => twin.equipment.find((e) => e.id === id)?.tag ?? id;
    expect(runs).toEqual(flagged.map((r) => `${tag(r.fromId)}→${tag(r.toId)} ${r.lengthM} m @${r.speedGbps}G`));
    for (const label of runs) expect(analysis.network.unreachableRuns).toContain(label);
    expect(twin.equipment.find((e) => e.id === flagged[0].fromId)?.hallId).toBe(copy.id);
  });

  it('a run between a rack of the hall and one outside it counts for the hall on either end', () => {
    const { twin, source, copy } = twinOf();
    const rack = networkRack(twin, source.id);
    rack.position = { x: rack.position.x + 3000, y: rack.position.y };
    const analysis = analyzeProject(twin);
    expect(hallUnreachableRuns(twin, analysis, source.id).length).toBeGreaterThan(0);
    expect(hallUnreachableRuns(twin, analysis, copy.id)).toEqual([]);
    // a project where the hall has no equipment, or an analysis without runs, has none
    expect(hallUnreachableRuns(twin, analysis, 'no-such-hall')).toEqual([]);
    expect(hallUnreachableRuns(twin, { ...analysis, network: { ...analysis.network, cableRuns: [] } }, source.id)).toEqual([]);
  });

  it('a run counts for a hall on either end — also when the hall\'s rack is only the far end', () => {
    const { twin, source, copy } = twinOf();
    const a = twin.equipment.find((e) => e.hallId === source.id)!, b = twin.equipment.find((e) => e.hallId === copy.id)!;
    const run = (id: string, fromId: string, toId: string, unreachable?: boolean): CableRun => ({ id, fromId, toId, unreachable, fabric: 'f', lengthM: 12.5, cableTypeId: 'x', count: 1, speedGbps: 100 } as CableRun);
    const analysis = { ...analyzeProject(twin), network: { ...analyzeProject(twin).network, cableRuns: [
      run('r1', a.id, b.id, true), run('r2', a.id, b.id), run('r3', a.id, a.id, true), run('r4', b.id, a.id, true),
    ] } } as ProjectAnalysis;
    // r1: both halls; r2: reachable; r3: source only; r4: the copy's rack is the near end
    expect(hallUnreachableRuns(twin, analysis, copy.id)).toEqual([`${a.tag}→${b.tag} 12.5 m @100G`, `${b.tag}→${a.tag} 12.5 m @100G`]);
    expect(hallUnreachableRuns(twin, analysis, source.id)).toHaveLength(3);
  });
});
