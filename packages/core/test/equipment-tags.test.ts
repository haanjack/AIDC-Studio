// Equipment tags identify a rack within its hall: every deploy deliverable addresses a rack end as the TIA string
// `H<hall>.<tag>-U<u>` (cable schedule, IP plan, NOS configs, compute inventory) and looks the device up by that string.
// Two racks in one hall that share a tag collapse into one device — the cable ends of both resolve to a single rack — so the
// rule is kept where tags are made (uniqueEquipmentTag) and reported where it is already broken (imported / hand-edited files).
import { expect, it } from 'vitest';
import {
  addedEquipmentTag, analyzeProject, createGpuExampleProject, duplicateHall, equipmentTagTaken, findCatalogItem, planDevices,
  uniqueEquipmentTag, validateProject, type EquipmentInstance, type Project,
} from '../src/index.ts';

const tagIssues = (p: Project) => validateProject(p).filter((i) => i.id.startsWith('layout-tag-'));
/** Racks in the first hall that carry a switch (they get a TIA in the switch device list). */
function switchRacks(p: Project): EquipmentInstance[] {
  const hallId = p.halls[0].id;
  return p.equipment.filter((e) => e.hallId === hallId && findCatalogItem(e.catalogId)?.category === 'network-rack');
}
function withDuplicateTag(): { p: Project; first: EquipmentInstance; second: EquipmentInstance } {
  const p = createGpuExampleProject('gb300-nvl72', 288);
  const racks = switchRacks(p);
  const [first, second] = racks;
  const copy = structuredClone(p);
  copy.equipment.find((e) => e.id === second.id)!.tag = first.tag;
  return { p: copy, first, second };
}

it('generated projects keep one tag per hall, and the same tag in another hall is a different TIA', () => {
  const p = createGpuExampleProject('gb300-nvl72', 288);
  expect(tagIssues(p)).toEqual([]);
  const twin = duplicateHall(p, p.halls[0].id, { withLayout: true }).project;
  expect(tagIssues(twin)).toEqual([]);
  const tias = planDevices(twin, analyzeProject(twin)).flatMap((d) => (d.tia ? [d.tia] : []));
  expect(new Set(tias).size).toBe(tias.length);
});

it('two racks with one tag in a hall are reported as an error that names both racks', () => {
  const { p, first, second } = withDuplicateTag();
  // why it is an error: both racks' switch units get the same address, so the device list can no longer tell them apart
  const tias = planDevices(p, analyzeProject(p)).flatMap((d) => (d.tia ? [d.tia] : []));
  expect(new Set(tias).size).toBeLessThan(tias.length);
  expect(tagIssues(p)).toEqual([expect.objectContaining({ id: `layout-tag-duplicate-${second.id}`, severity: 'error', domain: 'layout', refs: [second.hallId, second.id, first.id] })]);
  // the same analysis carries the issue (the Issues panel reads analysis.issues)
  expect(analyzeProject(p).issues.map((i) => i.id)).toContain(`layout-tag-duplicate-${second.id}`);
});

it('three racks with one tag report each later rack; renaming one of them clears its issue', () => {
  const { p, first, second } = withDuplicateTag();
  const third = switchRacks(p)[2];
  p.equipment.find((e) => e.id === third.id)!.tag = first.tag;
  expect(tagIssues(p).map((i) => i.id).sort()).toEqual([`layout-tag-duplicate-${second.id}`, `layout-tag-duplicate-${third.id}`].sort());
  p.equipment.find((e) => e.id === third.id)!.tag = uniqueEquipmentTag(p, third.hallId, first.tag);
  expect(tagIssues(p).map((i) => i.id)).toEqual([`layout-tag-duplicate-${second.id}`]);
});

it('a blank tag is a warning on that rack', () => {
  const p = createGpuExampleProject('gb300-nvl72', 288);
  const [first, second] = switchRacks(p);
  p.equipment.find((e) => e.id === first.id)!.tag = '  ';
  expect(tagIssues(p)).toEqual([expect.objectContaining({ id: `layout-tag-blank-${first.id}`, severity: 'warning', domain: 'layout', refs: [first.hallId, first.id] })]);
  p.equipment.find((e) => e.id === second.id)!.tag = '';
  expect(tagIssues(p).map((i) => i.id)).toEqual([`layout-tag-blank-${first.id}`, `layout-tag-blank-${second.id}`]);
});

it('uniqueEquipmentTag returns the base when it is free and the first free numbered form otherwise', () => {
  const p = createGpuExampleProject('gb300-nvl72', 288);
  const hallId = p.halls[0].id;
  const [first, second] = switchRacks(p);
  const taken = first.tag;
  expect(equipmentTagTaken(p, hallId, taken)).toBe(true);
  expect(equipmentTagTaken(p, hallId, taken, first.id)).toBe(false);
  expect(equipmentTagTaken(p, 'other-hall', taken)).toBe(false);
  expect(equipmentTagTaken(p, hallId, 'FREE-TAG')).toBe(false);
  expect(uniqueEquipmentTag(p, hallId, 'FREE-TAG')).toBe('FREE-TAG');
  // the numbered forms are used when the base and its successors are taken
  p.equipment.find((e) => e.id === second.id)!.tag = `${taken}-2`;
  expect(uniqueEquipmentTag(p, hallId, taken)).toBe(`${taken}-3`);
  // nothing is written to the project
  expect(p.equipment.find((e) => e.id === first.id)!.tag).toBe(taken);
});

it('addedEquipmentTag numbers a new rack after the tags the hall uses and fills the gap a removal left', () => {
  const p = createGpuExampleProject('gb300-nvl72', 288);
  const hallId = p.halls[0].id;
  const otherHall = p.halls[1]?.id ?? 'another-hall';
  const item = { model: 'Test Mod' };
  const add = (tag: string, hall = hallId, id = `eq-${hall}-${tag}`) => { p.equipment.push({ ...structuredClone(switchRacks(p)[0]), id, hallId: hall, tag }); };
  expect(addedEquipmentTag(p, hallId, item)).toBe('TESTMOD-1');
  add('TESTMOD-1');
  // the same tag in another hall does not take a number here
  add('TESTMOD-1', otherHall, 'eq-other');
  expect(addedEquipmentTag(p, hallId, item)).toBe('TESTMOD-2');
  add('TESTMOD-2');
  expect(addedEquipmentTag(p, hallId, item)).toBe('TESTMOD-3');
  // remove TESTMOD-1, place again: the gap is used, and the new tag is still unique in the hall
  p.equipment = p.equipment.filter((e) => e.tag !== 'TESTMOD-1');
  const again = addedEquipmentTag(p, hallId, item);
  expect(again).toBe('TESTMOD-1');
  add(again);
  const tags = p.equipment.filter((e) => e.hallId === hallId).map((e) => e.tag);
  expect(new Set(tags).size).toBe(tags.length);
  expect(tagIssues(p)).toEqual([]);
  // an item without a model still gets a usable tag
  expect(addedEquipmentTag(p, hallId, { model: '' })).toBe('EQ-1');
});
