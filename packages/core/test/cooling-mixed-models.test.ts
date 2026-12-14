import { afterEach, describe, expect, it } from 'vitest';
import { analyzeProject, createReferenceProject, findCatalogItem, resolveCatalog, setActiveCatalog, type Project } from '../src/index.ts';

// A hall may hold cooling units of more than one model — perimeter CRAHs and in-row units, CDUs of two sizes. The required count
// was worked out in whichever placed unit came first in the equipment list, while what is added when the hall is short is the
// design unit (project.cooling.crahCatalogId). Measured on the reference hall holding six 400 kW CRAHs and one 30 kW in-row unit:
// with the 400 kW unit first in the list 5 units were required and nothing was added; with the list reversed, 54 — 47 more 400 kW
// units in the BOM, $7.0M of capex and two false redundancy warnings — for the same units in the same places.
type Analysis = ReturnType<typeof analyzeProject>;
type Hall = NonNullable<Analysis['cooling']['perHall']>[number];
type Pod = NonNullable<Analysis['cooling']['perPod']>[number];

const cat = (id: string) => findCatalogItem(id)!;
const kwOf = (id: string) => cat(id).capacity?.coolingKW ?? 0;
const flowOf = (id: string) => cat(id).capacity?.airflowM3s ?? 0;
const fanOf = (id: string) => cat(id).power?.nameplateKW ?? 0;

/** the reference project with hall-a's room units and pod-01's CDUs replaced as asked */
function hall(crahIds: string[], cduIds: string[]): Project {
  const base = createReferenceProject().project;
  const p = structuredClone(base);
  const isRoomUnit = (e: { catalogId: string }) => ['crah', 'fan-wall'].includes(cat(e.catalogId).category);
  const anchor = base.equipment.find((e) => cat(e.catalogId).category === 'crah')!;
  p.equipment = p.equipment.filter((e) => !isRoomUnit(e));
  crahIds.forEach((id, i) =>
    p.equipment.push({ ...structuredClone(anchor), id: `cx-${i}`, tag: `CX-${i}`, catalogId: id, position: { x: 3 + i * 1.2, y: 3 }, podId: undefined, rowId: undefined }));
  const cdus = p.equipment.filter((e) => cat(e.catalogId).category === 'cdu' && e.podId === 'pod-01');
  cdus.forEach((e, i) => { e.catalogId = cduIds[i % cduIds.length]; });
  return p;
}

function analyse(p: Project) {
  setActiveCatalog(resolveCatalog(p));
  return analyzeProject(p);
}
const hallA = (a: Analysis): Hall => a.cooling.perHall!.find((h) => h.hallId === 'hall-a')!;
const pod01 = (a: Analysis): Pod => a.cooling.perPod!.find((x) => x.podId === 'pod-01')!;
const coolingIssues = (a: Analysis) => a.issues.filter((i) => i.id.startsWith('cooling-')).map((i) => i.id).sort();
/** the cooling BOM as sorted lines "item xN" */
const coolingBom = (a: Analysis) => a.cost.bom
  .filter((l) => l.domain === 'cooling' && ['crah', 'fan-wall', 'cdu'].includes(findCatalogItem(l.itemId)?.category ?? ''))
  .map((l) => `${l.itemId} x${l.qty}`).sort();
/** everything the engines say about a hall's cooling */
const shape = (p: Project) => {
  const a = analyse(p);
  return {
    perHall: a.cooling.perHall, perPod: a.cooling.perPod, crahs: a.cooling.crahs, cdus: a.cooling.cdus, fanKW: a.cooling.fanKW, pumpKW: a.cooling.pumpKW,
    partialPue: a.cooling.partialPue, bom: coolingBom(a), coolingCapexUSD: a.cost.bom.filter((l) => l.domain === 'cooling').reduce((n, l) => n + l.totalUSD, 0), issues: coolingIssues(a),
  };
};

const SIX_BY_400_AND_ONE_BY_30 = ['crah-generic-400', 'crah-generic-400', 'crah-generic-400', 'crah-generic-400', 'crah-generic-400', 'crah-generic-400', 'crah-inrow-generic-30'];
/** pod-01: a 2300 kW unit and a 700 kW one — not N+1: the 2300 kW unit out leaves 700 kW for 1018 kW */
const POD01_CDUS = ['vertiv-xdu2300', 'cdu-row-l2l-700'];
/** pod-01: two 2300 kW units — N+1 */
const POD01_CDUS_N1 = ['vertiv-xdu2300'];
const of = (n: number, id: string) => Array<string>(n).fill(id);
/** kW as validate writes them (thousands separated, no decimals) */
const kwText = (kw: number) => Math.round(kw).toLocaleString('en-US');

