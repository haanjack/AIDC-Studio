import { findCatalogItem } from '../catalog/catalog.ts';
import { resolveCatalog, withCatalog } from '../catalog/registry.ts';
import { cduWorldPorts } from '../layout/cduPorts.ts';
import { autoSizeHall } from '../layout/autosize.ts';
import { layoutOptionsFromProject } from '../layout/fit.ts';
import { createGpuExampleProject } from '../layout/samples/gpuExamples.ts';
import { prepareHydraulics, evaluateHydraulics, hydraulicFluid, hydraulicSettings, pipePressureDropKPa } from '../hydraulics/index.ts';
import { boreM } from '../hydraulics/solver.ts';
import type { CatalogItem, EquipmentInstance, Project, Vec3 } from '../model/types.ts';

export type Mi355xCoolingMode = 'row' | 'rack';

const RACK_ID = 'amd-mi355x-dlc-8x';
const CDU_WIDTH_M = .480;
const SERVER_DEPTH_M = .89535;
const SIDE_LANE_M = .14;
const FRAME_SIDE_M = .020;
// Comparable 48U / eight-node MI355X cabinets use a 1,500 mm depth. Reserve
// the space behind the chassis for fitting removal and the primary risers.
const REAR_SERVICE_BAY_M = .40;
const FRONT_SETBACK_M = .155;
const DOOR_AND_FRAME_M = .04;
const FRONT_AISLE_M = 1.5;
const REAR_AISLE_M = 1.2;
const TCS_MANIFOLD_M = 1.85;
const normalSpeedPct = 60;

interface StudyPipe {
  a: Vec3;
  b: Vec3;
  dnMM: number;
  return: boolean;
  circuit: 'FWS' | 'TCS';
  terminalId?: string;
}

interface Terminal {
  id: string;
  port: Vec3;
  flow: number;
  runY: number;
  dropY?: number;
}

const distance = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const fluid = hydraulicFluid(hydraulicSettings({}));
const dnSeries = [25, 32, 40, 50, 65, 80, 100, 125, 150, 200, 250, 300, 350, 400, 450, 500];

function sizedDn(lpm: number) {
  return dnSeries.find(dn => lpm / 60000 / (Math.PI * boreM(dn) ** 2 / 4) <= 2) ?? 500;
}

// Prescribed design flow at each CDU. A closed facility supply/return tree is routed
// from the same hall wall handoff in each alternative. The plant and CDU HX losses are outside this boundary.
function facilityCircuit(terminals: Terminal[], returning: boolean) {
  const z = returning ? 4.22 : 3.68;
  const rootX = returning ? .90 : .55;
  const rootY = .55;
  const byRow = new Map<number, Terminal[]>();
  for (const terminal of terminals) {
    const row = byRow.get(terminal.runY);
    if (row) row.push(terminal);
    else byRow.set(terminal.runY, [terminal]);
  }
  const rows = [...byRow].sort((a, b) => a[0] - b[0]);
  const pipes: StudyPipe[] = [];
  const section = (a: Vec3, b: Vec3, flow: number, localLoss: number, terminalId?: string) => {
    const length = distance(a, b);
    if (length < 1e-6) return 0;
    const dnMM = sizedDn(flow);
    pipes.push({a, b, dnMM, return: returning, circuit: 'FWS', terminalId});
    return pipePressureDropKPa(flow, length, dnMM, fluid, localLoss);
  };
  const losses = new Map<string,number>();
  let total = terminals.reduce((sum, terminal) => sum + terminal.flow, 0);
  let trunkY = rootY;
  let trunkLoss = 0;
  for (const [y, row] of rows) {
    trunkLoss += section({x:rootX,y:trunkY,z}, {x:rootX,y,z}, total, .25);
    const feeds = row.sort((a, b) => a.port.x - b.port.x);
    let remaining = feeds.reduce((sum, terminal) => sum + terminal.flow, 0);
    total -= remaining;
    let x = rootX;
    let loss = trunkLoss;
    for (const terminal of feeds) {
      const portX = terminal.port.x;
      loss += section({x,y,z}, {x:portX,y,z}, remaining, .25);
      remaining -= terminal.flow;
      x = portX;
      const drop = {x,y:terminal.dropY ?? terminal.port.y,z};
      const dropEnd = {...drop,z:terminal.port.z};
      const branch = section({x,y,z}, drop, terminal.flow, .8, terminal.id) + section(drop,dropEnd,terminal.flow,1.5,terminal.id)
        + section(dropEnd,terminal.port,terminal.flow,1.0,terminal.id);
      losses.set(terminal.id, loss + branch);
    }
    trunkY = y;
  }
  return { pipes, losses };
}

