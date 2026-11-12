import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { metricSurfaceUV, type IndustrialPart } from './industrialGeometry.ts';
import { roundedPath } from '../cableGeometry.ts';

/** Open wire basket, including horizontal elbows. The supplied curve is the deck centreline.
 * Vertical risers require a separate asset; rejecting them avoids twisting the service channel.
 */
export function wireBasketGeometry(path: THREE.Curve<THREE.Vector3>, width: number, height: number, detailed = true): IndustrialPart[] {
  if (![width, height, path.getLength()].every(v => Number.isFinite(v) && v > 0)) throw new Error('Invalid basket dimensions');
  const length = path.getLength(), segments = Math.min(240, Math.max(8, Math.ceil(length / .05)));
  const radius = Math.min(.003, width / 20, height / 12), pieces: THREE.BufferGeometry[] = [];
  const frame = (u: number) => {
    const tangent = path.getTangentAt(u).normalize();
    if (Math.abs(tangent.y) > .01) throw new Error('Wire basket expects a horizontal centreline');
    return { center: path.getPointAt(u), normal: new THREE.Vector3(-tangent.z, 0, tangent.x).normalize() };
  };
  const rail = (offset: number, elevation: number) => {
    const points = Array.from({ length: segments + 1 }, (_, i) => {
      const { center, normal } = frame(i / segments);
      return center.addScaledVector(normal, offset).add(new THREE.Vector3(0, elevation, 0));
    });
    pieces.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), segments, radius, detailed ? 8 : 5, false));
  };
  const lanes = Math.max(2, Math.min(16, Math.ceil(width / .05)));
  for (let i = 0; i <= lanes; i++) rail(-width / 2 + radius + (width - radius * 2) * i / lanes, radius);
  for (const side of [-1, 1]) for (const y of [height / 2, height - radius]) rail(side * (width / 2 - radius), y);
  const ribs = Math.min(300, Math.max(2, Math.ceil(length / (detailed ? .12 : .24)) + 1));
  for (let i = 0; i < ribs; i++) {
    const { center, normal } = frame(i / (ribs - 1));
    const left = center.clone().addScaledVector(normal, -width / 2 + radius), right = center.clone().addScaledVector(normal, width / 2 - radius);
    const points = [left.clone().add(new THREE.Vector3(0, height - radius, 0)), left.clone().add(new THREE.Vector3(0, radius, 0)), right.clone().add(new THREE.Vector3(0, radius, 0)), right.clone().add(new THREE.Vector3(0, height - radius, 0))];
    pieces.push(new THREE.TubeGeometry(roundedPath(points, .012), 12, radius, detailed ? 8 : 5, false));
  }
  const geometry = metricSurfaceUV(mergeGeometries(pieces, false)!); pieces.forEach(g => g.dispose());
  geometry.userData = { asset: 'wire-basket-tray', openings: true, nominalWidthM: width, nominalHeightM: height };
  return [{ material: 'tray', geometry }];
}
