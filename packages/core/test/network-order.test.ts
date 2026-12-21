import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, createGpuExampleProject, createNvidiaReferenceProject, createReferenceProject, resolveCatalog, setActiveCatalog, type Project, type ProjectAnalysis } from '../src/index.ts';

// The order of the equipment list is no priority of the design. But the network engine tried a pod's network racks in that order
// wherever they were equally eligible — a pod's two leaf racks, the racks of the services row — and the first-fit filled whichever
// came first; the endpoints were then wired pod by pod as the list met the pods, and the OOB leaf capacity is shared across them.
// So the same design, listed another way, got another placement, other cables, and — with the switch heat of a rack — other
// busway circuits and UPS blocks. Measured before:
//   MI355X × 2048, list reversed: UPS 5 → 6, RPP / busway circuits 16 → 18, capex $151.15 M → $151.78 M (+$0.64 M)
//   reference hall (4 pods), list reversed: one leaf rack given 15 leaves for 1; scale-out cable 187,390 m → 176,400 m (−6 %)
//   reference hall, list sorted by tag: the spines of the services row in another rack; cabling −$52 k
// The hosts are in an order of their own now (pod by pod and row by row, as the layout generator lists them, the network racks
// of a fabric before the racks lending space at their top), and so are the groups the endpoints are wired in — which is the order
// the generated examples were listed in, so their designs are as they were (power.ts sums a pod's loads in this order too).
// What still follows the list, by design or in the last bits: the order of the cable runs and of the bill of materials, the
// example racks a diagnostic names, and — the cooling sums keep the order of their terms — some kW in the twelfth digit.
const shuffle = (p: Project, seed: number): Project => {
  const a = [...p.equipment];
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return { ...p, equipment: a };
};
const otherOrders = (p: Project): [string, Project][] => [
  ['reversed', { ...p, equipment: [...p.equipment].reverse() }],
  ['sorted by tag', { ...p, equipment: [...p.equipment].sort((a, b) => a.tag.localeCompare(b.tag)) }],
  ...[1, 2, 3].map((seed) => [`shuffled (${seed})`, shuffle(p, seed)] as [string, Project]),
];
const analyse = (p: Project) => { setActiveCatalog(resolveCatalog(p)); return analyzeProject(p); };
const samples = (): [string, () => Project][] => [
  ['the reference hall', () => createReferenceProject().project],
  ['the GB300 reference', () => createNvidiaReferenceProject().project],
  ['the MI355X example', () => createGpuExampleProject('mi355x', 2048)],
  // the same example at 8192 GPUs: eight pods stacked in two columns, so the A rows of four pods lie on one line — a rack's place
  // alone does not tell its pod, and by place alone its capex came to $57.9 k less
  ['the MI355X example at 8192 GPUs', () => createGpuExampleProject('mi355x', 8192)],
  // a hall whose GPU racks carry a management switch of their own: each is a group of its own in the OOB fabric
  ['a small hall with rack-top management', () => createReferenceProject({ pods: 1, racksPerRow: 3, calibrate: false }).project],
  // an example whose leaf switches sit at the top of its GPU rack: that rack is a host too, after the network racks
  ['the GB200 NVL72 example', () => createGpuExampleProject('gb200-nvl72', 72)],
];
/** the switch heat of each rack (kW, to a µW) by tag, sorted — where the switches are */
const switchHeat = (p: Project, a: ProjectAnalysis, tags?: string[]) => {
  const idOf = new Map(p.equipment.map((e) => [e.tag, e.id]));
  const heat = new Map((a.network.rackLoads ?? []).map((r) => [r.rackId, r.kw]));
  const wanted = tags ?? [...idOf.keys()].filter((tag) => heat.has(idOf.get(tag)!));
  return wanted
    .map((tag) => `${tag}=${(Math.round((heat.get(idOf.get(tag)!) ?? 0) * 1e6) / 1e6).toFixed(6)}`)
    .sort();
};

afterEach(() => setActiveCatalog(null));

