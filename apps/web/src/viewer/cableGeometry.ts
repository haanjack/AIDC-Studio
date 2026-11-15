import * as THREE from 'three';
/** A patch cord leaves the connector axially, then returns through a side opening into the rack.
 * Guides keep the lead clear of the chassis and corner post; legacy callers retain a relaxed cubic.
 * This is visual routing, not a bend-radius compliance solver.
 */
export function rackPatchLead(points:THREE.Vector3[],guides?:THREE.Vector3[]):THREE.Curve<THREE.Vector3>{
 if(guides?.length){
  const side=points[3],rising=points[4].y>=side.y,approach=side.clone().add(new THREE.Vector3(0,rising?-.045:.045,0));
  return roundedPath([points[0],points[1],...guides,approach,side],.035);
 }
 const [port,out,,side,next]=points,rising=next.y>=side.y;
 const exit=out.clone().sub(port),c1=port.clone().addScaledVector(exit,1.25);
 const c2=side.clone().add(new THREE.Vector3(0,rising?-.12:.10,0));
 return new THREE.CubicBezierCurve3(port.clone(),c1,c2,side.clone());
}
export function rackPatchPath(points:THREE.Vector3[],guides?:THREE.Vector3[]):THREE.CurvePath<THREE.Vector3>{
 if(points.length<5)return roundedPath(points,.12);
 const path=new THREE.CurvePath<THREE.Vector3>();path.add(rackPatchLead(points,guides));
 const rest=roundedPath(points.slice(3),.14);
 rest.curves.forEach(curve=>path.add(curve));
 return path;
}
export function roundedPath(points: THREE.Vector3[], radius = 0.14): THREE.CurvePath<THREE.Vector3> {
  const path = new THREE.CurvePath<THREE.Vector3>();
  const pts = points.filter((p, i) => i === 0 || p.distanceToSquared(points[i - 1]) > 1e-6);
  if (pts.length < 2) return path;
  let cur = pts[0].clone();
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i];
    if (i === pts.length - 1) {
      path.add(new THREE.LineCurve3(cur, p.clone()));
      break;
    }
    const next = pts[i + 1];
    const dIn = p.clone().sub(cur);
    const dOut = next.clone().sub(p);
    const r = Math.min(radius, dIn.length() / 2, dOut.length() / 2);
    const p1 = p.clone().add(dIn.normalize().multiplyScalar(-r));
    const p2 = p.clone().add(dOut.normalize().multiplyScalar(r));
    if (p1.distanceToSquared(cur) > 1e-8) path.add(new THREE.LineCurve3(cur, p1));
    path.add(new THREE.QuadraticBezierCurve3(p1, p.clone(), p2));
    cur = p2;
  }
  return path;
}
