import * as THREE from 'three';

export interface PipeSpan {
  a: THREE.Vector3;
  b: THREE.Vector3;
  radius: number;
  circuit: string;
  // Dedicated hoses may touch without sharing a junction.
  separate?: string;
}

type Ring = { center: THREE.Vector3; tangent: THREE.Vector3; radius: number };
const positionKey = (p: THREE.Vector3) => p.toArray().map(value => value.toFixed(5)).join(',');
const SIDES = 16;

/** Render the outside surface of each span, with paired half elbows at two-way corners. */
export function pipeTubeParts<T extends PipeSpan>(input: readonly T[]) {
  const endpoints = new Map<string, T[]>();
  const axes = ['x','y','z'] as const;
  type Axis = typeof axes[number];
  const lines = new Map<string,{axis: Axis; spans: T[]}>();
  const spans: T[] = [];
  for (const span of input) {
    if (span.a.distanceToSquared(span.b) <= 1e-10 || positionKey(span.a) === positionKey(span.b)) continue;
    const varying = axes.filter(axis => Math.abs(span.a[axis]-span.b[axis])>1e-5);
    if (span.separate || varying.length!==1) {
      spans.push(span);
      continue;
    }
    const axis = varying[0];
    const key = JSON.stringify([span.circuit,axis,...axes.filter(fixed=>fixed!==axis).map(fixed=>span.a[fixed].toFixed(5))]);
    const line = lines.get(key);
    if (line) line.spans.push(span);
    else lines.set(key,{axis,spans:[span]});
  }
  // Repeated CDU links can retrace part of a header. Draw each shared
  // interval once, with the same largest-bore rule as the hydraulic graph.
  for (const {axis,spans: line} of lines.values()) {
    if (line.length===1) {
      spans.push(line[0]);
      continue;
    }
    const breaks = [...new Set(line.flatMap(span=>[span.a[axis],span.b[axis]]))].sort((a,b)=>a-b);
    for (let i=1;i<breaks.length;i++) {
      const lo=breaks[i-1],hi=breaks[i];
      if(hi-lo<=1e-5)continue;
      let cover:T|undefined;
      for (const candidate of line) if (
        Math.min(candidate.a[axis],candidate.b[axis])<=lo+1e-6 &&
        Math.max(candidate.a[axis],candidate.b[axis])>=hi-1e-6 &&
        (!cover||candidate.radius>cover.radius)
      ) cover=candidate;
      if (!cover) continue;
      const a=cover.a.clone(),b=cover.b.clone(),ascending=a[axis]<=b[axis];
      a[axis]=ascending?lo:hi;
      b[axis]=ascending?hi:lo;
      spans.push({...cover,a,b});
    }
  }
  const key = (span: T, at: THREE.Vector3) => JSON.stringify([span.circuit, span.separate, positionKey(at)]);
  for (const span of spans) for (const at of [span.a, span.b]) {
    const id = key(span, at);
    const connected = endpoints.get(id);
    if (connected) connected.push(span);
    else endpoints.set(id, [span]);
  }
  return spans.map(span => {
    const atEnd = (at: THREE.Vector3, otherEnd: THREE.Vector3, start: boolean) => {
      const connected = endpoints.get(key(span, at))!;
      const direction = at.clone().sub(otherEnd).normalize();
      const outward = start ? direction.clone().negate() : direction;
      const ring: Ring = { center: at, tangent: outward, radius: span.radius };
      const makeRings = () => {
        if (connected.length !== 2) return [ring];
        const next = connected.find(candidate => candidate !== span);
        if (!next) return [ring];
        const nextEnd = positionKey(next.a) === positionKey(at) ? next.b : next.a;
        const nextDirection = nextEnd.clone().sub(at).normalize();
        const alignment = direction.dot(nextDirection);
        if (alignment < -.999 || alignment > .999) return [ring];
        const trim = Math.min(Math.max(span.radius, next.radius) * 1.6, at.distanceTo(otherEnd) * .45, at.distanceTo(nextEnd) * .45);
        // Tight offsets still get a joined miter, since an elbow of this size
        // would have an inside radius below zero.
        const jointRadius = (span.radius + next.radius) / 2;
        if (trim < jointRadius * Math.sqrt((1 - alignment) / (1 + alignment))) {
          const tangent = direction.clone().add(nextDirection).normalize();
          return [{ ...ring, tangent: start ? tangent.negate() : tangent, radius: jointRadius }];
        }
        const near = at.clone().addScaledVector(direction, -trim);
        const far = at.clone().addScaledVector(nextDirection, trim);
        const arc = new THREE.QuadraticBezierCurve3(near, at, far);
        const rings = [0, .125, .25, .375, .5].map(t => {
          const tangent = direction.clone().lerp(nextDirection,t).normalize();
          return { center: arc.getPoint(t), tangent: start ? tangent.negate() : tangent, radius: THREE.MathUtils.lerp(span.radius, next.radius, t) };
        });
        return start ? rings.reverse() : rings;
      };
      // A branch may terminate on the interior of an orthogonal header.
      // Its end is inside the trunk and must not carry a visible disk.
      const joinsHeader = !span.separate && connected.length===1 && axes.some(axis=>{
        const id=JSON.stringify([span.circuit,axis,...axes.filter(fixed=>fixed!==axis).map(fixed=>at[fixed].toFixed(5))]);
        return lines.get(id)?.spans.some(trunk=>at[axis]>Math.min(trunk.a[axis],trunk.b[axis])+1e-6
          && at[axis]<Math.max(trunk.a[axis],trunk.b[axis])-1e-6);
      });
      return { rings: makeRings(), cap: connected.length === 1 && !joinsHeader };
    };
    const start = atEnd(span.a, span.b, true);
    const end = atEnd(span.b, span.a, false);
    const geometry = tubeGeometry(start.rings, end.rings, start.cap, end.cap);
    return { span, geometry };
  });
}

