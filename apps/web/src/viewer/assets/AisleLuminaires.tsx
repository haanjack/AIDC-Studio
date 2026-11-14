import * as THREE from 'three';
import {useEffect,useMemo} from 'react';
import {REFERENCE_LIGHTING} from './referenceAisle.ts';
import {linearLuminaireModel} from './linearLuminaire.ts';

/** Fixture faces and renderer-neutral targets share the actual direction of each source. */
export function AisleLuminaires({detailed=true}:{detailed?:boolean}){
  const models=useMemo(()=>{
    const models=new Map<string,ReturnType<typeof linearLuminaireModel>>();
    for(const light of REFERENCE_LIGHTING.lights){const key=`${light.widthM}:${light.depthM}`;if(!models.has(key))models.set(key,linearLuminaireModel(light.widthM,detailed,light.depthM,.05));}
    return models;
  },[detailed]);
  useEffect(()=>()=>{models.forEach(parts=>parts.forEach(p=>{p.geometry.dispose();p.material.dispose();}));},[models]);
  return <group name="cross-aisle-luminaires">{REFERENCE_LIGHTING.lights.map((light,i)=>{
    const direction=new THREE.Vector3(...light.target).sub(new THREE.Vector3(...light.position)).normalize();
    const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,-1,0),direction);
    const lightRotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,-1),direction);
    // Put housing/diffuser behind the light origin so the fixture cannot shadow itself.
    const housing=new THREE.Vector3(...light.position).addScaledVector(direction,-.04);
    return <group key={i} name={`luminaire-${i+1}`}>
      <group position={housing} quaternion={rotation}>
        {models.get(`${light.widthM}:${light.depthM}`)!.map(part=><mesh key={part.component} name={`luminaire-${i+1}-${part.component}`} geometry={part.geometry} material={part.material} dispose={null}
          userData={{aidcLuminaire:part.geometry.userData.aidcLuminaire,aidcFixtureSourceId:`reference-${i+1}`}} castShadow={part.castShadow} receiveShadow/>)}
      </group>
      <rectAreaLight color={light.color} intensity={18} width={light.widthM} height={light.depthM} position={light.position} quaternion={lightRotation}/>
    </group>;
  })}</group>;
}
