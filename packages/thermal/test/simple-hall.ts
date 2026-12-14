import { createReferenceProject, findCatalogItem } from '../../core/src/index.ts';

export interface SimpleHall {
  hallW?: number; hallD?: number; clearH?: number; plenumH?: number;
  rackKW?: number; rackFlow?: number; rackLiquid?: number; crahKW?: number; crahFlow?: number; includeCrah?: boolean;
  /** the rack's width and where it stands */
  rackW?: number; rackX?: number;
  /** blanking panels installed on the rack (defaults to true) */
  blanking?: boolean;
  /** a full-height wall across the hall, between the cooler and the rack */
  partition?: boolean;
}

/**
 * A hall small enough to solve in a test: a plain box with one rack at its centre, front to −y, and one CRAH facing it —
 * with whatever power and airflow the test asks for, through catalog items made for the occasion.
 */
export function simpleHall(opts: SimpleHall = {}) {
  const { project } = createReferenceProject({ pods: 1, racksPerRow: 1, calibrate: false });
  const hall = project.halls[0];
  hall.width = opts.hallW ?? 10;
  hall.depth = opts.hallD ?? 10;
  hall.clearHeight = opts.clearH ?? 4;
  hall.ceilingPlenumHeight = opts.plenumH ?? 0;
  hall.raisedFloorHeight = 0;
  hall.keepouts = opts.partition ? [{ id: 'wall', kind: 'other', rect: { x: 0, y: 3, w: hall.width, d: 0.5 } }] : [];
  hall.outline = undefined;
  hall.holes = undefined;
  project.containments = [];
  project.reservations = [];
  project.cooling.supplyAirC = 20;

  const rack = structuredClone(project.equipment.find(e => findCatalogItem(e.catalogId)?.category === 'gpu-rack')!);
  const crah = structuredClone(project.equipment.find(e => findCatalogItem(e.catalogId)?.category === 'crah')!);
  Object.assign(rack, { id: 'rack-1', tag: 'R1', position: { x: opts.rackX ?? 5, y: 5 }, rotationDeg: 180, loadFactor: 1, blanking: opts.blanking ?? true, meta: {} });
  Object.assign(crah, { id: 'crah-1', tag: 'C1', position: { x: 5, y: 1.5 }, rotationDeg: 0, meta: {} });
  if (opts.rackKW !== undefined || opts.rackFlow !== undefined || opts.rackLiquid !== undefined) {
    const item = structuredClone(findCatalogItem(rack.catalogId)!);
    item.id = 'custom-rack-1';
    item.power = { ...item.power!, nameplateKW: opts.rackKW ?? 20 };
    if (opts.rackW !== undefined) item.dims = { ...item.dims, w: opts.rackW };
    item.cooling = { ...item.cooling!, liquidFraction: opts.rackLiquid ?? 0, airflowM3s: opts.rackFlow ?? 1.5, maxInletC: 35 };
    rack.catalogId = item.id;
    project.catalogExtensions = [...(project.catalogExtensions ?? []), item];
  }
  if (opts.crahKW !== undefined || opts.crahFlow !== undefined) {
    const item = structuredClone(findCatalogItem(crah.catalogId)!);
    item.id = 'custom-crah-1';
    item.capacity = { ...item.capacity, coolingKW: opts.crahKW ?? 100, airflowM3s: opts.crahFlow ?? 2.0 };
    crah.catalogId = item.id;
    project.catalogExtensions = [...(project.catalogExtensions ?? []), item];
  }
  project.equipment = opts.includeCrah === false ? [rack] : [rack, crah];
  return { project, hallId: hall.id, rack, crah };
}
