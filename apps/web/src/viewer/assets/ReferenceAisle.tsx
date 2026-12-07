import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import { resolveCableColorCodes } from '@aidc/core';
import { rackDetailModel } from '../rackDetailModel.ts';
import { disposeRackLabels, rackLabelParts, useCaptionedParts, useRackLabelFont } from '../rackLabelText.ts';
import { roundedPath } from '../cableGeometry.ts';
import { jacketBundleGeometry, ladderTrayGeometry, metricSurfaceUV } from './industrialGeometry.ts';
import { industrialMaterial,cableJacketMaterial } from './surfaceMaps.ts';
import { wireBasketGeometry } from './wireBasket.ts';
import { serviceEquipmentModel, type ServiceAssetKind } from './serviceEquipment.ts';
import { referenceRackDressing } from './rackDressing.ts';
import { REFERENCE_LIGHTING, REFERENCE_ROOM, REFERENCE_TRAY_HEIGHT_M, referenceRows, referenceReflections } from './referenceAisle.ts';
import {referenceServerSpec,type RackCoolingReference} from './referenceServers.ts';
import {AisleLuminaires} from './AisleLuminaires.tsx';
import {portHardwareMaterial,PORT_HARDWARE_COLORS} from '../portHardwareMaterial.ts';
import {PLUGGABLE_EXTERIOR_MODEL} from '../cablePlugGeometry.ts';

const palette = resolveCableColorCodes({ halls: [] });

/** The rack number sign above each reference rack, drawn from the same caption glyphs as the rack captions. */
function ReferenceRackSign({ text, front }: { text: string; front: number }) {
  const font = useRackLabelFont();
  const parts = useMemo(() => {
    const plane = new THREE.PlaneGeometry(.24, .038).rotateY(Math.PI).translate(0, 2.22, front);
    const parts = rackLabelParts([{ text, plane }], font);
    plane.dispose();
    return parts;
  }, [text, front, font]);
  useEffect(() => () => disposeRackLabels(parts, 0), [parts]);
  return <>{parts.map((part, i) => <mesh key={i} geometry={part.geometry} material={part.material} />)}</>;
}

