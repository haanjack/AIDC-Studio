import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, createNvidiaReferenceProject, createReferenceProject, resolveCatalog, setActiveCatalog, type Project } from '../src/index.ts';

// The one-line diagram and the RPP table are of the design. They were laid out in the order the equipment list met the pods in:
// measured, with the reference hall's list reversed, the diagram drew "SVC" where "SU01" had been, the pods of the table came in
// another order, and every load's racks were referred to as the list had them. Both are in an order of their own now — the pods
// by id, a load's racks by tag — the same whichever way the equipment is listed.
// (Open, and not claimed here: the network engine places a pod's switches first-fit into its network racks in the order of the
// list, and hands a rack's links to the nearest leaf with room; so the cabling still depends on that order — the MI355X sample
// with its list reversed, 594 m of OOB cable from one row's racks for 330 m — and with it whatever reads the switch heat of a
// rack. Making that order-independent is a change of placement policy, not of ordering.)
const analyse = (p: Project) => {
  setActiveCatalog(resolveCatalog(p));
  return analyzeProject(p) as unknown as Record<string, unknown>;
};
const shuffled = (p: Project): Project => {
  const out = structuredClone(p);
  for (let i = out.equipment.length - 1; i > 0; i--) {
    const j = (i * 7919 + 13) % (i + 1);
    [out.equipment[i], out.equipment[j]] = [out.equipment[j], out.equipment[i]];
  }
  return out;
};
const variants = (base: Project): [string, Project][] => {
  const reversed = structuredClone(base);
  reversed.equipment.reverse();
  return [['reversed', reversed], ['shuffled', shuffled(base)]];
};
type Power = { rppPerPod: { podId: string }[]; oneLine: { nodes: { id: string; refs?: string[] }[] } };
/** how the one-line diagram and the RPP table list things: the pods, the nodes, and the racks each node refers to (by tag) */
const listing = (p: Project) => {
  const tags = new Map(p.equipment.map((e) => [e.id, e.tag]));
  const power = analyse(p).power as Power;
  return {
    pods: power.rppPerPod.map((r) => r.podId),
    nodes: power.oneLine.nodes.map((n) => n.id),
    refs: power.oneLine.nodes.map((n) => (n.refs ?? []).map((id) => tags.get(id) ?? id)),
  };
};
const inPodOrder = (pods: string[]) => [...pods].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));
const byTag = (tags: string[]) => [...tags].sort((x, y) => x.localeCompare(y, undefined, { numeric: true }));

afterEach(() => setActiveCatalog(null));

describe('the order of the equipment list and the one-line diagram', () => {
  for (const [label, make] of [['the reference hall', () => createReferenceProject().project], ['the GB300 hall', () => createNvidiaReferenceProject({ pods: 2 }).project]] as const) {
    it(`the pods, the nodes and the racks referred to come in an order of their own in ${label} — reversed, shuffled`, () => {
      const expected = listing(make());
      expect(expected.pods.length).toBeGreaterThan(1);
      expect(expected.pods).toEqual(inPodOrder(expected.pods));
      const loads = expected.nodes.filter((id) => id.startsWith('load-'));
      expect(loads.length).toBeGreaterThan(1);
      expect(loads).toEqual(inPodOrder(loads));
      for (const tags of expected.refs) expect(tags).toEqual(byTag(tags));
      expect(expected.refs.some((tags) => tags.length > 1)).toBe(true);
      for (const [how, p] of variants(make())) expect(listing(p), how).toEqual(expected);
    });
  }
});
