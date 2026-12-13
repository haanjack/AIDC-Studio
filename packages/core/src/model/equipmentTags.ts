// Equipment tags identify a rack within its hall. Every deploy deliverable addresses a rack end with the TIA string
// `H<hall>.<tag>-U<u>` (cable schedule, IP plan, NOS configs, compute inventory) and looks the device up by that string, so two
// racks in one hall must not share a tag: both get the same address and the later one takes over every cable end of the pair.
// Tags are free text in the layout editor, so the rule is kept where a tag is made or changed (here, equipmentTagTaken /
// uniqueEquipmentTag) and reported where it is already broken (engines/validate.ts, for imported and hand-edited files).
import type { CatalogItem, EquipmentInstance, Id, Project } from './types.ts';

/** True when a rack of the hall other than `exceptId` already carries `tag` (exact match — the deliverable lookups are exact too). */
export function equipmentTagTaken(project: Pick<Project, 'equipment'>, hallId: Id, tag: string, exceptId?: Id): boolean {
  return project.equipment.some((e: EquipmentInstance) => e.hallId === hallId && e.id !== exceptId && e.tag === tag);
}

/**
 * `base` when no rack of the hall carries it, else the first free `base-2`, `base-3`, … — for a rack that is about to be added.
 * The numbered forms are distinct strings and only finitely many tags are taken, so the search always ends.
 */
export function uniqueEquipmentTag(project: Pick<Project, 'equipment'>, hallId: Id, base: string): string {
  for (let n = 1; ; n++) {
    const tag = n === 1 ? base : `${base}-${n}`;
    if (!equipmentTagTaken(project, hallId, tag)) return tag;
  }
}

/**
 * Tag for a rack that is about to be added from the catalog: the first eight characters of the model (without spaces, upper case)
 * and the first number the hall does not use yet — so placing after a removal fills the gap instead of reusing the removed tag.
 */
export function addedEquipmentTag(project: Pick<Project, 'equipment'>, hallId: Id, item: Pick<CatalogItem, 'model'>): string {
  const prefix = item.model.replace(/\s+/g, '').slice(0, 8).toUpperCase() || 'EQ';
  let n = 1;
  while (equipmentTagTaken(project, hallId, `${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}
