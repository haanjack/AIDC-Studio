import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import * as THREE from 'three';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { mi355xCoolingStudy, type Mi355xCoolingMode, type Mi355xCoolingStudy } from '../../../../packages/core/src/planning/mi355xCoolingStudy.ts';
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
  return <Canvas key={focus?study.mode:'hall'} camera={{position,fov:focus?47:36,near:.045,far:180}} dpr={[1,1.5]} aria-label="3D cooling layout">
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

const number = (value:number,places=1) => value.toLocaleString('ko-KR',{minimumFractionDigits:places,maximumFractionDigits:places});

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
  if(!comparison)return <main className="cooling-study" role="status">{failed?'비교 구성을 불러오지 못했습니다.':'배치와 냉각 회로를 계산하고 있습니다…'}</main>;
  const {row,rack,envelope}=comparison, chosen=comparison[mode];
  const rows: [string,number,number,string,number][] = [
    ['CDU 수',row.cduCount,rack.cduCount,'대',0],
    ['상면 면적',row.areaM2,rack.areaM2,'m²',2],
    ['시설수 배관',row.fwsM,rack.fwsM,'m',1],
    ['서버 냉각수 배관',row.tcsM,rack.tcsM,'m',1],
    ['배관 합계',row.fwsM+row.tcsM,rack.fwsM+rack.tcsM,'m',1],
    ['정상 시 최저 랙 유량',row.normalLpm,rack.normalLpm,'L/min',1],
    ['최저 유량 랙의 차압',row.rackDpKPa,rack.rackDpKPa,'kPa',1],
    ['CDU 펌프 양정 (최대 / 요구)',row.pumpHeadKPa,rack.pumpHeadKPa,'kPa',1],
    ['시설수 최원단 배관 압력손실',row.fwsWorstKPa,rack.fwsWorstKPa,'kPa',1],
    ['CDU 1대 정지 시 유량 미달 랙',row.outageRackCount,rack.outageRackCount,'랙',0],
    ['CDU 1대 정지 시 최저 유량',row.outageLpm,rack.outageLpm,'L/min',1],
  ];
  return <main className="cooling-study">
    <header>{location.protocol!=='file:' && <a className="study-back" href="./" onClick={event=>{
      if(document.referrer && new URL(document.referrer).origin===location.origin){event.preventDefault();history.back();}
    }}>← AIDC Studio</a>}<h1>MI355X 6,912 GPU 냉각 비교</h1><p>컴퓨트 랙 108대 · 랙당 서버 8대 · 랙 요구 유량 {chosen.requiredLpm} L/min</p></header>
    <section aria-label="3D 비교">
      <div className="study-toolbar">
        <div className="study-choices" role="group" aria-label="CDU 구성">
          <button type="button" aria-pressed={mode==='row'} onClick={()=>setMode('row')}>외부 CDU 18대</button>
          <button type="button" aria-pressed={mode==='rack'} onClick={()=>setMode('rack')}>랙별 CDU 108대</button>
        </div>
        <label>배관 <select value={circuit} onChange={e=>setCircuit(e.target.value as Circuit)}>
          <option value="both">전체</option><option value="FWS">시설수</option><option value="TCS">서버 냉각수</option>
        </select></label>
        <button type="button" onClick={()=>setCamera(camera==='hall'?'rack':'hall')}>{camera==='hall'?'랙 후면 확대':'상면 전체'}</button>
        <label><input type="checkbox" checked={outage} onChange={e=>setOutage(e.target.checked)}/> CDU 한 대 정지</label>
      </div>
      <div className="study-viewport"><CoolingScene study={chosen} camera={camera} circuit={circuit} outage={outage}/></div>
      {camera==='rack' && mode==='rack' && <p className="study-camera-note">랙 후면 · 하단 4U CDU · 서버 8대 · 양쪽 공급·환수 매니폴드</p>}
      {outage && <p className="study-camera-note" role="status">CDU 한 대 전체 정지 · 유량 미달 {chosen.outageRackCount}랙 · 최저 {number(chosen.outageLpm)} L/min</p>}
      <div className="study-legend">
        {([['#64dfbd','시설수 공급'],['#bf9df8','시설수 환수'],['#60baff','서버 냉각수 공급'],['#fd9266','서버 냉각수 환수'],['#efad60','CDU'],...(outage?[['#a24b43','유량 미달 랙']]:[])]).map(([color,label])=>
          <span key={label}><i style={{background:color}}/>{label}</span>)}
      </div>
    </section>
    <section aria-label="수치 비교" className="study-data">
      <table><thead><tr><th scope="col">항목</th><th scope="col">외부 CDU</th><th scope="col">인랙 CDU</th><th scope="col">차이</th></tr></thead>
        <tbody>
          <tr><th scope="row">랙 외형 (폭 × 깊이)</th>
            <td>{number(row.rack.w*1000,0)} × {number(row.rack.d*1000,0)} mm</td>
            <td>{number(rack.rack.w*1000,0)} × {number(rack.rack.d*1000,0)} mm</td>
            <td>+{number((rack.rack.w-row.rack.w)*1000,0)} × +{number((rack.rack.d-row.rack.d)*1000,0)} mm</td></tr>
          <tr><th scope="row">랙 열 사이 최소 통로 (전면 / 후면)</th>
            <td>{number(row.clearances.front,2)} / {number(row.clearances.rear,2)} m</td>
            <td>{number(rack.clearances.front,2)} / {number(rack.clearances.rear,2)} m</td><td>—</td></tr>
          {rows.map(([label,a,b,unit,precision])=><tr key={label}><th scope="row">{label}</th><td>{number(a,precision)} {unit}</td>
            <td>{number(b,precision)} {unit}</td><td>{b>a?'+':''}{number(b-a,precision)} {unit}</td></tr>)}
        </tbody>
      </table>
      <div className="study-notes">
        <h2>랙과 배관의 계산 범위</h2>
        <p>19인치 레일 안에 들어가는 서버 섀시는 폭 449 mm, 인랙 CDU는 480 mm입니다. 인랙형은 양쪽에 배관·피팅 공간 {envelope.sideLaneM*1000} mm씩과 프레임 여유를 두었습니다. 후면 내부 작업 공간은 {envelope.rearBayM*1000} mm입니다. {number(envelope.width*1000,0)} × {number(envelope.depth*1000,0)} mm 외함은 8노드 MI355X 액체냉각 랙의 공개 치수와 이 공간 예산을 참고한 계획값입니다.</p>
        <p>시설수는 같은 공급/환수 온도 30/40°C와 랙 열부하에서 {number(row.facilityFlowLpm,0)} L/min으로 계산했습니다. 표의 시설수 압력손실은 상면 인입점부터 CDU 포트까지의 공급·환수 배관 합계입니다. CDU 내부 열교환기와 중앙 냉각 설비는 범위 밖입니다.</p>
        <p>시설수 분기는 열부하를 기준으로 유량을 배분하고 관경을 산정했습니다. 현장 밸브 밸런싱과 배관·전기·덕트 종합 간섭 검토가 필요합니다.</p>
        <p>서버 냉각수 길이는 공용 배관·랙 매니폴드·CDU 접속을 포함합니다. 양쪽에서 공통인 서버별 짧은 호스는 제외했습니다. 외부 CDU는 펌프 속도 {comparison.pumpSpeedPct}%에서 계산했습니다. 인랙형의 160 L/min과 양정은 설계 목표와 요구치이며, 실제 장비의 펌프 곡선이 필요합니다. 정지 시나리오는 CDU 전체 정지입니다.</p>
        <p><a href="https://www.supermicro.com/en/products/system/gpu/4u/as-4126gs-nmr-lcc">서버 제원</a> · <a href="https://www.supermicro.com/datasheet/datasheet_In_Rack_CDU.pdf#page=2">4U CDU 제원</a> · <a href="https://pub-mediabox-storage.rxweb-prd.com/exhibitor/document/exh-7956d174-e1bf-4f51-9526-9f227bb8a1d7/9b9a8f91-66fd-47af-9805-82aff24e18b8.pdf#page=12">8노드 MI355X 랙 제원</a></p>
      </div>
    </section>
  </main>;
}

createRoot(document.getElementById('root')!).render(<CoolingStudyPage/>);
