import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createShowcaseProject,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel} from '../../../packages/core/src/index.ts';
import {serverFaceRelief} from '../../web/src/viewer/serverFaceRelief.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
const p=createShowcaseProject(),item=findCatalogItem('amd-mi355x-dlc-8x')!,map=rackSlotMap(item,undefined,findCatalogItem),device=rackDeviceLayout(item,map,findCatalogItem).devices.find(d=>d.kind==='server')!,panel=rackDevicePortPanel(item,device,findCatalogItem);
it('uses tall perforated NIC brackets and empty bay covers while keeping every cable opening clear',()=>{
 const parts=serverFaceRelief(device,panel,'liquid'),cards=parts.filter(p=>p.kind==='cassette').slice(0,8);
 expect(cards).toHaveLength(8);for(const card of cards){card.geometry.computeBoundingBox();const size=card.geometry.boundingBox!.getSize(new THREE.Vector3());expect(size.y).toBeGreaterThan(size.x*1.4);}
 expect(parts.filter(p=>p.kind==='blank-bay')).toHaveLength(2);expect(parts.some(p=>p.kind==='cassette-recess')).toBe(true);expect(parts.some(p=>p.kind==='control-button')).toBe(true);expect(parts.filter(p=>p.kind==='coolant-qd')).toHaveLength(2);
 const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),objects=parts.map(p=>{const mesh=new THREE.Mesh(p.geometry,material);mesh.updateMatrixWorld();return mesh;}),ray=new THREE.Raycaster();
 for(const port of panel.ports){ray.set(new THREE.Vector3(port.x,port.z,-.15),new THREE.Vector3(0,0,1));expect(ray.intersectObjects(objects)).toHaveLength(0);}
 parts.forEach(p=>p.geometry.dispose());material.dispose();
});

it('distinguishes an air-cooled GPU chassis with fan trays from a compact liquid-cooled chassis',()=>{
 const airItem=findCatalogItem('amd-mi355x-air-4x')!,airMap=rackSlotMap(airItem,undefined,findCatalogItem),airDevice=rackDeviceLayout(airItem,airMap,findCatalogItem).devices.find(d=>d.kind==='server')!,airPanel=rackDevicePortPanel(airItem,airDevice,findCatalogItem),air=serverFaceRelief(airDevice,airPanel,'air'),liquid=serverFaceRelief(device,panel,'liquid');
 expect(air.filter(p=>p.kind==='fan-tray')).toHaveLength(5);expect(liquid.some(p=>p.kind==='fan-tray')).toBe(false);expect(air.some(p=>p.kind==='coolant-qd')).toBe(false);
 const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),objects=air.map(p=>{const mesh=new THREE.Mesh(p.geometry,material);mesh.updateMatrixWorld();return mesh;}),ray=new THREE.Raycaster();
 for(const port of airPanel.ports){ray.set(new THREE.Vector3(port.x,port.z,-.15),new THREE.Vector3(0,0,1));expect(ray.intersectObjects(objects)).toHaveLength(0);}
 for(const piece of [...air,...liquid]){expect([...piece.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);piece.geometry.dispose();}material.dispose();
});

it('keeps device storage and network data intact while creating the reference-inspired appearance',()=>{
 const before=JSON.stringify(p),model=rackDetailModel(item,map,findCatalogItem);expect(JSON.stringify(p)).toBe(before);
 for(const part of model.parts){expect([...part.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);part.geometry.dispose();for(const material of Array.isArray(part.material)?part.material:[part.material])material.dispose();}
});
