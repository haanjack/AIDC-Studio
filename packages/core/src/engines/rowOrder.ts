import type { EquipmentInstance } from '../model/types.ts';

/** Where a rack stands, row by row: across the rows, along its row, then its tag. */
export type Place = [across: number, along: number, tag: string];
export const comparePlaces = (a: Place, b: Place): number => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]);

/** the first of places, row by row (none given: a place after every other) */
export const firstPlace = (places: Iterable<Place>): Place => {
  let first: Place | null = null;
  for (const k of places) if (!first || comparePlaces(k, first) < 0) first = k;
  return first ?? [Infinity, 0, ''];
};

/** Which way the rows of these racks run: as the layout reads it for its rows (layout/rows.ts — a rack turned 0° or 180° stands
 *  in a row along x, one turned 90° or 270° in a row along y), by the majority, so that one rack turned another way moves nothing.
 *  (The rows themselves are not read: their axis is the first member's rotation, so a rack turned in its row turns them.) */
export function rowsRunAlongY(racks: readonly EquipmentInstance[]): boolean {
  let alongX = 0, alongY = 0;
  for (const e of racks) {
    if ((e.rotationDeg ?? 0) % 180 === 0) alongX++;
    else alongY++;
  }
  return alongY > alongX;
}

/** where the rack stands, row by row, given which way the rows run (rowsRunAlongY) */
export const rackPlace = (rowsAlongY: boolean, e: EquipmentInstance): Place =>
  [rowsAlongY ? e.position.x : e.position.y, rowsAlongY ? e.position.y : e.position.x, e.tag];
