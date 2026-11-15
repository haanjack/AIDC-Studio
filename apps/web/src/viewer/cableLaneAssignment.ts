interface Point2 {x:number;y:number}
/** Minimum total straight-line lane length, using a primal/dual assignment.
 * The caller supplies physical endpoints; no logical connection is reassigned. */
export function cableLaneAssignment(starts:readonly Point2[],targets:readonly Point2[]){
 const n=starts.length;if(targets.length!==n)throw new RangeError('Cable lane counts differ');
 const u=new Float64Array(n+1),v=new Float64Array(n+1),p=new Int32Array(n+1),way=new Int32Array(n+1);
 for(let i=1;i<=n;i++){
  p[0]=i;let j0=0;const min=new Float64Array(n+1).fill(Infinity),used=new Uint8Array(n+1);
  do{
   used[j0]=1;const i0=p[j0];let delta=Infinity,j1=0;
   for(let j=1;j<=n;j++)if(!used[j]){
    const cost=Math.hypot(starts[i0-1].x-targets[j-1].x,starts[i0-1].y-targets[j-1].y)-u[i0]-v[j];
    if(cost<min[j]){min[j]=cost;way[j]=j0;}
    if(min[j]<delta){delta=min[j];j1=j;}
   }
   for(let j=0;j<=n;j++)if(used[j]){u[p[j]]+=delta;v[j]-=delta;}else min[j]-=delta;
   j0=j1;
  }while(p[j0]!==0);
  do{const j1=way[j0];p[j0]=p[j1];j0=j1;}while(j0!==0);
 }
 const assignment=new Array<number>(n);for(let j=1;j<=n;j++)assignment[p[j]-1]=j-1;
 return assignment;
}
