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
    const geometry = tubeGeometry([...start.rings, ...end.rings], start.cap, end.cap);
    return { span, geometry };
  });
}

function tubeGeometry(rings: Ring[], capStart: boolean, capEnd: boolean) {
  const positions: number[] = [], normals: number[] = [];
  const vertices = rings.map(({center, tangent, radius}) => {
    // Both halves use the same reference plane, including when oriented in reverse.
    const reference = Math.abs(tangent.y) > .9999 ? new THREE.Vector3(1,0,0) : new THREE.Vector3(0,1,0);
    const side = reference.cross(tangent).normalize();
    const up = tangent.clone().cross(side);
    return Array.from({length: SIDES}, (_, index) => {
      const angle = index * Math.PI * 2 / SIDES;
      const normal = side.clone().multiplyScalar(Math.cos(angle)).addScaledVector(up, Math.sin(angle));
      return { point: center.clone().addScaledVector(normal,radius), normal };
    });
  });
  const vertex = (point: THREE.Vector3, normal: THREE.Vector3) => {
    positions.push(point.x, point.y, point.z);
    normals.push(normal.x, normal.y, normal.z);
  };
  const face = (...triangle: (typeof vertices)[number]) => {
    for (const {point, normal} of triangle) vertex(point, normal);
  };
  for (let i = 1; i < rings.length; i++) for (let side = 0; side < SIDES; side++) {
    const next = (side + 1) % SIDES;
    const a = vertices[i-1], b = vertices[i];
    face(a[side], a[next], b[side]);
    face(a[next], b[next], b[side]);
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
