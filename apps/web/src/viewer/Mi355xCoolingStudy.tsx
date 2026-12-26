import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { mi355xCoolingStudy, type Mi355xCoolingMode, type Mi355xCoolingStudy } from '../../../../packages/core/src/planning/mi355xCoolingStudy.ts';
import { detectUiLocale } from '../i18n/locale.ts';
import en from '../i18n/locales/en/mi355xCooling.ts';
import ko from '../i18n/locales/ko/mi355xCooling.ts';
import '../styles/theme.css';
import './mi355xCoolingStudy.css';

type StudyCase = Mi355xCoolingStudy['row'];
type CameraMode = 'hall' | 'rack';
type Circuit = 'both' | 'FWS' | 'TCS';

const palette: Record<string,string> = {
  'gpu-rack':'#435969','network-rack':'#52637d','cdu':'#b37d42','crah':'#9bafbe',
  'storage-rack':'#547657','cpu-rack':'#607d7e','mgmt-rack':'#637e7b',
};
const coordinates = (p: {x:number;y:number;z:number}) => new THREE.Vector3(p.x,p.z,-p.y);
const supplyColor = '#60baff';
const returnColor = '#fd9266';

function ServerHoses({center, rear, manifoldZ, reversed}: {center:number; rear:number; manifoldZ:number; reversed:boolean}) {
  return <>{[-1, 1].map((side) => {
    const manifoldY = center + .019;
    const hose = new THREE.CubicBezierCurve3(
      new THREE.Vector3(side*.145,center+.047,rear),
      new THREE.Vector3(side*.145,center+.047,rear+.11),
      new THREE.Vector3(side*.24,manifoldY,manifoldZ),
      new THREE.Vector3(side*.30,manifoldY,manifoldZ),
    );
    // Rack local X reverses when the cabinet faces the opposite direction.
    return <mesh key={side}>
      <tubeGeometry args={[hose,8,.013,6,false]}/>
      <meshStandardMaterial color={(side<0)!==reversed?supplyColor:returnColor} roughness={.55}/>
    </mesh>;
  })}</>;
}

function Pipes({study,circuit,focus}: {study:StudyCase;circuit:Circuit;focus?:StudyCase['equipment'][number]}) {
  return <>{study.pipes.filter(pipe=>{
    if(circuit!=='both'&&pipe.circuit!==circuit)return false;
    if(!focus)return true;
    if(study.mode==='rack')return pipe.terminalId===focus.id;
    return [pipe.a,pipe.b].some(p=>Math.abs(p.x-focus.position.x)<1 && Math.abs(p.y-focus.position.y)<1.1);
  }).map((pipe,index)=>{
    const a=coordinates(pipe.a),b=coordinates(pipe.b),delta=b.clone().sub(a), radius=pipe.dnMM/2000+.005;
    const rotation=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),delta.clone().normalize());
    const color=pipe.circuit==='FWS' ? (pipe.return?'#bf9df8':'#64dfbd') : (pipe.return?returnColor:supplyColor);
    return <mesh key={index} position={a.clone().lerp(b,.5)} quaternion={rotation}>
      <cylinderGeometry args={[radius,radius,delta.length(),8]}/><meshStandardMaterial color={color} roughness={.45}/>
    </mesh>;
  })}</>;
}

function Cabinet({unit,mode,outage,detail,circuit}: {
  unit:StudyCase['equipment'][number];mode:Mi355xCoolingMode;outage:boolean;detail:boolean;circuit:Circuit;
}) {
  const {w,d,h}=unit.dims;
  const gpu=unit.category==='gpu-rack';
  const embedded=gpu&&mode==='rack';
  const color=outage?'#a24b43':palette[unit.category]??'#788998';
  return <group position={[unit.position.x,0,-unit.position.y]} rotation={[0,THREE.MathUtils.degToRad(unit.rotation),0]}>
    {(!detail || !gpu) && <mesh position={[0,h/2,0]}><boxGeometry args={[w,h,d]}/><meshStandardMaterial color={color}/></mesh>}
    {gpu && detail && <>
      {[-1,1].map(side=><mesh key={side} position={[side*(w/2-.01),h/2,0]}>
        <boxGeometry args={[.02,h,d]}/><meshStandardMaterial color={color} transparent opacity={.31}/>
      </mesh>)}
      <mesh position={[0,h-.017,embedded?-.08:0]}><boxGeometry args={[w,.034,embedded?d-.16:d]}/><meshStandardMaterial color={color}/></mesh>
      {[0,1,2,3,4,5,6,7].map(i=>{
        const center = h/2-48*.04445/2 + (i*4+2+(embedded?4:0))*.04445;
        const chassisCenter = -d/2+(embedded?.155:.12)+.89535/2;
        return <group key={i}>
          <mesh position={[0,center,chassisCenter]}>
            <boxGeometry args={[.449,.173,.89535]}/><meshStandardMaterial color={i%2===0?'#96aaba':'#778b9c'}/>
          </mesh>
          {embedded && circuit!=='FWS' && <ServerHoses center={center} rear={chassisCenter+.89535/2} manifoldZ={d/2-.08} reversed={unit.rotation===180}/>}
        </group>;
      })}
    </>}
    {embedded && <mesh position={[0,h/2-48*.04445/2+.0885,detail?-.10:d/2+.012]}>
      <boxGeometry args={[.48,.177,detail?.81:.024]}/><meshStandardMaterial color="#efad60"/>
    </mesh>}
  </group>;
}

