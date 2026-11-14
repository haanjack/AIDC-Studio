import {expect,it} from 'vitest';
import * as THREE from 'three';
import {createShowcaseProject,findCatalogItem,rackSlotMap,rackDeviceLayout,rackDevicePortPanel} from '../../../packages/core/src/index.ts';
import {serverFaceRelief} from '../../web/src/viewer/serverFaceRelief.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
const p=createShowcaseProject(),item=findCatalogItem('amd-mi355x-dlc-8x')!,map=rackSlotMap(item,undefined,findCatalogItem),device=rackDeviceLayout(item,map,findCatalogItem).devices.find(d=>d.kind==='server')!,panel=rackDevicePortPanel(item,device,findCatalogItem);
it('fits paired NIC brackets and host carriers into their distinct tiers while keeping cable openings clear',()=>{
 const parts=serverFaceRelief(device,panel,'liquid'),cards=parts.filter(p=>p.kind==='pcie-bracket').slice(0,8);
 expect(cards).toHaveLength(8);for(const card of cards){card.geometry.computeBoundingBox();const size=card.geometry.boundingBox!.getSize(new THREE.Vector3());expect(size.y).toBeGreaterThan(.024);}
 expect(parts.filter(p=>p.kind==='drive-carrier')).toHaveLength(2);expect(parts.some(p=>p.kind==='drive-pocket')).toBe(true);expect(parts.some(p=>p.kind==='power-button')).toBe(true);expect(parts.filter(p=>p.kind==='coolant-qd')).toHaveLength(2);
 const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),ray=new THREE.Raycaster();
 for(const port of panel.ports){const rear=port.face==='rear',objects=parts.filter(p=>(p.face==='rear')===rear).map(p=>{const mesh=new THREE.Mesh(p.geometry,material);mesh.updateMatrixWorld();return mesh;});ray.set(new THREE.Vector3(port.x,port.z,rear?.15:-.15),new THREE.Vector3(0,0,rear?-1:1));expect(ray.intersectObjects(objects)).toHaveLength(0);}
 parts.forEach(p=>p.geometry.dispose());material.dispose();
});

it('separates the upper external GPU tray from the lower RoCE/IB card tier',()=>{
 const parts=serverFaceRelief(device,panel,'liquid'),upper=parts.find(p=>p.kind==='gpu-tray-cover')!,lower=parts.filter(p=>p.kind==='pcie-bracket');
 upper.geometry.computeBoundingBox();expect(upper.geometry.boundingBox!.min.y).toBeGreaterThan(0);
 for(const p of lower){p.geometry.computeBoundingBox();expect(p.geometry.boundingBox!.max.y).toBeLessThan(upper.geometry.boundingBox!.min.y);}
 expect(parts.some(p=>p.kind==='tier-divider')).toBe(true);
 expect(panel.ports.filter(p=>p.face!=='rear').every(p=>p.z<upper.geometry.boundingBox!.min.y)).toBe(true);
 expect(parts.some(p=>p.kind.includes('internal')||p.kind==='GPU-module')).toBe(false);
 parts.forEach(p=>p.geometry.dispose());
});

it('keeps rear assist-fan trays in both GPU chassis and adds front coolant couplers only for liquid cooling',()=>{
 const airItem=findCatalogItem('amd-mi355x-air-4x')!,airMap=rackSlotMap(airItem,undefined,findCatalogItem),airDevice=rackDeviceLayout(airItem,airMap,findCatalogItem).devices.find(d=>d.kind==='server')!,airPanel=rackDevicePortPanel(airItem,airDevice,findCatalogItem),air=serverFaceRelief(airDevice,airPanel,'air'),liquid=serverFaceRelief(device,panel,'liquid');
 expect(air.filter(p=>p.kind==='fan-hub'&&p.face==='rear')).toHaveLength(5);expect(liquid.filter(p=>p.kind==='fan-hub'&&p.face==='rear')).toHaveLength(2);expect(air.some(p=>p.kind==='coolant-qd')).toBe(false);
 expect(liquid.filter(p=>p.kind==='dlc-service-cover')).toHaveLength(4);expect(air.some(p=>p.kind==='dlc-service-cover')).toBe(false);
 const material=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),ray=new THREE.Raycaster();
 for(const port of airPanel.ports){const rear=port.face==='rear',objects=air.filter(p=>(p.face==='rear')===rear).map(p=>{const mesh=new THREE.Mesh(p.geometry,material);mesh.updateMatrixWorld();return mesh;});ray.set(new THREE.Vector3(port.x,port.z,rear?.15:-.15),new THREE.Vector3(0,0,rear?-1:1));expect(ray.intersectObjects(objects)).toHaveLength(0);}
 for(const piece of [...air,...liquid]){expect([...piece.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);piece.geometry.dispose();}material.dispose();
});

it('keeps device storage and network data intact while creating the reference-inspired appearance',()=>{
 const before=JSON.stringify(p),model=rackDetailModel(item,map,findCatalogItem);expect(JSON.stringify(p)).toBe(before);
 for(const part of model.parts){expect([...part.geometry.attributes.position.array].every(Number.isFinite)).toBe(true);part.geometry.dispose();for(const material of Array.isArray(part.material)?part.material:[part.material])material.dispose();}
});
