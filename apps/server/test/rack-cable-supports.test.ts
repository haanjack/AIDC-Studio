import {expect,it} from 'vitest';
import * as T from 'three';
import {createReferenceProject,analyzeProject,resolveCatalog,rackCableGroups,rackSlotMap,withCatalog,cableViewRows} from '../../../packages/core/src/index.ts';
import {physicalRackJackets,type PhysicalRackJacket} from '../../web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords} from '../../web/src/viewer/cableGeometry.ts';
import {planRackCableSupports,rackCableSupportGeometry,nearestRetentionHeight} from '../../web/src/viewer/rackCableSupports.ts';
import {rackDetailModel} from '../../web/src/viewer/rackDetailModel.ts';
import {equipmentMatrix} from '../../web/src/viewer/coords.ts';
import {buildRackCableGeometry} from '../../web/src/viewer/rackCableGeometry.ts';
import {auditMountingClearance} from '../../../tools/quality/rack-mounting-clearance.ts';

const project=createReferenceProject({pods:1,racksPerRow:1,calibrate:false}).project,analysis=analyzeProject(project),catalog=resolveCatalog(project),ids=project.equipment.filter(r=>catalog.items.get(r.catalogId)?.category==='network-rack').map(r=>r.id),groups=project.halls.flatMap(h=>rackCableGroups(project,analysis,h.id,{rackIds:ids,detail:true,limit:65536}).groups),jackets=[...physicalRackJackets(project,groups).values()];

it('finds a narrow free height interval with a reserve and ignores obstacles outside the footprint',()=>{
  const component={kind:'band' as const,center:[.2,0,0] as [number,number,number],size:[.001,.012,.04] as [number,number,number]},box=(lo:number,hi:number,x=.2)=>new T.Box3(new T.Vector3(x-.01,lo,-.03),new T.Vector3(x+.01,hi,.03));
  const bounds=[box(.15,.20),box(.221,.4),box(-1,1,.5)],height=nearestRetentionHeight([component],bounds,{min:.19,max:.23},.20);
  expect(height).not.toBeNull();expect(height!).toBeGreaterThan(.20605);expect(height!).toBeLessThan(.21495);
  const placed=new T.Box3().setFromCenterAndSize(new T.Vector3(.2,height!,0),new T.Vector3(...component.size));expect(bounds.every(b=>!b.intersectsBox(placed))).toBe(true);
  expect(nearestRetentionHeight([component],[box(0,1)],{min:.19,max:.23},.2)).toBeNull();
  expect(nearestRetentionHeight([component],[box(0,1,.5)],{min:.19,max:.23},.2)).toBeCloseTo(.2,9);
});

it('keeps a continuous vertical chain invariant when a bookkeeping segment is split',()=>{
  const source=structuredClone(jackets),before=planRackCableSupports(project,source);
  for(const j of source)if(j.serviceRoute?.roles.at(-1)==='vertical-manager') {const route=j.serviceRoute,n=route.segments.length-1,[a,b]=route.segments[n],mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2,z:(a.z+b.z)/2};route.segments.splice(n,1,[a,mid],[mid,b]);route.roles.splice(n,1,'vertical-manager','vertical-manager');}
  const after=planRackCableSupports(project,source),round=(v:unknown)=>JSON.parse(JSON.stringify(v,(_k,x)=>typeof x==='number'?Number(x.toFixed(7)):x));expect(round(after)).toEqual(round(before));
});

it('pierces the sidewall foot and seats the visible fastener head flush in its opening',()=>{
  const built=rackCableSupportGeometry(project,jackets),support=built.supports[0],rack=project.equipment.find(r=>r.id===support.rackId)!,matrix=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0),foot=support.components.find(c=>c.kind==='anchor')!,normal=new T.Vector3(support.side,0,0).transformDirection(matrix),center=new T.Vector3(...foot.center).applyMatrix4(matrix),ray=new T.Raycaster(center.clone().addScaledVector(normal,-.01),normal,0,.02),material=new T.MeshBasicMaterial({side:T.DoubleSide});
  try{const mesh=(kind:string)=>{const m=new T.Mesh(built.parts.find(p=>p.rackId===rack.id&&p.kind===kind)!.geometry,material);m.updateMatrixWorld();return m;};expect(ray.intersectObject(mesh('anchor'))).toHaveLength(0);const hits=ray.intersectObject(mesh('fastener'));expect(hits.length).toBeGreaterThan(0);const local=hits[0].point.clone().applyMatrix4(matrix.clone().invert());
    // World meshes use Float32 positions: 1 um is below the 50 um layout reserve.
    expect(Math.abs(Math.abs(local.x)-(Math.abs(foot.center[0])-foot.size[0]/2))).toBeLessThan(.000001);
  }finally{built.parts.forEach(p=>p.geometry.dispose());material.dispose();}
});

