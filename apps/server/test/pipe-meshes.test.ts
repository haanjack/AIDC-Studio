import * as THREE from 'three';
import {expect, it} from 'vitest';
import {pipePrimsFromNetwork, type PipeNetwork, type Prim, type Vec3} from '../../../packages/core/src/index.ts';
import {pipeParts} from '../../web/src/viewer/geometry/primMeshes.ts';

const view = (p: Vec3) => new THREE.Vector3(p.x, p.z, -p.y);

it.each([
  [{x: 1, y: 2, z: 3}, {x: 4, y: 2, z: 3}],
  [{x: 4, y: 2, z: 3}, {x: 1, y: 2, z: 3}],
  [{x: 1, y: 2, z: 3}, {x: 1, y: 5, z: 3}],
  [{x: 1, y: 5, z: 3}, {x: 1, y: 2, z: 3}],
  [{x: 1, y: 2, z: 3}, {x: 1, y: 2, z: 5}],
  [{x: 1, y: 2, z: 5}, {x: 1, y: 2, z: 3}],
  [{x: 1, y: 2, z: 3}, {x: 2, y: 3, z: 4}],
])('closes both pipe ends for %j → %j', (a, b) => {
  const prim: Prim = {id: 'pipe:test', emitter: 'pipe', cls: 'IN-overhead', shape: 'tube',
    a, b, halfW: .045, halfH: .045, layer: 'pipes', system: 'cdu-return'};
  const part = pipeParts([prim])[0], material = new THREE.MeshBasicMaterial({side: THREE.FrontSide});
  try {
    const mesh = new THREE.Mesh(part.g, material);
    mesh.updateMatrixWorld();
    const axis = view(b).sub(view(a)).normalize();
    for (const [end, direction] of [[view(a), axis], [view(b), axis.clone().negate()]] as const) {
      const ray = new THREE.Raycaster(end.clone().addScaledVector(direction, -.2), direction, 0, .3);
      const hits = ray.intersectObject(mesh);
      expect(hits.length, 'An axial ray passes through the open pipe').toBeGreaterThan(0);
      expect(hits[0].distance).toBeCloseTo(.2, 5);
      expect(hits[0].point.distanceTo(end)).toBeLessThan(1e-5);
      expect(hits[0].face!.normal.dot(direction)).toBeLessThan(-.999);
    }
  } finally {part.g.dispose(); material.dispose();}
});

const network = (): PipeNetwork => ({hallId: 'hall', runs: [{id: 'return', hallId: 'hall', system: 'tcs-return',
  kind: 'header', dnMM: 80, cduIds: ['cdu'], points: [{x: 1, y: 2, z: 3}, {x: 5, y: 2, z: 3}]}],
  fittings: [
    {id: 'attached', kind: 'isolation-valve', runId: 'return', at: {x: 2, y: 2, z: 3}},
    {id: 'detached', kind: 'isolation-valve', runId: 'return', at: {x: 2, y: 2, z: 4}},
    {id: 'missing-run', kind: 'strainer', runId: 'missing', at: {x: 2, y: 2, z: 3}},
    {id: 'unbound', kind: 'strainer', at: {x: 2, y: 2, z: 3}},
  ]});

it('draws attached fittings and omits detached, missing and unbound ones without editing the engineering network', () => {
  const net = network(), before = JSON.stringify(net);
  const fittings = pipePrimsFromNetwork(net).filter(p => p.emitter === 'fitting');
  expect(fittings.map(p => p.id)).toEqual(['fitting:attached']);
  expect(fittings[0].system).toBe('cdu-return');
  expect(JSON.stringify(net)).toBe(before);
});

it('keeps fittings on retained clipped segments and omits those in the removed gap', () => {
  const net = network(), run = net.runs[0];
  net.runs = [
    {...run, id: 'return#1', points: [run.points[0], {x: 2.5, y: 2, z: 3}]},
    {...run, id: 'return#2', points: [{x: 3.5, y: 2, z: 3}, run.points[1]]},
  ];
  net.fittings.push({id: 'clipped-out', kind: 'isolation-valve', runId: 'return', at: {x: 3, y: 2, z: 3}},
    {id: 'far-side', kind: 'isolation-valve', runId: 'return', at: {x: 4, y: 2, z: 3}});
  const fittings = pipePrimsFromNetwork(net).filter(p => p.emitter === 'fitting');
  expect(fittings.map(p => p.id)).toEqual(['fitting:attached', 'fitting:far-side']);
  expect(fittings.every(p => p.system === 'cdu-return')).toBe(true);
});

it('joins a two-way corner with no internal cap and one shared ring', () => {
  const a = {x: 0, y: 0, z: 0}, b = {x: 1, y: 0, z: 0}, c = {x: 1, y: 1, z: 0};
  const prim: Prim = {id:'pipe:first', emitter:'pipe', cls:'IN-overhead', shape:'tube', a,b,halfW:.06,halfH:.06,layer:'pipes',system:'cdu-supply'};
  const [first,second] = pipeParts([prim,{...prim,id:'pipe:second',a:b,b:c}]);
  const elbowCenter = view({x:.976,y:.024,z:0});
  const core = (geometry: THREE.BufferGeometry) => {
    const points = geometry.getAttribute('position'), matches = new Set<string>();
    for (let i=0;i<points.count;i++) {
      const point = new THREE.Vector3().fromBufferAttribute(points,i);
      const relative = point.clone().sub(elbowCenter);
      if (Math.abs(relative.x-relative.z)<1e-6 && relative.length()<.061) {
        matches.add(point.toArray().map(v=>Math.round(v*1e5)).join(','));
      }
    }
    return matches;
  };
  try {
    expect(core(first.g)).toHaveLength(16);
    expect(core(first.g)).toEqual(core(second.g));
  } finally {first.g.dispose();second.g.dispose();}
});
