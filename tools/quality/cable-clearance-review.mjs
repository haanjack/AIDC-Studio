import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {parseArgs} from 'node:util';
import {analyzeProject,rackCableGroups,resolveCatalog} from '../../packages/core/src/index.ts';
import {physicalRackJackets,physicalJacketKey,RACK_CABLE_GEOMETRY_MODEL} from '../../apps/web/src/viewer/physicalRackJackets.ts';
import {physicalRackCords} from '../../apps/web/src/viewer/cableGeometry.ts';
import {rackRoofPath} from '../../apps/web/src/viewer/rackRoofRouting.ts';
import {auditCableClearance,auditCableBends,CABLE_PLANNER_SOURCES} from './cable-clearance.ts';

const {values}=parseArgs({options:{project:{type:'string'},output:{type:'string',default:'_workspace/cable-clearance-review/review.json'},'require-clear':{type:'boolean',default:false}}});
assert.ok(values.project,'Pass --project with the actual source project JSON');
const bytes=await readFile(resolve(values.project)),project=JSON.parse(bytes),analysis=analyzeProject(project),catalog=resolveCatalog(project),equipment=new Map(project.equipment.map(e=>[e.id,e]));
const groups=project.halls.flatMap(h=>{const result=rackCableGroups(project,analysis,h.id,{detail:true,limit:65536});assert.equal(result.omitted,0);return result.groups;});
const jackets=[...physicalRackJackets(project,groups).values()];
const cords=[...physicalRackCords(jackets).values()];
const traces=cords.map(cord=>{const j=cord.representative,rack=equipment.get(j.group.rackId),item=catalog.items.get(rack.catalogId);return {key:cord.key,rackId:rack.id,radiusM:j.radiusM,port:j.group.port,attachment:j.group.termination.attachment,path:cord.path,roofMinY:(rack.elevation??0)+item.dims.h+.09};});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex'),geometrySourceFiles={};
for(const file of CABLE_PLANNER_SOURCES)geometrySourceFiles[file]=hash(await readFile(file));
const roofFailures={};for(const j of jackets)if(j.roofFailure)roofFailures[j.roofFailure]=(roofFailures[j.roofFailure]??0)+1;
const overhead=jackets.filter(j=>j.group.routing==='overhead'),roofKeys=new Set(overhead.map(j=>j.key));
const roofAudit=auditCableClearance(cords.map(({representative:j},i)=>{
 const route=j.roofRoute,firstBend=route?.segments.findIndex(points=>points.length===4);
 return {...traces[i],path:route?rackRoofPath({...route,segments:route.segments.slice(firstBend)}):traces[i].path};
}),{curveStepM:.0015,toleranceM:0,witnessLimit:100000});
const roofContacts=roofAudit.witnesses.filter(w=>roofKeys.has(w.a.key)||roofKeys.has(w.b.key)),plannedRoofs=overhead.filter(j=>j.roofRoute).length;
const roofBends={sampledSeparationPass:plannedRoofs===overhead.length&&overhead.length>0&&roofContacts.length===0,expected:overhead.length,planned:plannedRoofs,penetratingJacketPairs:roofContacts.length,curveStepM:roofAudit.curveStepM,straightStepM:roofAudit.straightStepM,toleranceM:roofAudit.toleranceM,witnesses:roofContacts.slice(0,32),scope:'Curved roof intakes, horizontal dressing, outlet bends and collector legs versus one another and local/unrouted cords, including joined same-face local pairs. Excludes preceding vertical manager stems and service leads. The full audit retains their contacts. Does not certify supports or an upstream harness.'};
const gpuRackIds=project.equipment.filter(r=>catalog.items.get(r.catalogId)?.category==='gpu-rack').map(r=>r.id),gpuRackSet=new Set(gpuRackIds);
const gpuRacks={...auditCableClearance(traces.filter(t=>gpuRackSet.has(t.rackId)),{curveStepM:.0015,toleranceM:0}),rackIds:gpuRackIds,scope:'GPU-rack complete jackets in this project, including service leads, managers and collectors; 1.5 mm curved chords and zero penetration tolerance. Does not certify continuous clearance, support/hose fit, manufacturer limits or other rack types. The full audit above remains authoritative for whole-scene separation.'};
const localKeys=new Set(cords.filter(c=>c.representative.localCord).map(c=>c.key)),localCords={...auditCableClearance(traces.filter(t=>localKeys.has(t.key)),{curveStepM:.0015,toleranceM:0}),scope:'The joined same-face local cords versus one another only. The full audit retains contacts with other jackets. This does not resolve absent peer ports or certify a complete harness.'};
const byCage=new Map(jackets.map(j=>[j.key,j])),unresolved=new Map();
for(const g of groups)if(g.localConnectionKey){const id=JSON.stringify([g.rackId,g.localConnectionKey]),j=byCage.get(physicalJacketKey(g));if(j?.localCord?.id===id)continue;const record=unresolved.get(id)??{rackId:g.rackId,connectionKey:g.localConnectionKey,visiblePorts:[],failure:j?.localCordFailure??'peer-port-or-shared-cage-unresolved'};if(g.port&&!record.visiblePorts.includes(g.port))record.visiblePorts.push(g.port);unresolved.set(id,record);}
const report={...auditCableClearance(traces),geometryModel:RACK_CABLE_GEOMETRY_MODEL,bends:auditCableBends(traces),project:resolve(values.project),projectSha256:hash(bytes),geometrySourceFiles,logicalPaths:groups.length,sourceCageLeads:jackets.length,joinedLocalCords:cords.filter(c=>c.ends.length===2&&c.representative.localCord).length,unresolvedLocalEnds:jackets.filter(j=>(j.group.localConnectionKey||j.group.routing==='local')&&!j.localCord).map(j=>({rackId:j.group.rackId,port:j.group.port,connectionKey:j.group.localConnectionKey,failure:j.localCordFailure??'peer-port-unresolved'})),serviceOverflows:jackets.filter(j=>j.serviceFits===false).length,managerOverflows:jackets.filter(j=>!j.managerFits).length,roofOverflows:jackets.filter(j=>!j.roofFits).length,roofFailures,plannedRoofs,roofBends,gpuRacks,localCords};
report.unresolvedLocalConnections=[...unresolved.values()];
const output=resolve(values.output);await mkdir(dirname(output),{recursive:true});await writeFile(output,JSON.stringify(report,null,2));
console.log(JSON.stringify({output,sampledSeparationPass:report.sampledSeparationPass,bendContinuityPass:report.bends.continuityPass,roofBendsPass:roofBends.sampledSeparationPass,roofOverflows:report.roofOverflows,jackets:report.jackets,penetratingJacketPairs:report.penetratingJacketPairs,minCandidateGapM:report.minCandidateGapM,byZone:report.byZone}));
if(values['require-clear']&&(!report.sampledSeparationPass||!report.bends.continuityPass||report.serviceOverflows||report.managerOverflows||report.roofOverflows||report.unresolvedLocalEnds.length||report.unresolvedLocalConnections.length))process.exitCode=2;