it('plans finite sidewall-attached bands without changing source jackets or project data',()=>{
  const before=JSON.stringify(jackets),input=JSON.stringify(project),plan=planRackCableSupports(project,jackets);
  expect(plan.supports.length).toBeGreaterThan(0);
  for(const s of plan.supports){const rack=project.equipment.find(r=>r.id===s.rackId)!,item=catalog.items.get(rack.catalogId)!;expect(s.cages).toBeGreaterThan(0);expect(s.heightM).toBeGreaterThan(0);for(const c of s.components){expect([...c.center,...c.size].every(Number.isFinite)).toBe(true);expect(c.size.every(v=>v>0)).toBe(true);expect(Math.abs(c.center[0])+c.size[0]/2).toBeLessThanOrEqual(item.dims.w/2-.014+1e-9);}const feet=s.components.filter(c=>c.kind==='anchor');expect(feet).toHaveLength(2);for(const foot of feet)expect(Math.abs(foot.center[0])+foot.size[0]/2).toBeCloseTo(item.dims.w/2-.014,8);}
  expect(JSON.stringify(jackets)===before).toBe(true);expect(JSON.stringify(project)===input).toBe(true);
});

it('clears actual full cord capsules against generated band, anchor and fastener triangles',()=>{
  const built=rackCableSupportGeometry(project,jackets),cords=[...physicalRackCords(jackets).values()];
  try{expect(built.parts.length).toBeGreaterThan(0);for(const rackId of new Set(built.parts.map(p=>p.rackId))){const report=auditMountingClearance(built.parts.filter(p=>p.rackId===rackId).map(p=>({name:p.kind,geometry:p.geometry})),cords.filter(c=>c.representative.group.rackId===rackId).map(c=>({key:c.key,radiusM:c.representative.radiusM,path:c.path})));expect(report.sampledSeparationPass,JSON.stringify(report.contacts.slice(0,2))).toBe(true);expect(report.cords).toBeGreaterThan(0);}expect(built.record.scope).toMatch(/No manufacturer/);}finally{built.parts.forEach(p=>p.geometry.dispose());}
});

it('keeps the same local retention plan through cabinet rotation and elevation',()=>{
  const rack=project.equipment.find(r=>jackets.some(j=>j.group.rackId===r.id&&j.serviceRoute))!,members=jackets.filter(j=>j.group.rackId===rack.id),expected=planRackCableSupports(project,members).supports;
  for(const deg of [90,180,270]){const p=structuredClone(project),r=p.equipment.find(e=>e.id===rack.id)!,a=deg*Math.PI/180,c=Math.cos(a),s=Math.sin(a),elev=.7,source=structuredClone(members);
    const visited=new Set<object>(),move=(value:unknown)=>{if(!value||typeof value!=='object'||visited.has(value))return;visited.add(value);const o=value as Record<string,unknown>;if(['x','y','z'].every(k=>typeof o[k]==='number')){const dx=(o.x as number)-rack.position.x,dy=(o.y as number)-rack.position.y;o.x=rack.position.x+c*dx-s*dy;o.y=rack.position.y+s*dx+c*dy;o.z=(o.z as number)+elev;return;}for(const v of Object.values(o))move(v);};
    source.forEach(j=>{move(j);j.group.rotationDeg+=deg;});r.rotationDeg+=deg;r.elevation=(r.elevation??0)+elev;
    const actual=planRackCableSupports(p,source).supports;expect(actual.length).toBe(expected.length);
    for(let i=0;i<actual.length;i++){expect(actual[i].cages).toBe(expected[i].cages);expect(actual[i].side).toBe(expected[i].side);expect(actual[i].face).toBe(expected[i].face);expect(actual[i].heightM).toBeCloseTo(expected[i].heightM,7);for(let k=0;k<actual[i].components.length;k++)for(let q=0;q<3;q++)expect(actual[i].components[k].center[q]).toBeCloseTo(expected[i].components[k].center[q],7);}
  }
});

