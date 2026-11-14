import type { Hall } from '../model/types.ts';
import { resolveVerticals } from './datums.ts';
import { primAabb, type Prim } from './prims.ts';

/** All elevations use finished floor = 0, the same datum as equipment and CFD.
 * This is an envelope/budget review; spatial clash detection and underfloor CFD are separate. */
export function hallHeightProfile(hall: Hall, prims: readonly Prim[]) {
  const raisedFloorM = Math.max(0,hall.raisedFloorHeight ?? 0), plenumM = Math.max(0,hall.ceilingPlenumHeight ?? 0);
  const rackPrims = prims.filter(p => p.emitter === 'rack');
  const rackTopM = rackPrims.reduce((h,p) => Math.max(h,primAabb(p).max.z),0);
  const rackHeightM = rackPrims.reduce((h,p) => { const box=primAabb(p); return Math.max(h,box.max.z-box.min.z); },0);
  const equipmentTopM = prims.reduce((h,p) => p.emitter === 'unit' ? Math.max(h,primAabb(p).max.z) : h,rackTopM);
  const verticals = resolveVerticals(hall,rackHeightM || undefined);
  const servicePrims = prims.filter(p => ['tray','busway','circuit','pipe','light'].includes(p.emitter));
  const services = servicePrims.map(p => { const box = primAabb(p); return { id:p.id,kind:p.emitter,bottomM:box.min.z,topM:box.max.z }; });
  const serviceTopM = services.reduce((h,s) => Math.max(h,s.topM),0);
  const upperSlabM = hall.verticals?.upperSlabThicknessM ?? verticals.slabThicknessM;
  const requiredStructuralHeightM = raisedFloorM+hall.clearHeight+plenumM+upperSlabM;
  const structuralHeightM = hall.verticals?.structuralFloorToFloorM;
  return {
    datum:'finished-floor' as const, floorM:0, slabTopM:-raisedFloorM, slabBottomM:-raisedFloorM-verticals.slabThicknessM,
    raisedFloorM, clearHeightM:hall.clearHeight, plenumM, deckUndersideM:hall.clearHeight+plenumM,
    lowerSlabM:verticals.slabThicknessM, upperSlabM, upperSlabEstimated:hall.verticals?.upperSlabThicknessM === undefined,
    requiredStructuralHeightM, structuralHeightM,
    structuralMarginM:structuralHeightM === undefined ? undefined : structuralHeightM-requiredStructuralHeightM,
    rackTopM,equipmentTopM,serviceTopM,services,maintenanceM:verticals.topClearanceM,
    serviceClearanceM:hall.clearHeight-serviceTopM,
    equipmentDeficitM:Math.max(0,equipmentTopM-hall.clearHeight),
    serviceDeficitM:Math.max(0,serviceTopM+verticals.topClearanceM-hall.clearHeight),
    roomAirDomainM:hall.clearHeight,
    withReturnPlenumDomainM:hall.clearHeight+plenumM,
  };
}