export function ReferenceAisle({ detailed,cooling='liquid' }: { detailed: boolean;cooling?:RackCoolingReference }) {
  const reference=useMemo(()=>referenceServerSpec(cooling),[cooling]),{item}=reference,rows=referenceRows(item.dims.d);
  const model = useMemo(() => rackDetailModel(item, reference.map, reference.lookup, detailed), [detailed,reference,item]);
  const font = useRackLabelFont();
  const modelParts = useCaptionedParts(model, font);
  const dressing = useMemo(() => referenceRackDressing(item, reference.lookup, detailed), [detailed,reference,item]);
  const tray = useMemo(() => ladderTrayGeometry({ length: 3.4, width: .45, height: .12 }, detailed), [detailed]);
  const trayZ = -item.dims.d / 2 - .18;
  const basketPath = useMemo(() => roundedPath([new THREE.Vector3(1.7, REFERENCE_TRAY_HEIGHT_M, trayZ), new THREE.Vector3(2.65, REFERENCE_TRAY_HEIGHT_M, trayZ), new THREE.Vector3(2.65, REFERENCE_TRAY_HEIGHT_M, .4)], .30), [trayZ]);
  const basket = useMemo(() => wireBasketGeometry(basketPath, .3, .1, detailed), [basketPath, detailed]);
  const basketCables = useMemo(() => Array.from({ length: 5 }, (_, lane) => {
    const points = Array.from({ length: 65 }, (_, i) => {
      const u = i / 64, tangent = basketPath.getTangentAt(u), point = basketPath.getPointAt(u);
      return point.addScaledVector(new THREE.Vector3(-tangent.z, 0, tangent.x).normalize(), (lane - 2) * .035).add(new THREE.Vector3(0, .018, 0));
    });
    return jacketBundleGeometry(new THREE.CatmullRomCurve3(points), .006, detailed);
  }), [basketPath, detailed]);
  const cables = useMemo(() => Array.from({ length: 9 }, (_, i) => jacketBundleGeometry(roundedPath([
    new THREE.Vector3(-1.68, REFERENCE_TRAY_HEIGHT_M+.04, trayZ - .14 + i * .035), new THREE.Vector3(1.68, REFERENCE_TRAY_HEIGHT_M+.04, trayZ - .14 + i * .035),
  ], .1), .008, detailed)), [detailed,trayZ]);
  const services = useMemo(() => ([
    { kind: 'cdu' as ServiceAssetKind, dims: { w: .9, d: .8, h: 2.1 }, position: [2.8, 0, 2.1] as [number,number,number], rotation: 0 },
    { kind: 'ups' as ServiceAssetKind, dims: { w: .65, d: .9, h: 2 }, position: [2.8, 0, -2.1] as [number,number,number], rotation: Math.PI },
    { kind: 'crah' as ServiceAssetKind, dims: { w: 1.6, d: .85, h: 2.15 }, position: [-2.7, 0, 2.65] as [number,number,number], rotation: 0 },
  ]).filter(asset => asset.kind !== 'cdu' || cooling !== 'liquid-in-rack')
    .map(asset => ({ ...asset, model: serviceEquipmentModel(asset.kind, asset.dims, detailed) })), [cooling,detailed]);
  const materials = useMemo(() => ({
    tray: industrialMaterial('galvanized', '#a8b2b9', .7), fastener: industrialMaterial('brushed', '#aeb7bd', .8),
    support: industrialMaterial('powder', '#454e55', .3), floor: industrialMaterial('epoxy', '#8a9094', .02),
    wall: industrialMaterial('powder', '#b4b8ba', .0), ceiling: industrialMaterial('powder', '#9da4aa', .0),
    sleeves:portHardwareMaterial('metal',PORT_HARDWARE_COLORS.metal),
    dark:portHardwareMaterial('dark',PORT_HARDWARE_COLORS.dark),optic:portHardwareMaterial('optic',PORT_HARDWARE_COLORS.optic),copper:portHardwareMaterial('copper',PORT_HARDWARE_COLORS.copper),contact:portHardwareMaterial('contact',PORT_HARDWARE_COLORS.contact),
  }), []);
  const jacketMaterials = useMemo(() => Object.fromEntries(Object.entries(palette).map(([role, code]) => {
    const material = cableJacketMaterial(code.color);
    return [role, material];
  })), []);
  useEffect(() => () => {
    model.parts.forEach(p => { p.geometry.dispose(); (Array.isArray(p.material) ? p.material : [p.material]).forEach(m => m.dispose()); });
    for (const { plane } of model.labels ?? []) plane.dispose();
  }, [model]);
  useEffect(() => () => { dressing.jackets.forEach(p => p.geometry.dispose()); dressing.sleeves?.dispose(); dressing.hardware.forEach(p=>p.geometry.dispose()); }, [dressing]);
  useEffect(() => () => tray.forEach(p => p.geometry.dispose()), [tray]);
  useEffect(() => () => basket.forEach(p => p.geometry.dispose()), [basket]);
  useEffect(() => () => [...basketCables, ...cables].forEach(g => g.dispose()), [basketCables, cables]);
  useEffect(() => () => services.forEach(asset => asset.model.parts.forEach(p => { p.geometry.dispose(); (Array.isArray(p.material) ? p.material : [p.material]).forEach(m => m.dispose()); })), [services]);
  useEffect(() => () => [...Object.values(materials), ...Object.values(jacketMaterials)].forEach(m => m.dispose()), [materials, jacketMaterials]);
  return <group name="AIDC-reference-aisle" userData={{ units: 'm', assetRevision: 14, pluggableExterior:PLUGGABLE_EXTERIOR_MODEL, serverChassis:'hybrid-gpu/1',referenceServer:reference.summary, serverLayers:{gpu:'upper-tray',network:'middle-adapter-bay',host:'bottom-approximately-1U'}, representation: 'generic-visual-reference', cableCount: 'representative', aidcCableColors: { hallId: null, codes: palette }, aidcRoom: REFERENCE_ROOM, aidcLighting: REFERENCE_LIGHTING, aidcReflectionVolumes:referenceReflections(item.dims.d) }}>
    {rows.map(row => <group key={row.id} name={`reference-row-${row.id}`} position={[0,0,row.z]} rotation={[0,row.rotation,0]}>
      {[-.74,0,.74].map((x, rack) => <group key={rack} name={`reference-rack-${row.id}${rack+1}`} position={[x,0,0]} dispose={null} userData={{aidcCollision:{size:[item.dims.w,item.dims.h,item.dims.d],center:[0,item.dims.h/2,0]}}}>
        {(modelParts ?? model.parts).map((p,i) => <mesh key={i} name={`rack-${row.id}${rack+1}-part-${i}`} geometry={p.geometry} material={p.material} userData={{...(p.geometry.userData.aidcCoolantExterior?{aidcCoolantExterior:p.geometry.userData.aidcCoolantExterior}:{}),...(p.geometry.userData.aidcRackBlanking?{aidcRackBlanking:p.geometry.userData.aidcRackBlanking}:{})}} castShadow={p.castShadow} receiveShadow />)}
        <group name="representative-port-patching" userData={{representation:dressing.representation,ports:dressing.ports,aidcReferencePatching:dressing.record}}>
          {dressing.jackets.map(p => <mesh key={p.role} geometry={p.geometry} material={jacketMaterials[p.role]} castShadow receiveShadow userData={{aidcCableRole:p.role}} />)}
          {dressing.sleeves && <mesh geometry={dressing.sleeves} material={materials.sleeves} castShadow />}
          {dressing.hardware.map(p=><mesh key={p.kind} geometry={p.geometry} material={materials[p.kind as 'dark'|'optic'|'copper'|'contact']} castShadow />)}
        </group>
        <ReferenceRackSign text={`${row.id}-${String(rack+1).padStart(2,'0')} · REFERENCE`} front={-item.dims.d/2-.022} />
      </group>)}
      <group position={[0,REFERENCE_TRAY_HEIGHT_M,trayZ]} name="open-ladder-tray" dispose={null}>{tray.map(p => <mesh key={p.material} geometry={p.geometry} material={materials[p.material]} castShadow receiveShadow />)}</group>
      <group name="wire-basket-elbow" dispose={null}>{basket.map(p => <mesh key={p.material} geometry={p.geometry} material={materials.tray} castShadow receiveShadow />)}</group>
      {basketCables.map((geometry,i) => <mesh key={`basket-${i}`} geometry={geometry} dispose={null} material={jacketMaterials[i<3?'roce':'oob']} castShadow />)}
      {cables.map((geometry,i) => <mesh key={`trunk-${i}`} geometry={geometry} dispose={null} material={jacketMaterials[i<6?'roce':'ethernet']} castShadow />)}
      {[-1.4,0,1.4].map(x => <group key={x} name="tray-trapeze-support">
        {[-.27,.27].map(dz => <mesh key={dz} position={[x,3.10,trayZ+dz]} material={materials.support} castShadow><cylinderGeometry args={[.005,.005,.8,12]}/></mesh>)}
        <mesh position={[x,2.685,trayZ]} material={materials.support} castShadow><boxGeometry args={[.035,.025,.6]}/></mesh>
      </group>)}
    </group>)}
    {services.map(asset => <group key={asset.kind} name={`reference-${asset.kind}`} position={asset.position} rotation={[0,asset.rotation,0]} dispose={null} userData={{representation:'generic-service-equipment',nominalDimensions:asset.dims,aidcCollision:{size:[asset.dims.w,asset.dims.h,asset.dims.d],center:[0,asset.dims.h/2,0]}}}>
      {asset.model.parts.map((p,i) => <mesh key={i} name={`${asset.kind}-${p.geometry.userData.component}`} geometry={p.geometry} material={p.material} castShadow receiveShadow />)}
    </group>)}
    <mesh name="epoxy-floor" userData={{aidcSurface:'floor'}} position={[0,-.04,0]} material={materials.floor} receiveShadow castShadow><boxGeometry args={[8.8,.08,7.2]} onUpdate={g=>metricSurfaceUV(g,.6)}/></mesh>
    {Array.from({length:15},(_,i)=><mesh key={`joint-x-${i}`} position={[-4.2+i*.6,.0007,0]}><boxGeometry args={[.002,.001,7.2]}/><meshStandardMaterial color="#566066" roughness={.9}/></mesh>)}
    {Array.from({length:12},(_,i)=><mesh key={`joint-z-${i}`} position={[0,.0007,-3.3+i*.6]}><boxGeometry args={[8.8,.001,.002]}/><meshStandardMaterial color="#566066" roughness={.9}/></mesh>)}
    {[-.72,.72].map(z=><mesh key={z} position={[0,.001,z]}><boxGeometry args={[6.5,.002,.025]}/><meshStandardMaterial color="#d2b24c" roughness={.65}/></mesh>)}
    {[-3.7,3.7].map(x=><mesh key={x} name="end-wall" position={[x<0?-4.5:4.5,1.8,0]} material={materials.wall} castShadow receiveShadow><boxGeometry args={[.2,3.6,7.6]} onUpdate={g=>metricSurfaceUV(g,.6)}/></mesh>)}
    {[-3.7,3.7].map(z=><mesh key={z} name="side-wall" position={[0,1.8,z]} material={materials.wall} castShadow receiveShadow><boxGeometry args={[9.2,3.6,.2]} onUpdate={g=>metricSurfaceUV(g,.6)}/></mesh>)}
    <mesh name="closed-ceiling" position={[0,3.66,0]} material={materials.ceiling} castShadow receiveShadow><boxGeometry args={[9.2,.12,7.6]} onUpdate={g=>metricSurfaceUV(g,.6)}/></mesh>
    {[-2.4,0,2.4].map(x=><mesh key={x} name="ceiling-channel" position={[x,3.55,0]} material={materials.support} castShadow><boxGeometry args={[.07,.10,7.2]}/></mesh>)}
    <mesh name="access-door" position={[4.385,1.15,0]} material={materials.support} castShadow><boxGeometry args={[.025,2.3,1.15]}/></mesh>
    <mesh name="door-handle" position={[4.35,1.05,-.38]} material={materials.sleeves} castShadow><boxGeometry args={[.04,.02,.17]}/></mesh>
    <AisleLuminaires detailed={detailed}/>
  </group>;
}
