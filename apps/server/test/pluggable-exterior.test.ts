import {expect,it} from 'vitest';
import * as THREE from 'three';
import type {RackCableGroup} from '@aidc/core';
import {cablePlugGeometry} from '../../web/src/viewer/cablePlugGeometry.ts';
import {portHardwareMaterial,PORT_HARDWARE_COLORS} from '../../web/src/viewer/portHardwareMaterial.ts';

type Termination=RackCableGroup['termination'];
const term=(attachment:Termination['attachment'],form:Termination['form'],fibre:Termination['fibre']='none'):Termination=>({attachment,form,fibre,exitM:form==='rj45'?.032:form==='sfp'?.048:.064,radiusM:attachment==='rj45'?.003:attachment==='direct-copper'?.0045:.0022,logicalLanes:1,basis:'generic'});
const make=(termination:Termination)=>cablePlugGeometry({socketPoint:{x:0,y:0,z:0},rotationDeg:0,termination});
const dispose=(parts:ReturnType<typeof make>)=>Object.values(parts).flat().forEach(g=>g.dispose());

it('retains mating dimensions and exact jacket exit/radius across connector media',()=>{
  for(const t of [term('rj45','rj45'),term('optic','sfp','lc'),term('optic','qsfp','mpo'),term('optic','osfp','mpo'),term('aoc','osfp'),term('direct-copper','qsfp')]) {
    const parts=make(t),body=(t.attachment==='rj45'?parts.copper:parts.metal)[0];
    try {
      body.computeBoundingBox();
      const size=body.boundingBox!.getSize(new THREE.Vector3());
      expect(size.x).toBeCloseTo(t.form==='rj45'?.012:t.form==='osfp'?.022:t.form==='sfp'?.0125:.019,7);
      expect(body.boundingBox!.min.z).toBeCloseTo(t.form==='rj45'?-.0195:-.028,7);
      expect(body.boundingBox!.max.z).toBeCloseTo(t.form==='rj45'?.0015:.028,7);
      const start=t.attachment==='rj45'?.019:t.attachment==='optic'?.044:.028,r1=t.attachment==='rj45'?.006:t.attachment==='optic'?.005:t.attachment==='direct-copper'?.007:.0055;
      const boot=parts.boot[0],p=boot.attributes.position;let endVertices=0;
      for(let i=0;i<p.count;i++) {
        const out=-p.getZ(i),radius=Math.hypot(p.getX(i),p.getY(i)),u=(out-start)/(t.exitM-start);
        expect(out).toBeGreaterThanOrEqual(start-1e-8);expect(out).toBeLessThanOrEqual(t.exitM+1e-8);
        expect(radius).toBeGreaterThanOrEqual(t.radiusM-1e-8);
        expect(radius).toBeLessThanOrEqual(THREE.MathUtils.lerp(r1,t.radiusM,u)+1e-8);
        if(Math.abs(out-t.exitM)<1e-8){endVertices++;expect(radius).toBeCloseTo(t.radiusM,8);expect(boot.attributes.normal.getZ(i)).toBeCloseTo(0,6);}
      }
      expect(endVertices).toBeGreaterThanOrEqual(16);
      for(const geometry of Object.values(parts).flat()) {
        expect(geometry.index).toBeNull();
        for(const attribute of ['position','normal','uv'])expect([...geometry.attributes[attribute].array].every(Number.isFinite)).toBe(true);
      }
      // Bound template complexity, not a claim about runtime frame rate.
      expect(Object.values(parts).flat().reduce((n,g)=>n+g.attributes.position.count/3,0)).toBeLessThan(1800);
    } finally {dispose(parts);}
  }
});

it('keeps an actual open centre through the bevelled pull bail',()=>{
  const parts=make(term('optic','qsfp','mpo')),material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(parts.dark[0],material);
  try {
    mesh.updateMatrixWorld();
    const ray=new THREE.Raycaster(new THREE.Vector3(0,0,-.04),new THREE.Vector3(0,0,1),0,.02);
    expect(ray.intersectObject(mesh)).toHaveLength(0);
    ray.ray.origin.x=.019*.48;
    expect(ray.intersectObject(mesh).length).toBeGreaterThan(0);
    parts.dark[0].computeBoundingBox();
    expect(parts.dark[0].boundingBox!.min.z).toBeCloseTo(-.030,7);
    expect(parts.dark[0].boundingBox!.max.z).toBeCloseTo(-.028,7);
  } finally {dispose(parts);material.dispose();}
});

it('leaves unknown attachments empty and distinguishes the eight RJ45 contacts',()=>{
  const unknown=make(term('unknown','qsfp')),rj45=make(term('rj45','rj45'));
  try {expect(Object.values(unknown).flat()).toHaveLength(0);expect(rj45.contact).toHaveLength(8);expect(rj45.metal).toHaveLength(0);}finally{dispose(unknown);dispose(rj45);}
});

it('uses portable lit opaque materials with shared micro-surface maps and role colours',()=>{
  const materials=Object.entries(PORT_HARDWARE_COLORS).map(([kind,color])=>portHardwareMaterial(kind as keyof typeof PORT_HARDWARE_COLORS,color));
  const boot=portHardwareMaterial('boot','#31a278'),otherBoot=portHardwareMaterial('boot','#ffffff');materials.push(boot,otherBoot);
  try {
    for(const m of materials){expect(m.isMeshStandardMaterial).toBe(true);expect(m.opacity).toBe(1);expect(m.transparent).toBe(false);expect(m.normalMap).toBeTruthy();expect(m.roughnessMap).toBeTruthy();expect(m.emissive.getHex()).toBe(0);}
    expect(boot.color.getHexString()).toBe('31a278');
    expect(materials[1].normalMap).not.toBe(boot.normalMap);expect(otherBoot.normalMap).toBe(boot.normalMap);
    expect(materials[0].metalness).toBeGreaterThan(.5);expect(materials[1].metalness).toBe(0);
  }finally{materials.forEach(m=>m.dispose());}
});