function CoolingScene({study,camera,circuit,outage}: {study:StudyCase;camera:CameraMode;circuit:Circuit;outage:boolean}) {
  const focus = camera==='rack' ? (study.equipment.find(e=>e.id===study.outageRackIds[0]) ?? study.equipment.find(e=>e.category==='gpu-rack')) : undefined;
  const target: [number,number,number] = focus ? [focus.position.x,2.15,-focus.position.y] : [18.9,.65,-11.4];
  const position: [number,number,number] = focus ? [target[0]+1.75,2.55,target[2]+(focus.rotation===0?5.1:-5.1)] : [-15,28,23];
  const affected = new Set(outage?study.outageRackIds:[]);
  return <Canvas key={focus?study.mode:'hall'} camera={{position,fov:focus?47:36,near:.045,far:180}} dpr={[1,1.5]} aria-label={t('sceneLabel')}>
    <color attach="background" args={['#14202c']}/>
    <hemisphereLight args={['#d8e7f5','#465563',2.1]}/>
    <directionalLight position={[-5,20,15]} intensity={2.6}/>
    <OrbitControls target={target} maxPolarAngle={Math.PI/2-.01}/>
    {!focus && <gridHelper args={[40,40,'#526678','#35495a']} position={[18.9,-.019,-11.4]}/>}
    <mesh position={[study.width/2,-.11,-study.depth/2]}>
      <boxGeometry args={[study.width,.18,study.depth]}/><meshStandardMaterial color="#394c5c"/>
    </mesh>
    {(focus?[focus]:study.equipment).map(unit=><Cabinet key={unit.id} unit={unit} mode={study.mode} outage={affected.has(unit.id)} detail={!!focus} circuit={circuit}/>)}
    <Pipes study={study} circuit={circuit} focus={focus}/>
  </Canvas>;
}

const storedLocale = localStorage.getItem('aidc:uiLocale');
const locale = storedLocale === 'en' || storedLocale === 'ko' ? storedLocale : detectUiLocale(navigator.language);
const strings = locale === 'ko' ? ko : en;
type StudyLabel = typeof strings extends Record<infer Key, string> ? Key extends `mi355xCooling.${infer Label}` ? Label : never : never;

function t(label: StudyLabel, values: Record<string, string | number> = {}) {
  return strings[`mi355xCooling.${label}`].replace(/\{(\w+)\}/g, (match, key: string) => String(values[key] ?? match));
}

const number = (value:number,places=1) => value.toLocaleString(locale,{minimumFractionDigits:places,maximumFractionDigits:places});
document.documentElement.lang = locale;
document.title = t('title');

