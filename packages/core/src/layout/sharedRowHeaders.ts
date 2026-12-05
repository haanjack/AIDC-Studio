import { round6 } from '../model/geometry.ts';
import type { PipeRun } from '../model/types.ts';

/** Size a physical span once when several aligned rack rows tap the same zone trunk. */
export function mergeSharedRowHeaders(runs:PipeRun[],zoneFor:(run:PipeRun)=>string|undefined,diameter:(flowLpm:number)=>number):PipeRun[]{
  const groups=new Map<string,PipeRun[]>();
  const taps=new Map<string,PipeRun[]>();
  const axisFor=(run:PipeRun)=>run.points[0].x!==run.points.at(-1)!.x?'x':'y';
  for(const run of runs){
    if(run.kind==='branch'&&run.rowId){
      const key=JSON.stringify([run.hallId,run.system,run.rowId]);
      const branches=taps.get(key)??[];
      branches.push(run);
      taps.set(key,branches);
    }
    const zone=zoneFor(run);
    if(!zone||run.part!=='row'||!run.flowLpm||run.points.length!==2)continue;
    const axis=axisFor(run),fixed=axis==='x'?'y':'x';
    const [a,b]=run.points;
    if(a[fixed]!==b[fixed]||a.z!==b.z||a[axis]===b[axis])continue;
    const key=JSON.stringify([zone,run.system,axis,a[fixed],a.z]);
    const group=groups.get(key)??[];
    group.push(run);
    groups.set(key,group);
  }
  const replacements=new Map<PipeRun,PipeRun[]>();
  for(const group of groups.values()){
    if(group.length<2)continue;
    const axis=axisFor(group[0]);
    const intervals=group.map(run=>{
      const [a,b]=run.points,from=a[axis],to=b[axis];
      const branches=(taps.get(JSON.stringify([run.hallId,run.system,run.rowId]))??[]).filter(branch=>
        branch.points[0].z===a.z&&(axis==='x'?branch.points[0].y===a.y:branch.points[0].x===a.x));
      const lo=Math.min(from,to),hi=Math.max(from,to);
      return {run,from,to,lo,hi,branches:branches.filter(branch=>branch.points[0][axis]>=lo&&branch.points[0][axis]<=hi)};
    });
    if(!intervals.some((a,i)=>intervals.slice(i+1).some(b=>a.run.rowId!==b.run.rowId&&a.lo<b.hi&&b.lo<a.hi)))continue;
    for(const run of group)replacements.set(run,[]);
    const stations=[...new Set(intervals.flatMap(({lo,hi,branches})=>[lo,hi,...branches.map(branch=>branch.points[0][axis])]))].sort((a,b)=>a-b);
    for(let i=1;i<stations.length;i++){
      const lo=stations[i-1],hi=stations[i],middle=(lo+hi)/2;
      const covering=intervals.filter(interval=>interval.lo<middle&&interval.hi>middle);
      if(!covering.length)continue;
      const {run,from,to}=covering[0];
      const endpoints=to>from?[lo,hi]:[hi,lo];
      const flowLpm=round6(covering.reduce((sum,interval)=>{
        const passed=interval.branches.filter(branch=>interval.to>interval.from?branch.points[0][axis]<middle:branch.points[0][axis]>middle);
        return sum+Math.max(0,interval.run.flowLpm!-passed.reduce((load,branch)=>load+(branch.flowLpm??0),0));
      },0));
      const segments=replacements.get(run)!;
      segments.push({...run,id:segments.length?`${run.id}:span:${segments.length+1}`:run.id,flowLpm,
        dnMM:Math.max(diameter(flowLpm),...covering.map(interval=>interval.run.dnMM)),
        points:endpoints.map(v=>({...run.points[0],[axis]:v}))});
    }
  }
  return runs.flatMap(run=>replacements.get(run)??[run]);
}
