import * as THREE from 'three';
import {REFERENCE_LIGHTING} from './referenceAisle.ts';

/** Fixture faces and renderer-neutral targets share the actual direction of each source. */
export function AisleLuminaires(){
  return <group name="cross-aisle-luminaires">{REFERENCE_LIGHTING.lights.map((light,i)=>{
    const direction=new THREE.Vector3(...light.target).sub(new THREE.Vector3(...light.position)).normalize();
    const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,-1),direction);
    // Put housing/diffuser behind the light origin so the fixture cannot shadow itself.
    const housing=new THREE.Vector3(...light.position).addScaledVector(direction,-.035);
    return <group key={i} name={`luminaire-${i+1}`}>
      <group position={housing} quaternion={rotation}>
        <mesh name="luminaire-housing" castShadow><boxGeometry args={[light.widthM+.04,light.depthM+.04,.035]}/><meshStandardMaterial color="#aeb9c0" roughness={.65} metalness={.3}/></mesh>
        <mesh name="luminaire-diffuser" position={[0,0,-.023]} rotation={[0,Math.PI,0]}><planeGeometry args={[light.widthM,light.depthM]}/><meshStandardMaterial color="#eef4ff" emissive={light.color} emissiveIntensity={2} roughness={.5}/></mesh>
      </group>
      <rectAreaLight color={light.color} intensity={18} width={light.widthM} height={light.depthM} position={light.position} quaternion={rotation}/>
    </group>;
  })}</group>;
}