function CoolingStudyPage() {
  const [comparison,setComparison]=useState<Mi355xCoolingStudy>();
  const [failed,setFailed]=useState(false);
  const [mode,setMode]=useState<Mi355xCoolingMode>('row');
  const [camera,setCamera]=useState<CameraMode>('hall');
  const [circuit,setCircuit]=useState<Circuit>('both');
  const [outage,setOutage]=useState(false);
  useEffect(()=>{
    const task=window.setTimeout(()=>{
      try {setComparison(mi355xCoolingStudy());}
      catch(error){console.error(error);setFailed(true);}
    },0);
    return ()=>window.clearTimeout(task);
  },[]);
  if(!comparison)return <main className="cooling-study" role="status">{failed?t('error'):t('loading')}</main>;
  const {row,rack,envelope}=comparison, chosen=comparison[mode];
  const rows: [string,number,number,string,number][] = [
    [t('count'),row.cduCount,rack.cduCount,t('units'),0],
    [t('area'),row.areaM2,rack.areaM2,'m²',2],
    [t('fwsLength'),row.fwsM,rack.fwsM,'m',1],
    [t('tcsLength'),row.tcsM,rack.tcsM,'m',1],
    [t('totalLength'),row.fwsM+row.tcsM,rack.fwsM+rack.tcsM,'m',1],
    [t('minFlow'),row.normalLpm,rack.normalLpm,'L/min',1],
    [t('rackDp'),row.rackDpKPa,rack.rackDpKPa,'kPa',1],
    [t('pumpHead'),row.pumpHeadKPa,rack.pumpHeadKPa,'kPa',1],
    [t('fwsLoss'),row.fwsWorstKPa,rack.fwsWorstKPa,'kPa',1],
    [t('affected'),row.outageRackCount,rack.outageRackCount,t('rackUnits'),0],
    [t('outageFlow'),row.outageLpm,rack.outageLpm,'L/min',1],
  ];
  return <main className="cooling-study">
    <header>{location.protocol!=='file:' && <a className="study-back" href="./" onClick={event=>{
      if(document.referrer && new URL(document.referrer).origin===location.origin){event.preventDefault();history.back();}
    }}>← AIDC Studio</a>}<h1>{t('title')}</h1><p>{t('intro',{flow:chosen.requiredLpm})}</p></header>
    <section aria-label={t('scene')}>
      <div className="row wrap">
        <div className="seg" role="group" aria-label={t('configuration')}>
          <button type="button" aria-pressed={mode==='row'} onClick={()=>setMode('row')}>{t('rowMode')}</button>
          <button type="button" aria-pressed={mode==='rack'} onClick={()=>setMode('rack')}>{t('rackMode')}</button>
        </div>
        <label className="row">{t('piping')} <select value={circuit} onChange={e=>setCircuit(e.target.value as Circuit)}>
          <option value="both">{t('all')}</option><option value="FWS">{t('fws')}</option><option value="TCS">{t('tcs')}</option>
        </select></label>
        <button type="button" className="btn" onClick={()=>setCamera(camera==='hall'?'rack':'hall')}>{camera==='hall'?t('rear'):t('hall')}</button>
        <label className="row"><input type="checkbox" checked={outage} onChange={e=>setOutage(e.target.checked)}/> {t('stop')}</label>
      </div>
      <div className="study-viewport"><CoolingScene study={chosen} camera={camera} circuit={circuit} outage={outage}/></div>
      {camera==='rack' && mode==='rack' && <p className="study-camera-note">{t('rearNote')}</p>}
      {outage && <p className="study-camera-note" role="status">{t('outage',{racks:chosen.outageRackCount,flow:number(chosen.outageLpm)})}</p>}
      <div className="study-legend">
        {([['#64dfbd',t('facilitySupply')],['#bf9df8',t('facilityReturn')],['#60baff',t('coolantSupply')],['#fd9266',t('coolantReturn')],['#efad60','CDU'],...(outage?[['#a24b43',t('belowFlow')]]:[])]).map(([color,label])=>
          <span key={label}><i style={{background:color}}/>{label}</span>)}
      </div>
    </section>
    <section aria-label={t('metrics')} className="study-data">
      <table><thead><tr><th scope="col">{t('metric')}</th><th scope="col">{t('external')}</th><th scope="col">{t('integrated')}</th><th scope="col">{t('delta')}</th></tr></thead>
        <tbody>
          <tr><th scope="row">{t('dimensions')}</th>
            <td>{number(row.rack.w*1000,0)} × {number(row.rack.d*1000,0)} mm</td>
            <td>{number(rack.rack.w*1000,0)} × {number(rack.rack.d*1000,0)} mm</td>
            <td>+{number((rack.rack.w-row.rack.w)*1000,0)} × +{number((rack.rack.d-row.rack.d)*1000,0)} mm</td></tr>
          <tr><th scope="row">{t('aisles')}</th>
            <td>{number(row.clearances.front,2)} / {number(row.clearances.rear,2)} m</td>
            <td>{number(rack.clearances.front,2)} / {number(rack.clearances.rear,2)} m</td><td>—</td></tr>
          {rows.map(([label,a,b,unit,precision])=><tr key={label}><th scope="row">{label}</th><td>{number(a,precision)} {unit}</td>
            <td>{number(b,precision)} {unit}</td><td>{b>a?'+':''}{number(b-a,precision)} {unit}</td></tr>)}
        </tbody>
      </table>
      <div className="study-notes">
        <h2>{t('scope')}</h2>
        <p>{t('envelope',{side:envelope.sideLaneM*1000,rear:envelope.rearBayM*1000,width:number(envelope.width*1000,0),depth:number(envelope.depth*1000,0)})}</p>
        <p>{t('facility',{flow:number(row.facilityFlowLpm,0)})}</p>
        <p>{t('balance')}</p>
        <p>{t('server',{speed:comparison.pumpSpeedPct})}</p>
        <p><a href="https://www.supermicro.com/en/products/system/gpu/4u/as-4126gs-nmr-lcc">{t('serverSource')}</a> · <a href="https://www.supermicro.com/datasheet/datasheet_In_Rack_CDU.pdf#page=2">{t('cduSource')}</a> · <a href="https://pub-mediabox-storage.rxweb-prd.com/exhibitor/document/exh-7956d174-e1bf-4f51-9526-9f227bb8a1d7/9b9a8f91-66fd-47af-9805-82aff24e18b8.pdf#page=12">{t('rackSource')}</a></p>
      </div>
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<CoolingStudyPage/>);