it('rejects obstructed planes while retaining the blocking cable and explicit diagnostics',()=>{
  const initial=planRackCableSupports(project,jackets),sample=initial.supports[0],rack=project.equipment.find(r=>r.id===sample.rackId)!,members=jackets.filter(j=>j.group.rackId===rack.id),blocker=structuredClone(members[0]) as PhysicalRackJacket,matrix=equipmentMatrix(rack.position.x,rack.position.y,rack.rotationDeg,rack.elevation??0),center=sample.components[0].center,point=(y:number)=>{const v=new T.Vector3(center[0],y,center[2]).applyMatrix4(matrix);return{x:v.x,y:-v.z,z:v.y};};
  blocker.key='obstructing-cord';blocker.radiusM=.08;blocker.localCord={id:'obstructing-cord',controls:[point(0),point(1),point(2),point(3)],end:'a'};delete blocker.serviceRoute;delete blocker.roofRoute;
  const before=JSON.stringify(blocker),result=planRackCableSupports(project,[...members,blocker]);expect(result.supports.length).toBeLessThan(initial.supports.filter(s=>s.rackId===rack.id).length);expect(result.diagnostics.some(d=>d.reason==='no-clear-retention-plane')).toBe(true);expect(JSON.stringify(blocker)).toBe(before);
});

it('leaves malformed cord geometry explicitly unsupported',()=>{
  const source=structuredClone(jackets),rackId=source.find(j=>j.serviceRoute)!.group.rackId;source.find(j=>j.group.rackId===rackId)!.radiusM=NaN;
  const plan=planRackCableSupports(project,source);expect(plan.supports.some(s=>s.rackId===rackId)).toBe(false);expect(plan.diagnostics.some(d=>d.rackId===rackId&&d.reason==='unsupported-cord-geometry')).toBe(true);
});

it('retains the cabinet support context when one connection is selected',()=>{
  const expected=planRackCableSupports(project,jackets).supports,sample=expected[0],rack=project.equipment.find(r=>r.id===sample.rackId)!,row=cableViewRows(project,analysis).find(r=>r.state==='active'&&[r.fromEndpoint,r.toEndpoint].some(e=>e.equipmentId===rack.id))!,selected=buildRackCableGeometry(project,analysis,rack.hallId,[rack.id],row.connectionKey,{includePortHardware:false});
  try{expect(selected.supports!.record.bands.filter(s=>s.rackId===rack.id)).toEqual(expected.filter(s=>s.rackId===rack.id).map(({components,...s})=>s));}finally{selected.buckets.forEach(b=>{b.tubes?.dispose();b.boots?.dispose();});selected.supports?.parts.forEach(p=>p.geometry.dispose());}
});

it('removes fixed network fingers without changing unrelated GPU cabinet management',()=>{
  if(!analysis.network.rackLoads)throw new Error('Reference analysis is missing rack loads');
  for(const category of ['network-rack','gpu-rack']){const rack=project.equipment.find(r=>catalog.items.get(r.catalogId)?.category===category)!,item=catalog.items.get(rack.catalogId)!,load=analysis.network.rackLoads.find(l=>l.rackId===rack.id),map=rackSlotMap(item,load?.switches,id=>catalog.items.get(id),{ruCapacity:load?.ruCapacity}),model=withCatalog(catalog,()=>rackDetailModel(item,map,id=>catalog.items.get(id),true));try{expect(model.parts.some(p=>p.geometry.userData.component==='manager')).toBe(category==='gpu-rack');}finally{model.parts.forEach(p=>{p.geometry.dispose();(Array.isArray(p.material)?p.material:[p.material]).forEach(m=>m.dispose());});}}
});
