import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {Box3, Line3, Vector3} from 'three';
import {
  clearanceRect, createGpuExampleProject, evaluateHydraulics, findCatalogItem, instanceRect,
  pipeOdM, prepareHydraulics, rectsOverlap, round6, TCS_PIPE_CLEARANCE_M, validateProjectFile, withHeliosCduLayout,
} from '@aidc/core';
import {galleryFeedProfile, gallerySpanClear} from '../../packages/core/src/layout/galleryElevation.ts';

// From the repository root: node --import tsx tools/quality/helios-gallery-study.mjs 4032 output.json
// Build a new transport-aisle study. Imported halls can have fixed services and reservations.
const [size, output, target = '3'] = process.argv.slice(2);
const gpuCount = Number(size);
const targetM = Number(target);
assert.ok(Number.isInteger(gpuCount) && output && Number.isFinite(targetM) && targetM > 0,
  'Pass a Helios GPU count, an output project filename, and optionally a cross-aisle width in metres.');

const original = createGpuExampleProject('helios-mi455x', gpuCount);
const [originalHall] = original.halls;
const blocks = [];
const rackBoxes = original.equipment.flatMap(equipment => {
  const item = findCatalogItem(equipment.catalogId);
  return item?.category.endsWith('-rack') ? [clearanceRect(equipment, item)] : [];
});
for (const box of rackBoxes.sort((a,b) => a.x - b.x)) {
  const previous = blocks.at(-1);
  if (previous && box.x <= previous.end + 0.14) previous.end = Math.max(previous.end, box.x + box.w);
  else blocks.push({start: box.x, end: box.x + box.w});
}
const minimumM = Math.max(targetM, originalHall.layoutPolicy.corridors.transportM);
const gaps = blocks.slice(1).flatMap((block, i) => {
  const start = blocks[i].end;
  const end = block.start;
  return end - start >= originalHall.layoutPolicy.corridors.transportM - 1e-6 ? [{start,end}] : [];
});
const maxGapM = Math.max(minimumM, ...gaps.map(gap => gap.end - gap.start));