describe('the order of the equipment list moves nothing', () => {
  for (const [label, make] of samples()) {
    it(`the analysis is the same in every order — ${label}`, () => {
      const base = make();
      const reference = analyse(base);
      // what the order moved before: where the switches are, what is bought for power, what it costs — the costs exactly
      const head = (a: ProjectAnalysis) => ({
        switches: switchHeat(base, a),
        ups: a.power.ups.units, blocks: a.power.upsSizing?.modules ?? null, circuits: a.power.rpps.units,
        capex: a.cost.capexUSD, cabling: a.network.costUSD,
        perPod: (a.power.rppPerPod ?? []).map((r) => `${r.podId}: ${r.runsPerPath} runs × ${r.kwPerPath} kW`),
      });
      const expected = head(reference);
      for (const [order, p] of otherOrders(make())) {
        const a = analyse(p);
        expect(head(a), order).toEqual(expected);
        // and so is everything else, the costs with it: the cable runs and the bill of materials are reported as the equipment
        // lists them and are put in an order of their own first; the issues are compared by id and severity — two of the MI355X
        // example's name its example racks as the list meets them
        const differing = differingPaths(tidy(reference), tidy(a));
        expect(differing, order).toEqual([]);
      }
    });
  }

  it('the MI355X example keeps its five UPS and sixteen circuits, its switches where they were', () => {
    const p = createGpuExampleProject('mi355x', 2048);
    const a = analyse(p);
    expect({ ups: a.power.ups.units, modules: a.power.upsSizing?.modules, circuits: a.power.rpps.units }).toEqual({ ups: 5, modules: 5, circuits: 16 });
    expect(switchHeat(p, a)).toEqual([
      'SU01-A-FEN02=7.000000', 'SU01-A-NET1=33.000000', 'SU01-A-NET2=19.800000', 'SU01-A-SPN01=33.000000', 'SU01-B-NET1=0.000000', 'SU01-B-OOB03=0.000000',
      'SU02-A-NET1=33.100000', 'SU02-A-NET2=19.800000', 'SU02-A-SPN04=15.400000', 'SU02-B-NET1=4.900000', 'SU02-B-STN05=0.000000',
    ]);
    expect(Math.round(a.cost.capexUSD / 1000)).toBe(151148);
  });

  it('the reference halls keep theirs (their cost and PUE are in the goldens: reference-neutral.json, reference-nvidia-sample.json)', () => {
    const neutral = createReferenceProject().project, reference = analyse(neutral);
    expect({ ups: reference.power.ups.units, circuits: reference.power.rpps.units }).toEqual({ ups: 8, circuits: 36 });
    // pod-01's leaves fill NET1 before NET2; the services row holds its three spines and its front-end leaf, each in a rack of its own
    expect(switchHeat(neutral, reference, ['SU01-A-NET1', 'SU01-A-NET2', 'SVC-SPN01', 'SVC-SPN02', 'SVC-SPN03', 'SVC-FEN01', 'SVC-STN01', 'SVC-OOB01'])).toEqual([
      'SU01-A-NET1=33.000000', 'SU01-A-NET2=2.200000', 'SVC-FEN01=7.100000', 'SVC-OOB01=0.000000', 'SVC-SPN01=33.000000', 'SVC-SPN02=33.000000', 'SVC-SPN03=15.400000', 'SVC-STN01=0.000000',
    ]);
    const vendor = createNvidiaReferenceProject().project, gb300 = analyse(vendor);
    expect({ ups: gb300.power.ups.units, circuits: gb300.power.rpps.units }).toEqual({ ups: 18, circuits: 68 });
    expect(switchHeat(vendor, gb300, ['SU01-A-NET1', 'SU01-A-NET2', 'SU01-B-NET1', 'SU01-B-NET2'])).toEqual(['SU01-A-NET1=33.600000', 'SU01-A-NET2=33.600000', 'SU01-B-NET1=33.600000', 'SU01-B-NET2=19.400000']);
  });

  it('so does a small hall with rack-top management (its cables are drawn in the server\'s viewer tests)', () => {
    const p = createReferenceProject({ pods: 1, racksPerRow: 3, calibrate: false }).project;
    const a = analyse(p);
    expect({ ups: a.power.ups.units, modules: a.power.upsSizing?.modules, circuits: a.power.rpps.units }).toEqual({ ups: 2, modules: 2, circuits: 12 });
    expect(switchHeat(p, a)).toEqual(['SU01-A-NET1=17.600000', 'SU01-B-NET1=4.500000', 'SVC-FEN01=7.100000', 'SVC-OOB01=0.000000', 'SVC-SPN01=15.500000', 'SVC-STN01=0.000000']);
  });

  it('so does the MI355X example at 8192 GPUs, its eight pods in two stacked columns', () => {
    const p = createGpuExampleProject('mi355x', 8192);
    const a = analyse(p);
    expect({ ups: a.power.ups.units, modules: a.power.upsSizing?.modules, circuits: a.power.rpps.units }).toEqual({ ups: 20, modules: 20, circuits: 68 });
    // The default aisle layout changes rack coordinates and run lengths,
    // while preserving one endpoint link per GPU.
    const access = a.network.cableRuns.filter(r => r.fabricKey === 'scale-out' && r.tier === 'endpoint-leaf');
    expect(access.reduce((s, r) => s + r.count, 0)).toBe(8192);
    expect(access.reduce((s, r) => s + r.count * r.lengthM, 0)).toBe(115724);
    expect(Math.round(a.cost.capexUSD / 1000)).toBe(576555);
    // the first pod's leaves fill A-NET1 before A-NET2, its storage leaf sits in B-STN03; the last pod's the same way, its
    // front-end leaf in B-FEN18
    expect(switchHeat(p, a, ['SU01-A-NET1', 'SU01-A-NET2', 'SU01-B-NET1', 'SU01-B-STN03', 'SU08-A-NET1', 'SU08-A-NET2', 'SU08-B-NET1', 'SU08-B-FEN18'])).toEqual([
      'SU01-A-NET1=33.000000', 'SU01-A-NET2=19.800000', 'SU01-B-NET1=7.100000', 'SU01-B-STN03=17.600000',
      'SU08-A-NET1=33.000000', 'SU08-A-NET2=19.800000', 'SU08-B-FEN18=0.000000', 'SU08-B-NET1=4.800000',
    ]);
  });

  it('the GB200 NVL72 example reports its racks as it did: the network racks, then the rack lending space at its top', () => {
    const p = createGpuExampleProject('gb200-nvl72', 72);
    const tag = new Map(p.equipment.map((e) => [e.id, e.tag]));
    const a = analyse(p);
    expect((a.network.rackLoads ?? []).map((r) => tag.get(r.rackId))).toEqual(['SU01-A-NET1', 'SU01-A-NET2', 'SU01-A-SPN01', 'SU01-A-FEN02', 'SU01-A-STN03', 'SU01-A-OOB04', 'SU01-A-01']);
  });

  it('a pod\'s load is summed as the generator lists its racks, to the last bit (power.ts sums them in this order too)', () => {
    // the NVL reference with twelve pods: its services pod summed in another order, by id, comes to 439.8 kW a path
    const a = analyse(createNvidiaReferenceProject({ pods: 12, racksPerRow: 4, calibrate: false }).project);
    expect(a.power.rppPerPod?.find((r) => r.podId === 'pod-services')?.kwPerPath).toBe(439.79999999999995);
  });
});