function rackEnvelope() {
  const requiredWidth = CDU_WIDTH_M + 2 * (SIDE_LANE_M + FRAME_SIDE_M);
  const requiredDepth = SERVER_DEPTH_M + FRONT_SETBACK_M + REAR_SERVICE_BAY_M + DOOR_AND_FRAME_M;
  return {
    width: Math.ceil(requiredWidth * 10 - 1e-8) / 10,
    depth: Math.ceil(requiredDepth * 10 - 1e-8) / 10,
    requiredWidth, requiredDepth, sideLaneM: SIDE_LANE_M, rearBayM: REAR_SERVICE_BAY_M,
    frontAisleM: FRONT_AISLE_M, rearAisleM: REAR_AISLE_M,
  };
}

function createLayout(mode: Mi355xCoolingMode) {
  const project = createGpuExampleProject('mi355x', 1024);
  const hall = project.halls[0];
  if (mode === 'rack') {
    const base = findCatalogItem(RACK_ID)!;
    const { width, depth } = rackEnvelope();
    project.catalogExtensions = [{ ...base, dims: {...base.dims,w:width,d:depth},
      clearance: {...base.clearance,front:FRONT_AISLE_M,rear:REAR_AISLE_M} }];
  }
  const result = withCatalog(resolveCatalog(project), () => {
    const base = layoutOptionsFromProject(project, hall);
    return autoSizeHall(project, hall.id, {
      templateId: hall.layoutPolicy!.templateId,
      template: {...base.template, racksPerRow:6, rowsPerPod:2, shortSecondRow:false,
        ...(mode==='rack' ? {cdusPerPod:0,cdusExact:true} : {})},
      pods:9, services:base.services, crahCatalogId:project.cooling.crahCatalogId,
      marginM:1, podsPerWave:2, servicesZone:'row-ends', reserveServicePositions:false,
      grid:{auto:false,orientation:'x',columns:3}, crahStrategy:'perimeter', crahWalls:'auto',
      autoSize:true, rightSize:true, budgets:'fit',
    });
  });
  if (!result.ok || result.analysis.summary.gpus !== 6912) throw Error('MI355X hall layout did not fit');
  project.cooling.hydraulics = {...project.cooling.hydraulics,pumpSpeedPct:normalSpeedPct};
  return project;
}

function serviceClearance(racks: EquipmentInstance[], item: CatalogItem) {
  const measured = {front:Infinity,rear:Infinity};
  for (const rack of racks) {
    const opposite = racks.filter(other => other.id !== rack.id && Math.abs(rack.position.x - other.position.x) < .01 &&
      Math.abs((rack.rotationDeg - other.rotationDeg + 360) % 360 - 180) < .01);
    for (const other of opposite) {
      const dir = rack.rotationDeg === 0 ? 1 : -1;
      const gap = (other.position.y - rack.position.y) * dir;
      const side = gap > 0 ? 'front' : 'rear';
      measured[side] = Math.min(measured[side], Math.abs(gap)-item.dims.d);
    }
  }
  return {front:measured.front,rear:measured.rear};
}

