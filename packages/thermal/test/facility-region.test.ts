import {it,expect} from 'vitest';
import {createReferenceProject} from '../../core/src/index.ts';
import {buildThermalCase} from '../src/index.ts';
it('makes the unused notch and an internal courtyard solid through the entire thermal grid',()=>{
 const p=createReferenceProject({pods:1}).project,h=p.halls[0];p.halls=[h];p.equipment=[];p.containments=[];
 Object.assign(h,{width:12,depth:12,clearHeight:4,ceilingPlenumHeight:0,keepouts:[],outline:[{x:0,y:0},{x:12,y:0},{x:12,y:6},{x:6,y:6},{x:6,y:12},{x:0,y:12}],holes:[[{x:2,y:2},{x:4,y:2},{x:4,y:4},{x:2,y:4}]]});
 const c=buildThermalCase(p,{hallId:h.id,cellSize:1,loadFactor:1}),{nx,ny,nz}=c.grid,at=(i:number,j:number,k:number)=>i+nx*(j+ny*k);
 for(let k=0;k<nz;k++){expect(c.solid[at(9,9,k)]).toBe(1);expect(c.solid[at(3,3,k)]).toBe(1);expect(c.solid[at(5,5,k)]).toBe(0);}
});