function baseFrame(tangent: THREE.Vector3): { side: THREE.Vector3; up: THREE.Vector3 } {
  const reference = Math.abs(tangent.y) > .9999 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const side = reference.cross(tangent).normalize();
  const up = tangent.clone().cross(side).normalize();
  return { side, up };
}

function transportFrame(prevSide: THREE.Vector3, tangent: THREE.Vector3): { side: THREE.Vector3; up: THREE.Vector3 } {
  const projected = prevSide.clone().addScaledVector(tangent, -prevSide.dot(tangent));
  if (projected.lengthSq() < 1e-10) return baseFrame(tangent);
  const side = projected.normalize();
  const up = tangent.clone().cross(side).normalize();
  return { side, up };
}

function ringVertices(ring: Ring, frame: { side: THREE.Vector3; up: THREE.Vector3 }) {
  return Array.from({ length: SIDES }, (_, index) => {
    const angle = index * Math.PI * 2 / SIDES;
    const normal = frame.side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(frame.up, Math.sin(angle));
    return { point: ring.center.clone().addScaledVector(normal, ring.radius), normal };
  });
}

function tubeGeometry(startRings: Ring[], endRings: Ring[], capStart: boolean, capEnd: boolean) {
  const rings = [...startRings, ...endRings];
  const positions: number[] = [], normals: number[] = [];
  // Parallel-transport frames inward from each outer elbow seam so vertical-to-horizontal elbows never flip 180° or twist 90°,
  // while both outer seams keep the exact deterministic orientation expected by adjacent pipe halves.
  const startFrames: { side: THREE.Vector3; up: THREE.Vector3 }[] = [];
  for (let i = 0; i < startRings.length; i++) {
    startFrames.push(i === 0 ? baseFrame(startRings[0].tangent) : transportFrame(startFrames[i - 1].side, startRings[i].tangent));
  }
  const endFrames: { side: THREE.Vector3; up: THREE.Vector3 }[] = new Array(endRings.length);
  for (let i = endRings.length - 1; i >= 0; i--) {
    endFrames[i] = i === endRings.length - 1 ? baseFrame(endRings[i].tangent) : transportFrame(endFrames[i + 1].side, endRings[i].tangent);
  }
  const frames = [...startFrames, ...endFrames];
  const vertices = rings.map((ring, idx) => ringVertices(ring, frames[idx]));
  // Across the straight barrel junction between startRings and endRings, align vertex indices by nearest integer multiple of 2π/SIDES.
  const seamIdx = startRings.length;
  let barrelShift = 0;
  if (seamIdx > 0 && seamIdx < rings.length) {
    const sf = startFrames[seamIdx - 1];
    const ef = endFrames[0];
    const angle = Math.atan2(ef.side.dot(sf.up), ef.side.dot(sf.side));
    barrelShift = ((Math.round(angle / (Math.PI * 2 / SIDES)) % SIDES) + SIDES) % SIDES;
  }
  const vertex = (point: THREE.Vector3, normal: THREE.Vector3) => {
    positions.push(point.x, point.y, point.z);
    normals.push(normal.x, normal.y, normal.z);
  };
  const face = (...triangle: (typeof vertices)[number]) => {
    for (const {point, normal} of triangle) vertex(point, normal);
  };
  for (let i = 1; i < rings.length; i++) {
    const shift = i === seamIdx ? barrelShift : 0;
    const a = vertices[i - 1], b = vertices[i];
    for (let side = 0; side < SIDES; side++) {
      const a0 = (side + shift) % SIDES;
      const a1 = (a0 + 1) % SIDES;
      const b1 = (side + 1) % SIDES;
      face(a[a0], a[a1], b[side]);
      face(a[a1], b[b1], b[side]);
    }
  }
  for (const [index, capped, reverse] of [[0, capStart, true], [rings.length - 1, capEnd, false]] as const) {
    if (!capped) continue;
    const ring = rings[index], normal = ring.tangent.clone().multiplyScalar(reverse ? -1 : 1);
    for (let side = 0; side < SIDES; side++) {
      const next = (side + 1) % SIDES;
      vertex(ring.center, normal);
      vertex(vertices[index][reverse ? next : side].point, normal);
      vertex(vertices[index][reverse ? side : next].point, normal);
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(positions,3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(normals,3));
}