type Tidy = ProjectAnalysis & { cost: { bom: { id: string }[] } };
type Issue = { id: string; severity: string };
/** the analysis without the timestamp, the two arrays the equipment list orders put in an order of their own, the issues by id */
function tidy(a: ProjectAnalysis): Record<string, unknown> {
  const copy = JSON.parse(JSON.stringify(a, (key, value) => (key === 'generatedAt' ? undefined : value))) as Tidy;
  copy.network.cableRuns?.sort((x, y) => x.id.localeCompare(y.id));
  copy.cost.bom.sort((x, y) => x.id.localeCompare(y.id));
  const issues = (copy.issues as unknown as Issue[]).map((i) => `${i.severity}:${i.id}`).sort();
  return { ...copy, issues } as unknown as Record<string, unknown>;
}
/** where two values differ: numbers within 1e-9 of each other are the same (sums of floats keep the order of their terms in their last bits) */
function differingPaths(a: unknown, b: unknown, path = '$', out: string[] = []): string[] {
  if (Object.is(a, b)) return out;
  if (typeof a === 'number' && typeof b === 'number') {
    if (!(Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a)))) out.push(`${path}: ${a} ≠ ${b}`);
    return out;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) out.push(`${path}: ${a.length} ≠ ${b.length} entries`);
    for (let i = 0; i < Math.min(a.length, b.length); i++) differingPaths(a[i], b[i], `${path}[${i}]`, out);
    return out;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(key in a) || !(key in b)) out.push(`${path}.${key}: on one side only`);
      else differingPaths((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key], `${path}.${key}`, out);
    }
    return out;
  }
  out.push(`${path}: ${JSON.stringify(a)} ≠ ${JSON.stringify(b)}`);
  return out;
}
