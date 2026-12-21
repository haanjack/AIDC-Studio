import * as THREE from 'three';
import { buildHallPrims, type HallPrims, rackCableGroups, TrayRouteNetwork, type CablePlanRow, type Hall, type Project, type ProjectAnalysis, type Vec3 } from '@aidc/core';
import { physicalRackJackets } from './physicalRackJackets.ts';
import { collectorPoint, jacketCollector } from './cableCollector.ts';
import { CableObstacles } from './cableObstacles.ts';
import { clearTrayRoute, trayRunCurve } from './trayCableRouting.ts';

class ReversedCurve extends THREE.Curve<THREE.Vector3> {
  constructor(private readonly source: THREE.Curve<THREE.Vector3>) { super(); }
  override getPoint(t: number, target = new THREE.Vector3()) { return this.source.getPoint(1 - t, target); }
  override getTangent(t: number, target = new THREE.Vector3()) { return this.source.getTangent(1 - t, target).negate(); }
  override getLength() { return this.source.getLength(); }
}

function sections(path: THREE.Curve<THREE.Vector3>): THREE.Curve<THREE.Vector3>[] {
  return path instanceof THREE.CurvePath ? path.curves.flatMap(sections) : [path];
}

export function connectedRackCable(project: Project, analysis: ProjectAnalysis, hall: Hall, row: CablePlanRow, scene?: HallPrims | null) {
  const ends = [row.fromEndpoint, row.toEndpoint];
  const ids = ends.map(end => end.equipmentId);
  if (row.state !== 'active' || row.problems.length || ids[0] === ids[1] ||
      ends.some(end => /\/\d+$/.test(end.port)) ||
      ids.some(id => !project.equipment.some(device => device.id === id && device.hallId === hall.id))) return;
  const view = rackCableGroups(project, analysis, hall.id, { rackIds: ids, detail: true, limit: 65536 });
  if (view.omitted) return;
  const jackets = [...physicalRackJackets(project, view.groups).values()];
  const matches = ends.map(end => jackets.filter(jacket =>
    jacket.group.rackId === end.equipmentId && jacket.logicalAddresses.includes(end.port)));
  if (matches.some(choices => choices.length !== 1)) return;
  const [first, last] = matches.map(choices => choices[0]);
  if ([first, last].some(jacket => jacket.logicalAddresses.length !== 1 || jacket.group.routing !== 'overhead' ||
      jacket.group.termination.logicalLanes !== 1 || jacket.unresolvedLocalCollector || !jacket.roofFits ||
      !jacket.managerFits || jacket.serviceFits === false ||
      (jacket.group.portGbps !== undefined && row.speedGbps !== undefined && row.speedGbps > jacket.group.portGbps))) return;


  const hallPoint = (p: THREE.Vector3): Vec3 => ({ x: p.x, y: -p.z, z: p.y });
  const radiusM = first.radiusM;
  if (Math.abs(radiusM - last.radiusM) > 1e-6) return;
  const network = new TrayRouteNetwork((project.trays ?? []).filter(tray => tray.hallId === hall.id));
  const plan = scene ?? buildHallPrims(project,analysis,{hallId:hall.id,detail:'pod'});
  const obstacles = new CableObstacles(hall,project.equipment,plan.pipes,plan.prims);
  const [a,b] = [first,last].map(jacket=>{
    const point=collectorPoint(jacket.group.points.at(-1)!,hall,project.trays,obstacles.guides.get(jacket.group.rackId));
    return jacketCollector(jacket,new THREE.Vector3(point.x,point.z,-point.y),obstacles);
  });
  if (!a || !b) return;
  const {route} = clearTrayRoute(network,obstacles,hallPoint(a.getPoint(1)),hallPoint(b.getPoint(1)),radiusM,hall.clearHeight,row.fabricKey);
  if (!route) return;
  const tray = trayRunCurve(route.points, route, radiusM);
  // Both rack leads point towards the tray, so the destination lead joins in reverse.
  if (a.getPoint(1).distanceTo(tray.getPoint(0)) > 1e-6 || b.getPoint(1).distanceTo(tray.getPoint(1)) > 1e-6 ||
      a.getTangent(1).dot(tray.getTangent(0)) < 0.999 || b.getTangent(1).dot(tray.getTangent(1)) > -0.999) return;
  const path = new THREE.CurvePath<THREE.Vector3>();
  for (const segment of sections(a)) path.add(segment);
  for (const segment of sections(tray)) path.add(segment);
  for (const segment of sections(b).reverse()) path.add(new ReversedCurve(segment));
  const lengthM = path.getLength();
  if (lengthM > row.lengthM + 1e-6) return;
  return { path, radiusM, jacketKeys: new Set([first.key, last.key]), trayIds: route.trayIds, lengthM };
}
