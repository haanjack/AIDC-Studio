import * as T from 'three';
import type {PhysicalRackJacket} from '../../apps/web/src/viewer/physicalRackJackets.ts';
import type {CableSectionRole} from './cable-clearance.ts';
const flatten=(c:T.Curve<T.Vector3>):T.Curve<T.Vector3>[]=>c instanceof T.CurvePath?c.curves.flatMap(flatten):[c];
/** Labels the actual constructed curve tree. It does not infer sections from
 * height, resample a different route, or modify geometry/planner state. */
export function physicalCableSectionRoles(jacket:Pick<PhysicalRackJacket,'localCord'|'leadGuides'|'roofRoute'|'serviceRoute'|'frontRun'>,path:T.CurvePath<T.Vector3>):CableSectionRole[]{
 const all=flatten(path);
 if(jacket.localCord)return all.map(()=>'local-patch');
 const lead=path.curves[0];if(!lead)return [];
 const head=flatten(lead),roles:CableSectionRole[]=head.map(()=>'service-fan');
 if(jacket.serviceRoute){if(jacket.serviceRoute.roles.length!==head.length)throw new Error('Service route roles differ from its curve components');roles.splice(0,roles.length,...jacket.serviceRoute.roles);}
 else if(jacket.frontRun){roles.fill('manager-transition',1);roles[2]='vertical-manager';}
 else if((jacket.leadGuides?.length??0)>=4&&head.length>=2){roles[head.length-2]='side-return';roles[head.length-1]='manager-transition';if(head[head.length-3] instanceof T.LineCurve3)roles[head.length-3]='side-return';}
 else if(jacket.leadGuides?.length&&head.length)roles[head.length-1]='manager-transition';
 const tail=path.curves.slice(1).flatMap(flatten);
 for(const[i,curve]of tail.entries()){
  const a=curve.getPoint(0),b=curve.getPoint(1),vertical=i===0&&curve instanceof T.LineCurve3&&Math.abs(a.x-b.x)<1e-9&&Math.abs(a.z-b.z)<1e-9;
  roles.push(jacket.roofRoute?(vertical?'vertical-manager':'roof-collector'):'legacy-tail');
 }
 if(roles.length!==all.length)throw new Error('Physical cable section map differs from the constructed path');
 return roles;
}
