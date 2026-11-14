import * as THREE from 'three';
import type { Containment, Hall, ReviewCamera } from '@aidc/core';

function inside(x: number, y: number, polygon: { x: number; y: number }[]) {
  let result = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > y) !== (b.y > y) && x < (b.x - a.x) * (y - a.y) / (b.y - a.y) + a.x) result = !result;
  }
  return result;
}

/** Select an eye-height entrance from the current view; never shrink the engineering geometry. */
export function nativeInteriorCamera(root: THREE.Object3D, source: ReviewCamera, hall: Hall, containments: Containment[] = []): ReviewCamera {
  if (hall.clearHeight < 1.9) throw new Error('This hall is too low for an eye-height walkthrough.');
  const boxes: THREE.Box3[] = [];
  root.updateWorldMatrix(true, true);
  root.traverse(node => {
    if (!(node instanceof THREE.InstancedMesh) || !node.userData.pick) return;
    node.geometry.computeBoundingBox();
    for (let i = 0; i < node.count; i++) {
      const matrix = new THREE.Matrix4(); node.getMatrixAt(i, matrix); matrix.premultiply(node.matrixWorld);
      const box = node.geometry.boundingBox!.clone().applyMatrix4(matrix);
      if (box.min.y < 1.8 && box.max.y > .02) boxes.push(box);
    }
  });
  for (const containment of containments) {
    const { x, y, w, d } = containment.rect, thickness = .06;
    const add = (x0: number, y0: number, x1: number, y1: number) => boxes.push(new THREE.Box3(new THREE.Vector3(x0, 0, -y1), new THREE.Vector3(x1, containment.height, -y0)));
    if (w >= d || containment.endDoors) { add(x, y - thickness, x + w, y + thickness); add(x, y + d - thickness, x + w, y + d + thickness); }
    if (d > w || containment.endDoors) { add(x - thickness, y, x + thickness, y + d); add(x + w - thickness, y, x + w + thickness, y + d); }
  }
  const radius = .23;
  const free = (x: number, z: number) => {
    if (x < radius || x > hall.width - radius || z > -radius || z < -hall.depth + radius) return false;
    for (let i = 0; i < 8; i++) {
      const px = x + Math.cos(i * Math.PI / 4) * radius, py = -z + Math.sin(i * Math.PI / 4) * radius;
      if (hall.outline?.length && !inside(px, py, hall.outline) || hall.holes?.some(h => inside(px, py, h))) return false;
    }
    return !boxes.some(b => x > b.min.x - radius && x < b.max.x + radius && z > b.min.z - radius && z < b.max.z + radius);
  };
  const position = new THREE.Vector3().fromArray(source.position), direction = new THREE.Vector3().fromArray(source.target).sub(position);
  if (position.y > .8 && position.y < hall.clearHeight - .1 && free(position.x, position.z)) return structuredClone(source);
  const aim = position.clone();
  if (Math.abs(direction.y) > 1e-6) {
    const t = (1.7 - position.y) / direction.y;
    if (t > 0) aim.addScaledVector(direction, t);
  }
  aim.x = THREE.MathUtils.clamp(aim.x, radius, hall.width - radius);
  aim.z = THREE.MathUtils.clamp(aim.z, -hall.depth + radius, -radius);
  aim.y = 1.7;
  direction.y = 0;
  if (direction.lengthSq() < 1e-6) direction.set(1, 0, 0);
  direction.normalize();
  const directions = [0, Math.PI / 4, -Math.PI / 4, Math.PI / 2, -Math.PI / 2, Math.PI].map(angle => direction.clone().applyAxisAngle(new THREE.Vector3(0, 1, 0), angle));
  const entranceDirection = (point: THREE.Vector3) => directions.find(dir => free(point.x, point.z) && [.5, 1, 2, 3].every(distance => free(point.x + dir.x * distance, point.z + dir.z * distance)));
  let selected: THREE.Vector3 | undefined;
  let heading = entranceDirection(aim);
  if (heading) selected = aim;
  for (let ring = 1; !selected && ring <= Math.min(200, Math.ceil(Math.hypot(hall.width, hall.depth) * 2)); ring++) {
    const count = Math.min(96, Math.ceil(2 * Math.PI * ring));
    for (let i = 0; i < count; i++) {
      const x = aim.x + Math.cos(i * 2 * Math.PI / count) * ring * .5, z = aim.z + Math.sin(i * 2 * Math.PI / count) * ring * .5;
      const point = new THREE.Vector3(x, 1.7, z), candidateDirection = entranceDirection(point);
      if (candidateDirection) { selected = point; heading = candidateDirection; break; }
    }
  }
  if (!selected) throw new Error('No clear eye-height entrance was found in this hall.');
  return { ...source, position: selected.toArray(), target: selected.clone().addScaledVector(heading!, 3).toArray(), up: [0, 1, 0] };
}