function study(widthM) {
  const project = structuredClone(original);
  const [hall] = project.halls;
  const cuts = gaps.filter(gap => gap.end - gap.start > widthM + 1e-6);
  const x = value => round6(value - cuts.reduce((removed,{start,end}) =>
    removed + Math.max(0,Math.min(1,(value-start)/(end-start))) * (end-start-widthM),0));
  const point = value => ({...value,x:x(value.x)});
  const box = value => ({...value,x:x(value.x),w:round6(x(value.x+value.w)-x(value.x))});
  if (cuts.length) {
    for (const equipment of project.equipment) equipment.position = point(equipment.position);
    for (const item of [...hall.keepouts,...project.containments,...(project.reservations??[]),...(project.servicesZones??[])])
      item.rect = box(item.rect);
    for (const tray of project.trays) tray.points = tray.points.map(point);
    for (const busway of project.busways) {
      busway.points = busway.points.map(point);
      if (busway.tapoffs) busway.tapoffs = busway.tapoffs.map(point);
    }
    hall.width = x(hall.width);
  }

  const outer = withHeliosCduLayout(project,hall.id,'partitioned');
  const [studyHall] = outer.halls;
  studyHall.tcsRouting = {mode:'header-hose',rackCdus:{}};
  studyHall.tcsZoneRouting = {
    feedProfile:'single-transition',trunk:'outer-end',feed:'near',alignFeed:true,straightFeed:'level',rackReturnTier:'above-trays',
  };
  const equipment = outer.equipment.flatMap(unit => {
    const item = findCatalogItem(unit.catalogId);
    return item && item.category !== 'switch' ? [{unit,item,body:instanceRect(unit,item),service:clearanceRect(unit,item)}] : [];
  });
  const floor = equipment.filter(e => !e.unit.elevation);
  if (floor.some((a,i) => floor.slice(i+1).some(b => rectsOverlap(a.body,b.service)||rectsOverlap(a.service,b.body))))
    throw new Error('Equipment service clearances overlap.');
  const ready = prepareHydraulics(outer,hall.id);
  const result = evaluateHydraulics(outer,ready,undefined,{includePipes:false});
  const {runs} = ready.network;
  const feeds = runs.filter(run => run.id.includes(':gallery-feed'));
  const cdus = equipment.filter(e => e.item.category === 'cdu');
  const zones = new Set(cdus.map(e => e.unit.meta.coolingZone)).size;
  if (feeds.length !== zones * 2 || feeds.some(run => run.points.length !== 2 || !galleryFeedProfile(run.points).valid))
    throw new Error('A cooling zone lacks a continuous straight supply or return feed.');
  const margin = TCS_PIPE_CLEARANCE_M.value;
  for (const {unit,item,body} of equipment.filter(e => e.unit.meta?.mechanicalGalleryAir || e.item.category === 'fan-wall')) {
    const z = unit.elevation ?? 0;
    const obstacle = {min:{x:body.x,y:body.y,z},max:{x:body.x+body.w,y:body.y+body.d,z:z+item.dims.h}};
    if (runs.some(run => run.points.slice(1).some((p,i) =>
      !gallerySpanClear(run.points[i],p,obstacle,pipeOdM(run.dnMM)/2+margin))))
      throw new Error(`Pipe clearance failed at ${unit.tag}.`);
  }
  if (!pipesClear(runs,margin)) throw new Error('Supply, return or rack hose clearance failed.');
  const racks = equipment.filter(e => e.item.category === 'gpu-rack');
  const hosesByRack = Map.groupBy(runs.filter(run => run.medium === 'hose'), run => run.equipmentId);
  if (racks.some(({unit}) => {
    const hoses = hosesByRack.get(unit.id) ?? [];
    return hoses.length !== 2 || new Set(hoses.map(hose => hose.system)).size !== 2;
  })) throw new Error('A rack is missing its supply and return hose pair.');
  if (!result.converged || result.warnings.some(w => w.code === 'thermal-not-converged') ||
      result.racks.length !== racks.length || result.racks.some(rack => rack.flowLpm < rack.requiredFlowLpm))
    throw new Error('Normal hydraulic and heat transport requirements were not met.');
  assert.ok(validateProjectFile(outer).project,'Generated study failed schema validation.');
  return {project:outer,widthM:studyHall.width,depthM:studyHall.depth,zones,
    gapsM:gaps.map(gap => round6(x(gap.end)-x(gap.start))), minimumFlowLpm:Math.min(...result.racks.map(r => r.flowLpm))};
}

function pipesClear(runs,margin) {
  const a = new Vector3(), b = new Vector3();
  const items = runs.map(run => {
    const radius = pipeOdM(run.dnMM)/2;
    const points = run.points.map(p => new Vector3(p.x,p.y,p.z));
    const bounds = ps => new Box3().setFromPoints(ps).expandByScalar(radius+margin/2);
    return {run,radius,box:bounds(points),segments:points.slice(1).map((p,i) =>
      ({line:new Line3(points[i],p),box:bounds([points[i],p])}))};
  });
  return items.every((u,i) => items.slice(i+1).every(v => {
    if (u.run.system === v.run.system && !(u.run.medium === 'hose' && v.run.medium === 'hose')) return true;
    if (!u.box.intersectsBox(v.box)) return true;
    const minimum = (u.radius+v.radius+margin-1e-6)**2;
    return !u.segments.some(x => v.segments.some(y =>
      x.box.intersectsBox(y.box) && x.line.distanceSqToLine3(y.line,a,b) < minimum));
  }));
}

const failures = [];
for (let i=0; i<=Math.ceil((maxGapM-minimumM)*10); i++) {
  const width = round6(Math.min(maxGapM,minimumM+i/10));
  try {
    const {project,...summary} = study(width);
    writeFileSync(output,JSON.stringify(project,null,2)+'\n');
    console.log(JSON.stringify({gpuCount,...summary,rejected:failures}));
    break;
  } catch (error) {
    failures.push({width,reason:error.message});
    if (width >= round6(maxGapM)) throw new Error(JSON.stringify({gpuCount,rejected:failures}));
  }
}
