import { frontVector, primAabb, regionContainsPolyline, type Dims, type EquipmentInstance, type HallPrims, type Region, type Vec3 } from '@aidc/core';
import { Box3, Ray, Vector3 } from 'three';

const EYE_CLEARANCE_M = 0.2;
const MIN_FACE_DISTANCE_M = 0.35;
const MAX_INSPECTION_FOV = 110;
const SOLIDS = new Set(['rack', 'unit', 'wall', 'column', 'partition', 'door', 'containment-panel', 'containment-roof']);

export interface CameraObstacles {
  prims: HallPrims | null;
  containment: boolean;
}

/** Fraction of a hall-local movement available before approaching a solid. */
export function cameraTravelFraction(from: Vec3, to: Vec3, geometry: CameraObstacles, ignoreEquipmentId?: string): number {
  if (!geometry.prims) return 1;
  const origin = new Vector3(from.x, from.y, from.z);
  const direction = new Vector3(to.x, to.y, to.z).sub(origin);
  const length = direction.length();
  if (length < 1e-6) return 1;
  const ray = new Ray(origin, direction.divideScalar(length));
  const box = new Box3();
  const hit = new Vector3();
  let limit = length;
  const { index, prims } = geometry.prims;
  const padding = EYE_CLEARANCE_M;
  const candidates = index.query({
    x: Math.min(from.x, to.x) - padding,
    y: Math.min(from.y, to.y) - padding,
    w: Math.abs(to.x - from.x) + 2 * padding,
    d: Math.abs(to.y - from.y) + 2 * padding,
  });
  for (const i of candidates) {
    const prim = prims[i];
    if (!SOLIDS.has(prim.emitter) || (ignoreEquipmentId && prim.refId === ignoreEquipmentId)) continue;
    if (!geometry.containment && prim.layer.startsWith('containment-')) continue;
    const { min, max } = primAabb(prim);
    box.min.set(min.x - padding, min.y - padding, min.z - padding);
    box.max.set(max.x + padding, max.y + padding, max.z + padding);
    if (box.containsPoint(origin)) return 0;
    if (ray.intersectBox(box, hit)) {
      const distance = origin.distanceTo(hit);
      if (distance <= limit) limit = Math.max(0, distance - 0.001);
    }
  }
  return limit / length;
}

/** Frame the requested face from the clear part of its aisle. Distances are measured from the cabinet face. */
export function rackFrontView(
  equipment: EquipmentInstance,
  dims: Dims,
  hall: Region,
  geometry: CameraObstacles,
  aspect: number,
  fovDeg: number,
  face: 'front' | 'rear',
) {
  const outward = frontVector(equipment.rotationDeg + (face === 'rear' ? 180 : 0));
  const target = { ...equipment.position, z: (equipment.elevation ?? 0) + dims.h / 2 };
  const atDistance = (distance: number): Vec3 => ({
    x: target.x + outward.x * (dims.d / 2 + distance),
    y: target.y + outward.y * (dims.d / 2 + distance),
    z: target.z,
  });
  const faceCenter = atDistance(0);
  const fitHalf = Math.max(dims.h * 0.58, dims.w * 0.62 / Math.max(0.1, aspect));
  const preferred = fitHalf / Math.tan(fovDeg * Math.PI / 360) + 0.15;
  let distance = preferred * cameraTravelFraction(faceCenter, atDistance(preferred), geometry, equipment.id);
  if (!regionContainsPolyline(hall, [faceCenter, atDistance(distance + EYE_CLEARANCE_M)])) {
    // Keep the sightline inside the hall even where an outline has a recess or a hole.
    let lower = 0;
    let upper = distance;
    for (let i = 0; i < 16; i++) {
      const test = (lower + upper) / 2;
      if (regionContainsPolyline(hall, [faceCenter, atDistance(test + EYE_CLEARANCE_M)])) lower = test;
      else upper = test;
    }
    distance = lower;
  }
  if (distance < MIN_FACE_DISTANCE_M) return undefined;
  const fov = Math.min(MAX_INSPECTION_FOV, Math.max(fovDeg, 360 / Math.PI * Math.atan(fitHalf / distance)));
  return { position: atDistance(distance), target, fov };
}