function analyzeCase(project: Project, mode: Mi355xCoolingMode) {
  const hall = project.halls[0];
  const racks = project.equipment.filter(e=>e.catalogId===RACK_ID);
  const rowCdus = project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
  const rackItem = findCatalogItem(RACK_ID)!;
  if (racks.length !== 108 || rowCdus.length !== (mode === 'row' ? 18 : 0)) throw Error('Unexpected rack or CDU quantity');
  const requiredLpm = rackItem.cooling!.liquidFlowLpm;
  const rackHeat = rackItem.power!.nameplateKW * rackItem.cooling!.liquidFraction;
  const primaryLpm = rackHeat * 60000 / (fluid.densityKgM3 * fluid.cpKJkgK * (project.cooling.fwsReturnC - project.cooling.fwsSupplyC));
  const modelDpKPa = 40;
  const row = mode === 'row' ? prepareHydraulics(project,hall.id) : undefined;
  const normal = row && evaluateHydraulics(project,row,undefined,{includePipes:false});
  const outageReports = rowCdus.map(cdu=>{
    const solved = evaluateHydraulics(project,prepareHydraulics(project,hall.id,{offlineCduIds:[cdu.id]}),undefined,{includePipes:false});
    return {solved,under:solved.racks.filter(rack=>rack.flowLpm < requiredLpm-.01).length};
  });
  if (normal && (!normal.converged || outageReports.some(report=>!report.solved.converged))) throw Error('MI355X hydraulic solver did not converge');
  const worst = [...outageReports].sort((a,b) => b.under-a.under ||
    Math.min(...a.solved.racks.map(r=>r.flowLpm))-Math.min(...b.solved.racks.map(r=>r.flowLpm)))[0];
  const fwsSides = [false,true].map(returning => facilityCircuit(mode==='row' ? rowCdus.map(cdu=>{
    const item = findCatalogItem(cdu.catalogId)!;
    const port = cduWorldPorts(cdu,item.dims,item.cdu?.pipeConnections).find(p=>p.id===(returning?'fws-return':'fws-supply'))!.tip;
    const loop = normal!.loops.find(l=>l.cduIds.includes(cdu.id))!;
    return {id:cdu.id,port,runY:port.y+(returning?-.40:.10),dropY:returning?port.y-.40:undefined,flow:primaryLpm*loop.rackIds.length/loop.cduIds.length};
  }) : racks.map(rack=>{
    const dir = rack.rotationDeg === 0 ? -1 : 1;
    const y = rack.position.y+dir*(rackItem.dims.d/2-.06);
    const port = {x:rack.position.x+(returning?.075:-.075),y:rack.position.y+dir*.307,z:.20};
    return {id:rack.id,port,dropY:y,runY:y+dir*(returning?.35:.17),flow:primaryLpm};
  }), returning));
  const localCircuits = row ? [] : racks.flatMap(rack => [false, true].map(returning => {
    const direction = rack.rotationDeg === 0 ? -1 : 1;
    const x = rack.position.x + (returning ? .30 : -.30);
    const y = rack.position.y + direction * (rackItem.dims.d / 2 - .08);
    const bottom = {x,y,z:.27};
    const top = {x,y,z:.27+TCS_MANIFOLD_M};
    const port = {x:x+(returning?-.14:.14),y:rack.position.y+direction*.307,z:.13};
    const fields = {dnMM:50, return:returning, circuit:'TCS' as const, terminalId:rack.id};
    return {jumper:{a:port,b:bottom,...fields}, manifold:{a:bottom,b:top,...fields}};
  }));
  const tcs: StudyPipe[] = row ? row.graph.edges.flatMap(edge=>{
    const run = row.network.runs.find(candidate=>edge.runIds?.includes(candidate.id));
    return edge.kind==='pipe'&&run ? [{a:row.graph.nodes[edge.from].position,b:row.graph.nodes[edge.to].position,
      dnMM:edge.dnMM!,return:run.system==='tcs-return',circuit:'TCS'}] : [];
  }) : localCircuits.flatMap(({jumper,manifold}) => [jumper,manifold]);
  const fws = fwsSides.flatMap(side=>side.pipes);
  const pipes = [...tcs,...fws];
  const pipeM = (segments: StudyPipe[]) => segments.reduce((sum,pipe)=>sum+distance(pipe.a,pipe.b),0);
  const fwsWorstKPa = Math.max(...[...fwsSides[0].losses].map(([id,loss])=>loss+fwsSides[1].losses.get(id)!));
  // Each local circuit has the same two jumpers. The rack reference includes the manifolds.
  const localHeadKPa = modelDpKPa + localCircuits.slice(0,2).reduce((sum, {jumper}) =>
    sum + pipePressureDropKPa(requiredLpm,distance(jumper.a,jumper.b),jumper.dnMM,fluid,2),0);
  const equipment = project.equipment.map(e=>{
    const item=findCatalogItem(e.catalogId)!;
    return {id:e.id,position:e.position,rotation:e.rotationDeg,category:item.category,dims:item.dims,tag:e.tag};
  });
  return {
    mode, equipment, pipes, width:hall.width, depth:hall.depth, areaM2:hall.width*hall.depth,
    rack: rackItem.dims, clearances:serviceClearance(racks,rackItem), cduCount:row ? rowCdus.length : racks.length,
    tcsM:row ? pipeM(tcs)+racks.length*TCS_MANIFOLD_M*2 : pipeM(tcs), fwsM:pipeM(fws),
    requiredLpm, normalLpm:normal ? Math.min(...normal.racks.map(r=>r.flowLpm)) : requiredLpm,
    rackDpKPa:normal ? Math.min(...normal.racks.map(r=>r.dpKPa)) : modelDpKPa,
    pumpHeadKPa:normal ? Math.max(...normal.pumps.map(p=>p.externalDpKPa)) : localHeadKPa,
    fwsWorstKPa, facilityFlowLpm:primaryLpm*racks.length,
    outageRackCount:worst ? worst.under : 1,
    outageLpm:worst ? Math.min(...worst.solved.racks.map(r=>r.flowLpm)) : 0,
    outageRackIds:worst ? worst.solved.racks.filter(r=>r.flowLpm<requiredLpm-.01).map(r=>r.equipmentId) : [racks[0].id],
  };
}

export function mi355xCoolingStudy() {
  const calculate = (mode: Mi355xCoolingMode) => {
    const project=createLayout(mode);
    return withCatalog(resolveCatalog(project),()=>analyzeCase(project,mode));
  };
  return { envelope: rackEnvelope(), row:calculate('row'), rack:calculate('rack'), pumpSpeedPct: normalSpeedPct };
}

export type Mi355xCoolingStudy = ReturnType<typeof mi355xCoolingStudy>;
