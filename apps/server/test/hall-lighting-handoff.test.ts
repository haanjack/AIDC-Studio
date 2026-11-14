import {expect,it} from 'vitest';
import * as THREE from 'three';
import {hallLightingRig} from '../../web/src/viewer/hallLighting.ts';
import {lightMatrix,type LightStrip} from '../../web/src/viewer/geometry/primMeshes.ts';

it('preserves physical X/Y strip width axes, positions and dimensions in the shared light recipe',()=>{
  const strips:LightStrip[]=[{primId:'x',axis:'x',x:4,y:6,z:3.2,len:2.4},{primId:'y',axis:'y',x:8,y:9,z:3.6,len:4.8}];
  const rig=hallLightingRig(strips,6)!;
  for(const [i,spec] of rig.lights.entries()){
    expect(spec.sourceId).toBe(strips[i].primId);expect(spec.position).toEqual([strips[i].x,strips[i].z-.04,-strips[i].y]);
    const light=new THREE.RectAreaLight(spec.color,spec.browserIntensity,spec.widthM,spec.depthM);
    light.position.set(...spec.position);light.up.set(...spec.up);light.lookAt(new THREE.Vector3(...spec.target));light.updateMatrixWorld();
    const width=new THREE.Vector3().setFromMatrixColumn(light.matrixWorld,0),fixtureWidth=new THREE.Vector3().setFromMatrixColumn(lightMatrix(strips[i]),0).normalize();
    expect(width.dot(fixtureWidth)).toBeCloseTo(1,10);expect(new THREE.Vector3().setFromMatrixColumn(light.matrixWorld,2).negate().dot(new THREE.Vector3(0,-1,0))).toBeCloseTo(1,10);
    expect(spec.areaEnergy/(spec.widthM*spec.depthM)).toBeCloseTo(20,10);
    expect(spec.cyclesPowerW/(spec.widthM*spec.depthM)).toBeCloseTo(437.5,10);light.dispose();
  }
});

it('bounds the emitted-light sample while retaining the source fixture count and identity',()=>{
  const strips=Array.from({length:20},(_,i)=>({primId:`s${i}`,axis:'x' as const,x:i,y:3,z:3,len:1}));
  const rig=hallLightingRig(strips,4)!;
  expect(rig.lights).toHaveLength(6);expect(rig.fixtureCount).toBe(20);
  expect(new Set(rig.lights.map(s=>s.sourceId)).size).toBe(6);
  expect(rig.lights.every(s=>strips.some(p=>p.primId===s.sourceId))).toBe(true);
  expect(hallLightingRig([],4)).toBeUndefined();
});