afterEach(() => setActiveCatalog(null));

/** numbers rounded: the sums are taken over the equipment list, and floating-point addition keeps an order to its last bits (a room
 *  load, the air heat times 1.035, sits a rounding step apart at the sixth decimal for the two orders) */
const rounded = (value: unknown): unknown =>
  typeof value === 'number' ? Math.round(value * 1e4) / 1e4 : Array.isArray(value) ? value.map(rounded) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rounded(v)])) : value;

describe('cooling units of more than one model in a hall', () => {
  it('the order of the equipment list changes nothing', () => {
    const forward = hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS);
    const reversed = hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS);
    reversed.equipment.reverse();
    expect(rounded(shape(reversed))).toEqual(rounded(shape(forward)));
  });

  it('the same with a hall that is short, and one that is short of redundancy', () => {
    for (const ids of [[...of(3, 'crah-generic-400'), ...of(10, 'crah-inrow-generic-30')], [...of(4, 'crah-generic-400'), ...of(10, 'crah-inrow-generic-30')]]) {
      const forward = hall(ids, POD01_CDUS);
      const reversed = hall(ids, POD01_CDUS);
      reversed.equipment.reverse();
      expect(rounded(shape(reversed))).toEqual(rounded(shape(forward)));
    }
  });

  it('six 400 kW units and a 30 kW one for 1584 kW of air heat: enough, and nothing is added', () => {
    const a = analyse(hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS_N1));
    expect(hallA(a).airKW).toBeCloseTo(1585.7, 1);
    expect(hallA(a)).toMatchObject({ crahsPlaced: 7, crahsRequired: 6, crahCapacityKW: 2430, crahLargestUnitKW: 400, crahsToAdd: 0 });
    // pod-01: two 2300 kW units for 1018 kW of liquid heat
    expect(pod01(a).liquidKW).toBeCloseTo(1017.6, 1);
    expect(pod01(a)).toMatchObject({ cdusPlaced: 2, cdusRequired: 2, cduCapacityKW: 4600, cduLargestUnitKW: 2300, cdusToAdd: 0 });
    expect(coolingIssues(a)).toEqual([]);
    expect(a.cooling.crahs).toMatchObject({ units: 7 });
    expect(coolingBom(a)).toEqual(expect.arrayContaining(['crah-generic-400 x6', 'crah-inrow-generic-30 x1', 'vertiv-xdu2300 x2']));
    expect(coolingBom(a).filter((line) => line.startsWith('crah-generic-400'))).toEqual(['crah-generic-400 x6']);
  });

  it('the fan heat of the room units is each placed unit\'s own, and the airflow installed is what they move', () => {
    const a = analyse(hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS_N1));
    const installedFlow = 6 * flowOf('crah-generic-400') + flowOf('crah-inrow-generic-30');
    const ratio = Math.min(1, Math.max(0.3, (a.cooling.crahs.requiredAirflowM3s * 1.1) / installedFlow));
    expect(a.cooling.crahs.airflowM3s).toBeCloseTo(installedFlow, 9);
    // fanKW is the room units' fans and the dry coolers' (dryFanDesignKW: the load on them × 45 kW per 2000 kW)
    const dryFanKW = (a.cooling.dryCoolers?.requiredKW ?? 0) * (fanOf('drycooler-2000') / kwOf('drycooler-2000'));
    expect(a.cooling.fanKW - dryFanKW).toBeCloseTo((6 * fanOf('crah-generic-400') + fanOf('crah-inrow-generic-30')) * ratio ** 3, 9);
  });

  it('the fans\' heat is the design unit\'s, and a unit that publishes none is counted by the air heat alone', () => {
    const plain = analyse(hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS_N1));
    // the 400 kW design unit's 14 kW of fan per unit: 1,641 kW of room load for 1,586 kW of air heat — five by heat, six with N+1
    expect(hallA(plain).roomLoadKW).toBeCloseTo(hallA(plain).airKW * (1 + fanOf('crah-generic-400') / kwOf('crah-generic-400')), 9);
    expect(hallA(plain).crahsRequired).toBe(6);
    expect(plain.cooling.crahs.requiredKW).toBeCloseTo(plain.cooling.perHall!.reduce((sum, h) => sum + (h.roomLoadKW ?? 0), 0), 9);
    // the same unit declared without fan power, as the design unit: the room load is the air heat, and four carry it (five with N+1)
    const p = hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS_N1);
    p.catalogExtensions = [{ ...structuredClone(cat('crah-generic-400')), id: 'crah-400-no-fan', power: { ...cat('crah-generic-400').power!, nameplateKW: 0 } }];
    p.cooling.crahCatalogId = 'crah-400-no-fan';
    const a = analyse(p);
    expect(hallA(a).roomLoadKW).toBeCloseTo(hallA(a).airKW, 9);
    expect(hallA(a).crahsRequired).toBe(5);
  });

  it('short in capacity though not in count: the units to add are worked out from the kW missing', () => {
    // 3 × 400 + 10 × 30 = 1500 kW for 1584 kW of air heat (1,641 kW with the fans'): thirteen units, six "required" — and under the load
    const a = analyse(hall([...of(3, 'crah-generic-400'), ...of(10, 'crah-inrow-generic-30')], POD01_CDUS_N1));
    expect(hallA(a)).toMatchObject({ crahsPlaced: 13, crahsRequired: 6, crahCapacityKW: 1500 });
    // two 400 kW units: the load, and the largest unit out besides
    expect(hallA(a).crahsToAdd).toBe(2);
    expect(coolingIssues(a)).toEqual(['cooling-crah-under-hall-a']);
    expect(a.issues.find((i) => i.id === 'cooling-crah-under-hall-a')!.suggestionEn).toBe('Add at least 2 CRAH units.');
    expect(a.cooling.crahs).toMatchObject({ units: 15 });
    expect(coolingBom(a).filter((line) => line.startsWith('crah-generic-400'))).toEqual(['crah-generic-400 x5']);
  });

  it('enough in all, but not with the largest unit out: N+1 is not met, and one design unit makes it so', () => {
    // 4 × 400 + 10 × 30 = 1900 kW for 1584 kW; a 400 kW unit out leaves 1500 kW
    const a = analyse(hall([...of(4, 'crah-generic-400'), ...of(10, 'crah-inrow-generic-30')], POD01_CDUS_N1));
    expect(hallA(a)).toMatchObject({ crahsPlaced: 14, crahsRequired: 6, crahCapacityKW: 1900, crahsToAdd: 1 });
    expect(coolingIssues(a)).toEqual(['cooling-crah-redundancy-hall-a']);
    expect(coolingBom(a).filter((line) => line.startsWith('crah-generic-400'))).toEqual(['crah-generic-400 x5']);
  });

  it('the same for a pod whose CDUs are of two sizes', () => {
    // two 700 kW units for 1018 kW: enough in all, not with one out
    const a = analyse(hall(SIX_BY_400_AND_ONE_BY_30, ['cdu-row-l2l-700']));
    expect(pod01(a)).toMatchObject({ cdusPlaced: 2, cdusRequired: 2, cduCapacityKW: 1400, cduLargestUnitKW: 700, cdusToAdd: 1 });
    expect(coolingIssues(a)).toEqual(['cooling-cdu-redundancy-pod-01']);
    const issue = a.issues.find((i) => i.id === 'cooling-cdu-redundancy-pod-01')!;
    expect(issue.messageEn).toBe('pod-01: CDU capacity 1,400 kW does not meet N+1 redundancy for the liquid heat of 1,018 kW (1,718 kW of installed capacity required).');
    expect(issue.suggestionEn).toBe('Add 1 CDU unit of 1,400 kW.');
    // one 1400 kW design CDU more than with pod-01 held redundant (the six of pods 02–04 in both)
    const designCdus = (analysis: Analysis) => Number(/x(\d+)$/.exec(coolingBom(analysis).find((line) => line.startsWith('cdu-row-l2l-1400'))!)![1]);
    expect(designCdus(a)).toBe(designCdus(analyse(hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS_N1))) + 1);
  });

  it('a 2300 kW unit and a 700 kW one for 1018 kW: enough in all, not with the large one out', () => {
    const a = analyse(hall(SIX_BY_400_AND_ONE_BY_30, POD01_CDUS));
    expect(pod01(a)).toMatchObject({ cdusPlaced: 2, cdusRequired: 2, cduCapacityKW: 3000, cduLargestUnitKW: 2300, cdusToAdd: 1 });
    expect(coolingIssues(a)).toEqual(['cooling-cdu-redundancy-pod-01']);
    // the count would have said: two placed, two required, all well
    expect(pod01(a).cdusPlaced).toBe(pod01(a).cdusRequired);
    expect(a.issues.find((i) => i.id === 'cooling-cdu-redundancy-pod-01')!.suggestionEn).toBe('Add 1 CDU unit of 1,400 kW.');
  });

  it('units larger than the design one, fewer of them than the design count: the count asks for more, the kW says the hall is fine', () => {
    // four 600 kW fan walls = 2400 kW for 1584 kW of air heat (1,641 kW with the fans'): with one out, 1800 kW. In 400 kW units the hall asks for six; four are placed
    const fine = analyse(hall(of(4, 'fanwall-generic-600'), POD01_CDUS_N1));
    expect(hallA(fine)).toMatchObject({ crahsPlaced: 4, crahsRequired: 6, crahCapacityKW: 2400, crahLargestUnitKW: 600, crahsToAdd: 0 });
    expect(coolingIssues(fine)).toEqual([]);
    expect(coolingBom(fine).filter((line) => line.startsWith('crah-generic-400'))).toEqual([]);
    // three: 1800 kW, and 1200 kW with one out — one 400 kW unit makes it 2200 (1600 kW with a 600 out: under the 1,641 kW), two: 2600 (2000 kW)
    const short = analyse(hall(of(3, 'fanwall-generic-600'), POD01_CDUS_N1));
    expect(hallA(short)).toMatchObject({ crahsPlaced: 3, crahsRequired: 6, crahsToAdd: 2 });
    expect(coolingIssues(short)).toEqual(['cooling-crah-redundancy-hall-a']);
    expect(short.issues.find((i) => i.id === 'cooling-crah-redundancy-hall-a')!.suggestionEn).toBe('Add 2 CRAH units of 400 kW.');
  });

  it('by 2N: half the capacity may be out', () => {
    const p = hall(of(6, 'crah-generic-400'), POD01_CDUS_N1);
    p.cooling.crahRedundancy = '2N';
    // six 400 kW units = 2400 kW: half is 1200, under the 1,641 kW of room load — three more make 3600 (1800 half); the count says the same (10 − 6)
    const a = analyse(p);
    expect(hallA(a)).toMatchObject({ crahsPlaced: 6, crahsRequired: 10, crahsToAdd: 3 });
    expect(coolingIssues(a)).toEqual(['cooling-crah-redundancy-hall-a']);
    // of mixed sizes the same standby is said in kW: three 400 kW units and twenty 30 kW ones (1800 kW — the load, not half again)
    const mixed = hall([...of(3, 'crah-generic-400'), ...of(20, 'crah-inrow-generic-30')], POD01_CDUS_N1);
    mixed.cooling.crahRedundancy = '2N';
    const m = analyse(mixed);
    const h = hallA(m);
    // by kW, and by air: half of what is placed must still move the air needed
    const byKW = Math.ceil((2 * (h.roomLoadKW ?? h.airKW) - 1800) / 400);
    expect(h.crahCapacityKW).toBe(1800);
    const byAir = Math.ceil((2 * h.airflowRequiredM3s * 1.1 - h.airflowPlacedM3s) / flowOf('crah-generic-400'));
    expect(h.crahsToAdd).toBe(Math.max(byKW, byAir));
    expect(coolingIssues(m)).toEqual(['cooling-crah-redundancy-hall-a']);
    expect(m.issues.find((i) => i.id === 'cooling-crah-redundancy-hall-a')!.messageEn).toMatch(/2N redundancy for the room load of 1,6[0-9.]+ kW \(3,2[0-9.]+ kW of installed capacity required\)/);
  });

  it('a hall of small units only, under the load: the units added are the largest from then on, and one of them may be out', () => {
    // ten 30 kW units = 300 kW for 1586 kW. Four 400 kW units make 1900 kW — 1500 kW with a 400 kW unit out: five (2300 kW)
    const a = analyse(hall(of(10, 'crah-inrow-generic-30'), POD01_CDUS_N1));
    expect(hallA(a)).toMatchObject({ crahsPlaced: 10, crahsRequired: 6, crahCapacityKW: 300, crahLargestUnitKW: 30, crahsToAdd: 5 });
    expect(a.issues.find((i) => i.id === 'cooling-crah-under-hall-a')!.suggestionEn).toBe('Add at least 5 CRAH units.');
    expect(coolingBom(a).filter((line) => line.startsWith('crah-generic-400'))).toEqual(['crah-generic-400 x5']);
  });

  it('the room units are sized for their own fans\' heat: what one out leaves must still take the air heat and it', () => {
    // ten Vertiv CW181 (181 kW, 6.67 m³/s each): 1810 kW — 1629 kW with one out: the 1586 kW of air heat carried, and not the
    // 1,641 kW the room units have to take with their fans' heat (the design unit's 14 kW per 400 kW). So it is short in kW — and
    // in air too (67 m³/s for the 100 m³/s the hall needs): the air asks for more units than the kW, and of the kW it is said
    const a = analyse(hall(of(10, 'vertiv-cw181'), POD01_CDUS_N1));
    const h = hallA(a);
    expect(h.roomLoadKW).toBeCloseTo(h.airKW * (1 + fanOf('crah-generic-400') / kwOf('crah-generic-400')), 9);
    expect(h.crahCapacityKW - h.crahLargestUnitKW).toBeGreaterThanOrEqual(h.airKW);
    expect(h.crahCapacityKW - h.crahLargestUnitKW).toBeLessThan(h.roomLoadKW!);
    const byAir = Math.ceil((h.airflowRequiredM3s * 1.1 + flowOf('crah-generic-400') - h.airflowPlacedM3s) / flowOf('crah-generic-400'));
    expect(h.crahsToAdd).toBe(byAir);
    expect(h.crahsToAdd).toBe(3);
    expect(coolingIssues(a)).toEqual(['cooling-airflow-hall-a', 'cooling-crah-redundancy-hall-a']);
    const issue = a.issues.find((i) => i.id === 'cooling-crah-redundancy-hall-a')!;
    expect(issue.messageEn).toBe(`Example Hall 1: CRAH capacity 1,810 kW does not meet N+1 redundancy for the room load of ${kwText(h.roomLoadKW!)} kW (${kwText(h.roomLoadKW! + 181)} kW of installed capacity required).`);
    expect(issue.suggestionEn).toBe('Add 3 CRAH units of 400 kW.');
    // four 400 kW units = 1,600 kW: the 1,586 kW of air heat, and not the 1,641 kW the units have to take — under the load
    const four = analyse(hall(of(4, 'crah-generic-400'), POD01_CDUS_N1));
    const f = hallA(four);
    expect(f.crahCapacityKW).toBeGreaterThanOrEqual(f.airKW);
    expect(f.crahCapacityKW).toBeLessThan(f.roomLoadKW!);
    expect(coolingIssues(four)).toEqual(['cooling-crah-under-hall-a']);
    const under = four.issues.find((i) => i.id === 'cooling-crah-under-hall-a')!;
    expect(under.messageEn).toBe(`Example Hall 1: CRAH capacity 1,600 kW is below the room load ${kwText(f.roomLoadKW!)} kW.`);
    // two make 2,400 kW: the load and the largest unit out
    expect(f.crahsToAdd).toBe(2);
    expect(under.suggestionEn).toBe('Add at least 2 CRAH units.');
  });

  it('the kW enough, the air not: units are added for the air, and it is the air that is said of', () => {
    // eleven Vertiv CW181: 1991 kW — 1810 kW with one out, the room load taken — and 73 m³/s of air for the 100 m³/s the hall
    // needs. Two 400 kW units (27.6 m³/s each) bring it to 129 m³/s — 101 with one of those out, the largest from then on
    const a = analyse(hall(of(11, 'vertiv-cw181'), POD01_CDUS_N1));
    const h = hallA(a);
    expect(h.crahCapacityKW - h.crahLargestUnitKW).toBeGreaterThanOrEqual(h.roomLoadKW!);
    expect(h.airflowPlacedM3s).toBeLessThan(h.airflowRequiredM3s);
    const byAir = Math.ceil((h.airflowRequiredM3s * 1.1 + flowOf('crah-generic-400') - h.airflowPlacedM3s) / flowOf('crah-generic-400'));
    expect(h.crahsToAdd).toBe(byAir);
    expect(h.crahsToAdd).toBe(2);
    expect(coolingIssues(a)).toEqual(['cooling-airflow-hall-a', 'cooling-crah-redundancy-hall-a']);
    const issue = a.issues.find((i) => i.id === 'cooling-crah-redundancy-hall-a')!;
    expect(issue.messageEn).toMatch(/^Example Hall 1: CRAH airflow 73 m³\/s does not meet N\+1 redundancy for the 100 m³\/s of air the hall needs\.$/);
    expect(issue.suggestionEn).toBe('Add 2 CRAH units of 400 kW.');
  });

  it('a redundancy sized by count (block-redundant): the units to add are the count missing', () => {
    const full = createReferenceProject({ pods: 1 }).project;
    full.cooling.crahRedundancy = 'block-redundant';
    const one = structuredClone(full);
    const crahIds = one.equipment.filter((e) => e.hallId === 'hall-a' && cat(e.catalogId).category === 'crah').map((e) => e.id);
    one.equipment = one.equipment.filter((e) => e.id !== crahIds[0]);
    const h = hallA(analyse(one));
    expect(h.crahsToAdd).toBe(h.crahsRequired - h.crahsPlaced);
    expect(h.crahsToAdd).toBeGreaterThan(0);
  });

  it('a pod of small CDUs under the load: the units to add are worked out from the kW missing', () => {
    // two 350 kW units for 1018 kW of liquid heat: two placed, two "required" — and under the load
    const a = analyse(hall(SIX_BY_400_AND_ONE_BY_30, ['cdu-row-l2l-350']));
    expect(pod01(a)).toMatchObject({ cdusPlaced: 2, cdusRequired: 2, cduCapacityKW: 700, cduLargestUnitKW: 350, cdusToAdd: 2 });
    expect(a.issues.find((i) => i.id === 'cooling-cdu-under-pod-01')!.suggestionEn).toBe('Add 2 CDUs.');
  });

  it('the pumps are each placed CDU\'s own', () => {
    // the same 2 × 2300 kW; pumps of 22 kW and of 30 kW (one of the two units runs)
    const quiet = analyse(hall(SIX_BY_400_AND_ONE_BY_30, ['vertiv-xdu2300']));
    const loud = analyse(hall(SIX_BY_400_AND_ONE_BY_30, ['vertiv-coolchip-cdu-2300']));
    expect(pod01(loud)).toEqual(pod01(quiet));
    expect(loud.cooling.pumpKW - quiet.cooling.pumpKW).toBeGreaterThanOrEqual(8);
    expect(loud.cooling.pumpKW - quiet.cooling.pumpKW).toBeLessThan(9);
  });

  it('a hall of one model is told as it was, in units: the units to add are the required count less the placed ones', () => {
    const a = analyse(createReferenceProject({ pods: 1 }).project);
    for (const h of a.cooling.perHall!) {
      expect(h.crahLargestUnitKW).toBe(h.crahsPlaced ? kwOf('crah-generic-400') : 0);
      expect(h.crahsToAdd).toBe(Math.max(0, h.crahsRequired - h.crahsPlaced));
    }
    // a hall of one model one unit short of N+1 is told in units, as it was
    const full = analyse(createReferenceProject({ pods: 1 }).project);
    const keep = hallA(full).crahsRequired - 1;
    const short = createReferenceProject({ pods: 1 }).project;
    const crahIds = short.equipment.filter((e) => e.hallId === 'hall-a' && cat(e.catalogId).category === 'crah').map((e) => e.id);
    expect(crahIds.length).toBeGreaterThan(keep);
    short.equipment = short.equipment.filter((e) => e.hallId !== 'hall-a' || cat(e.catalogId).category !== 'crah' || crahIds.indexOf(e.id) < keep);
    const shortA = analyse(short);
    expect(hallA(shortA)).toMatchObject({ crahsPlaced: keep, crahsToAdd: 1 });
    expect(shortA.issues.find((i) => i.id === 'cooling-crah-redundancy-hall-a')?.messageEn).toMatch(/CRAH units do not meet N\+1 redundancy \(\d+ required\)\.$/);
    // a pod of one model one unit short of N+1 likewise
    const pod = createReferenceProject({ pods: 1 }).project;
    const cduId = pod.equipment.find((x) => x.podId === 'pod-01' && cat(x.catalogId).category === 'cdu')!.id;
    pod.equipment = pod.equipment.filter((x) => x.id !== cduId);
    const podA = analyse(pod);
    expect(pod01(podA)).toMatchObject({ cdusToAdd: 1 });
    expect(podA.issues.find((i) => i.id === 'cooling-cdu-redundancy-pod-01')?.messageEn).toMatch(/^pod-01: 1 CDUs do not meet N\+1 redundancy \(2 required\)\.$/);
    for (const p of a.cooling.perPod ?? []) {
      expect(p.cduLargestUnitKW).toBe(p.cdusPlaced ? kwOf('cdu-row-l2l-1400') : 0);
      expect(p.cdusToAdd).toBe(Math.max(0, p.cdusRequired - p.cdusPlaced));
    }
  });
});
