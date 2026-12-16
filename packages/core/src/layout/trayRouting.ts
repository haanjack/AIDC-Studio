import type {CableTray,Vec3} from '../model/types.ts';

const EPS=.000001;
const sub=(a:Vec3,b:Vec3):Vec3=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const dot=(a:Vec3,b:Vec3)=>a.x*b.x+a.y*b.y+a.z*b.z;
const distance=(a:Vec3,b:Vec3)=>Math.hypot(a.x-b.x,a.y-b.y,a.z-b.z);
const lerp=(a:Vec3,b:Vec3,t:number):Vec3=>({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t,z:a.z+(b.z-a.z)*t});
const clamp=(t:number)=>Math.max(0,Math.min(1,t));
type Segment={id:string;index:number;tray:CableTray;a:Vec3;b:Vec3;length:number;cuts:number[];nodes:number[]};
type Edge={to:number;length:number;segment:Segment};
type Attachment={segment:Segment;t:number;point:Vec3;cost:number};
export type TrayRouteFailure='no-start-tray'|'no-end-tray'|'disconnected-trays'|'above-ceiling';
export interface RegisteredTrayRoute {
  points:Vec3[];backbone:Vec3[];centres:Vec3[];trayIds:string[];minimumWidthM:number;intakeDistancesM:[number,number];
  basis:'registered-centrelines/1';junctionToleranceM:number;laneFraction:number;
  /** Local width at each attachment; a narrow remote branch need not force a waterfall. */
  intakeWidthsM?:[number,number];
  /** Fractions of original stored tray segments traversed by the routing graph. */
  sections?: {trayId:string;segmentIndex:number;from:number;to:number}[];
}

/** Only coincident 3D centreline joints connect. A planar crossing at another
 * elevation/tier is not a junction; an explicit drop may join tiers. These are
 * routing corridors, not a cable-capacity, fitting or installation certificate. */
export class TrayRouteNetwork {
  private segments:Segment[]=[];
  private points:Vec3[]=[];
  private edges:Edge[][]=[];
  readonly invalidTrayIds:string[]=[];
  constructor(trays:readonly CableTray[]){
    if(new Set(trays.map(t=>t.hallId)).size>1)throw new RangeError('A tray network must use one hall coordinate system');
    for(const tray of [...trays].sort((a,b)=>a.id.localeCompare(b.id))){
      if(!Number.isFinite(tray.widthM)||tray.widthM<=0||tray.points.some(p=>![p.x,p.y,p.z].every(Number.isFinite))){this.invalidTrayIds.push(tray.id);continue;}
      for(let i=1;i<tray.points.length;i++){const a=tray.points[i-1],b=tray.points[i],length=distance(a,b);if(length>EPS)this.segments.push({id:`${tray.id}/${i}`,index:i-1,tray,a,b,length,cuts:[0,1],nodes:[]});}
    }
    const joins:{a:Segment;ta:number;b:Segment;tb:number}[]=[];
    const cut=(s:Segment,t:number)=>{const old=s.cuts.find(v=>Math.abs(v-t)*s.length<=EPS);if(old!==undefined)return old;s.cuts.push(t);return t;};
    const join=(a:Segment,ta:number,b:Segment,tb:number)=>{if(distance(lerp(a.a,a.b,ta),lerp(b.a,b.b,tb))<=EPS)joins.push({a,ta:cut(a,ta),b,tb:cut(b,tb)});};
    for(let i=0;i<this.segments.length;i++)for(let j=i+1;j<this.segments.length;j++){
      const a=this.segments[i],b=this.segments[j];
      if((a.tray.tier??'T1')!==(b.tray.tier??'T1')&&a.tray.kind!=='drop'&&b.tray.kind!=='drop')continue;
      if((['x','y','z'] as const).some(k=>Math.max(a.a[k],a.b[k])+EPS<Math.min(b.a[k],b.b[k])||Math.max(b.a[k],b.b[k])+EPS<Math.min(a.a[k],a.b[k])))continue;
      const u=sub(a.b,a.a),v=sub(b.b,b.a),w=sub(a.a,b.a),aa=dot(u,u),bb=dot(u,v),cc=dot(v,v),dd=dot(u,w),ee=dot(v,w),den=aa*cc-bb*bb;
      if(den>aa*cc*1e-12){const ta=(bb*ee-cc*dd)/den,tb=(aa*ee-bb*dd)/den;if(ta>=-EPS/a.length&&ta<=1+EPS/a.length&&tb>=-EPS/b.length&&tb<=1+EPS/b.length)join(a,clamp(ta),b,clamp(tb));}
      // Endpoint projections also split T joints and collinear overlaps.
      for(const ta of [0,1])join(a,ta,b,clamp(dot(sub(lerp(a.a,a.b,ta),b.a),v)/cc));
      for(const tb of [0,1])join(a,clamp(dot(sub(lerp(b.a,b.b,tb),a.a),u)/aa),b,tb);
    }
    for(const s of this.segments){s.cuts.sort((a,b)=>a-b);s.nodes=s.cuts.map(t=>{this.points.push(lerp(s.a,s.b,t));return this.points.length-1;});}
    const parent=this.points.map((_,i)=>i),find=(i:number):number=>parent[i]===i?i:(parent[i]=find(parent[i]));
    for(const j of joins){const a=find(j.a.nodes[j.a.cuts.indexOf(j.ta)]),b=find(j.b.nodes[j.b.cuts.indexOf(j.tb)]);parent[Math.max(a,b)]=Math.min(a,b);}
    this.edges=this.points.map(()=>[]);
    for(const s of this.segments){s.nodes=s.nodes.map(find);for(let i=1;i<s.nodes.length;i++){const a=s.nodes[i-1],b=s.nodes[i];if(a===b)continue;const length=(s.cuts[i]-s.cuts[i-1])*s.length;this.edges[a].push({to:b,length,segment:s});this.edges[b].push({to:a,length,segment:s});}}
  }
  route(from:Vec3,to:Vec3,options:{fabricKey?:string;radiusM?:number;centerAboveDeckM?:number;maxIntakeM?:number;ceilingM?:number;laneFraction?:number;preferLocalIntakes?:boolean;exclude?:ReadonlySet<string>}={}):{route?:RegisteredTrayRoute;failure?:TrayRouteFailure}{
    const radius=options.radiusM??.004,above=options.centerAboveDeckM??.05,maxIntake=options.maxIntakeM??1.25,lane=Math.max(-1,Math.min(1,options.laneFraction??0));
    if(![from.x,from.y,from.z,to.x,to.y,to.z,radius,above,maxIntake,lane].every(Number.isFinite)||radius<=0||above<radius||maxIntake<=0||options.ceilingM!==undefined&&!Number.isFinite(options.ceilingM))throw new RangeError('Invalid tray-route bounds');
    const usableWidth=(s:Segment)=>s.tray.kind==='drop'?Math.min(.3,s.tray.widthM):s.tray.widthM;
    const allowed=(s:Segment)=>!options.exclude?.has(s.tray.id)&&usableWidth(s)>=radius*2+.03&&(!options.fabricKey||!s.tray.carries?.length||s.tray.carries.includes(options.fabricKey));
    const attachments=(point:Vec3):Attachment[]=>this.segments.filter(s=>allowed(s)&&Math.abs(s.a.z-s.b.z)<EPS&&s.a.z+above>point.z+radius).flatMap(segment=>{
      const d=sub(segment.b,segment.a),t=clamp(dot(sub(point,segment.a),d)/dot(d,d)),p=lerp(segment.a,segment.b,t),horizontal=Math.hypot(point.x-p.x,point.y-p.y);
      return horizontal<=maxIntake?[{segment,t,point:p,cost:horizontal+Math.abs(p.z+above-point.z)}]:[];
    });
    const starts=attachments(from),ends=attachments(to);if(!starts.length)return{failure:'no-start-tray'};if(!ends.length)return{failure:'no-end-tray'};
    const n = this.points.length, start = n, end = n + 1;
    const extraPoints: Vec3[] = [from, to];
    const pointAt = (idx: number): Vec3 => (idx < n ? this.points[idx] : extraPoints[idx - n]);
    type RouteEdge = { to: number; length: number; segment?: Segment; attachment?: Attachment };
    // Virtual edges only: base graph `this.edges` stays read-only and uncloned across all route() calls.
    const virtualAdj = new Map<number, RouteEdge[]>();
    const add = (a: number, b: number, length: number, data: { segment?: Segment; attachment?: Attachment }) => {
      let la = virtualAdj.get(a); if (!la) { la = []; virtualAdj.set(a, la); }
      la.push({ to: b, length, ...data });
      let lb = virtualAdj.get(b); if (!lb) { lb = []; virtualAdj.set(b, lb); }
      lb.push({ to: a, length, ...data });
    };
    const attach = (a: Attachment, which: number) => {
      const node = n + extraPoints.length;
      extraPoints.push(a.point);
      // Charge for unsupported travel outside the intake. A diagonal jump to a
      // cross-tray should not beat the ladder directly over a cabinet.
      const span=Math.hypot(pointAt(which).x-a.point.x,pointAt(which).y-a.point.y);
      const penalty=options.preferLocalIntakes?4*Math.max(0,span+radius+.012-usableWidth(a.segment)/2):0;
      add(which, node, a.cost+penalty, { attachment: a });
      for (let i = 0; i < a.segment.nodes.length; i++) add(node, a.segment.nodes[i], Math.abs(a.t - a.segment.cuts[i]) * a.segment.length, { segment: a.segment });
      return node;
    };
    const sn = starts.map(a => attach(a, start)), en = ends.map(a => attach(a, end));
    for (let i = 0; i < starts.length; i++) for (let j = 0; j < ends.length; j++) if (starts[i].segment === ends[j].segment) add(sn[i], en[j], Math.abs(starts[i].t - ends[j].t) * starts[i].segment.length, { segment: starts[i].segment });
    const totalNodes = n + extraPoints.length;
    const costs = new Float64Array(totalNodes).fill(Infinity);
    const previous = new Int32Array(totalNodes).fill(-1);
    const via: ({ segment?: Segment; attachment?: Attachment } | undefined)[] = new Array(totalNodes);
    const visited = new Uint8Array(totalNodes);
    costs[start] = 0;
    // Binary min-heap Dijkstra: O((V + E) log V) with zero per-call graph cloning.
    const heapNodes: number[] = [start];
    const heapCosts: number[] = [0];
    const pushHeap = (node: number, cost: number) => {
      heapNodes.push(node); heapCosts.push(cost);
      let idx = heapNodes.length - 1;
      while (idx > 0) {
        const parent = (idx - 1) >> 1;
        if (heapCosts[parent] <= heapCosts[idx]) break;
        const tn = heapNodes[parent]; heapNodes[parent] = heapNodes[idx]; heapNodes[idx] = tn;
        const tc = heapCosts[parent]; heapCosts[parent] = heapCosts[idx]; heapCosts[idx] = tc;
        idx = parent;
      }
    };
    const popHeap = () => {
      const top = heapNodes[0];
      const ln = heapNodes.pop()!, lc = heapCosts.pop()!;
      if (heapNodes.length) {
        heapNodes[0] = ln; heapCosts[0] = lc;
        let idx = 0;
        for (;;) {
          const l = 2 * idx + 1, r = l + 1;
          let m = idx;
          if (l < heapNodes.length && heapCosts[l] < heapCosts[m]) m = l;
          if (r < heapNodes.length && heapCosts[r] < heapCosts[m]) m = r;
          if (m === idx) break;
          const tn = heapNodes[m]; heapNodes[m] = heapNodes[idx]; heapNodes[idx] = tn;
          const tc = heapCosts[m]; heapCosts[m] = heapCosts[idx]; heapCosts[idx] = tc;
          idx = m;
        }
      }
      return top;
    };
    const relax = (current: number, edge: RouteEdge) => {
      if (visited[edge.to]) return;
      const next = costs[current] + edge.length;
      if (next < costs[edge.to] - 1e-9) {
        costs[edge.to] = next;
        previous[edge.to] = current;
        via[edge.to] = edge;
        pushHeap(edge.to, next);
      }
    };
    while (heapNodes.length) {
      const current = popHeap();
      if (visited[current]) continue;
      if (current === end) break;
      visited[current] = 1;
      if (current < n) {
        const base = this.edges[current];
        for (let i = 0; i < base.length; i++) if (allowed(base[i].segment)) relax(current, base[i]);
      }
      const extra = virtualAdj.get(current);
      if (extra) for (let i = 0; i < extra.length; i++) relax(current, extra[i]);
    }
    if (!Number.isFinite(costs[end])) return { failure: 'disconnected-trays' };
    const chain: number[] = []; for (let p = end; p !== start; p = previous[p]) chain.unshift(p); chain.unshift(start);
    const first = via[chain[1]]!.attachment!, last = via[end]!.attachment!, backbone: Vec3[] = [], widths: number[] = [], ids: string[] = [], sections: NonNullable<RegisteredTrayRoute['sections']> = [];
    for (let i = 1; i < chain.length - 1; i++) {
      const p = pointAt(chain[i]), incoming = via[chain[i]]?.segment, outgoing = via[chain[i + 1]]?.segment;
      const width = Math.min(incoming?usableWidth(incoming):Infinity, outgoing?usableWidth(outgoing):Infinity);
      if (!backbone.length || distance(backbone.at(-1)!, p) > EPS) { backbone.push({ ...p }); widths.push(width); } else widths[widths.length - 1] = Math.min(widths.at(-1)!, width);
      if (outgoing && !ids.includes(outgoing.tray.id)) ids.push(outgoing.tray.id);
      if (outgoing) { const direction = sub(outgoing.b, outgoing.a), den = outgoing.length ** 2, ta = clamp(dot(sub(p, outgoing.a), direction) / den), tb = clamp(dot(sub(pointAt(chain[i + 1]), outgoing.a), direction) / den); if (Math.abs(ta - tb) * outgoing.length > EPS) sections.push({ trayId: outgoing.tray.id, segmentIndex: outgoing.index, from: Math.min(ta, tb), to: Math.max(ta, tb) }); }
    }
    const horizontal=(a:Vec3,b:Vec3)=>{const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);return len<EPS?null:{x:-dy/len,y:dx/len};};
    const normals=backbone.slice(1).map((p,i)=>horizontal(backbone[i],p));
    let previousNormal:{x:number;y:number}|null=null;
    for(const normal of normals)if(normal){const reverse=previousNormal?normal.x*previousNormal.x+normal.y*previousNormal.y<0:Math.abs(normal.x)>Math.abs(normal.y)?normal.x<0:normal.y<0;if(reverse){normal.x=-normal.x;normal.y=-normal.y;}previousNormal=normal;}
    const around=(index:number,step:number)=>{for(let i=index;i>=0&&i<normals.length;i+=step)if(normals[i])return normals[i];return null;};
    // Use one displacement through a width transition. Bound the miter at
    // elbows and keep the same XY at both ends of a vertical riser. Two
    // opposing miters must leave a forward leg even on a short bridge.
    const room=Math.max(0,Math.min(...widths)/2-radius-.015);
    const offset=backbone.map((p,i)=>{
      const a=around(i-1,-1),b=around(i,1),one=a??b??{x:1,y:0},two=b??a??one;
      const x=one.x+two.x,y=one.y+two.y;
      let limit=room;
      if(a&&b&&Math.abs(a.x*b.y-a.y*b.x)>EPS){
        let lo=i,hi=i;
        while(lo>0&&!normals[lo-1])lo--;
        while(hi<normals.length&&!normals[hi])hi++;
        limit=Math.min(room,.4*distance(backbone[lo-1],backbone[lo]),.4*distance(backbone[hi],backbone[hi+1]));
      }
      const m=limit*lane/Math.hypot(x,y);
      return{x:p.x+x*m,y:p.y+y*m,z:p.z+above};
    });
    const pointsOut:Vec3[]=[];for(const p of [from,{x:from.x,y:from.y,z:offset[0].z},...offset,{x:to.x,y:to.y,z:offset.at(-1)!.z},to])if(!pointsOut.length||distance(pointsOut.at(-1)!,p)>EPS)pointsOut.push({...p});
    const ceiling=options.ceilingM;if(ceiling!==undefined&&pointsOut.some(p=>p.z+radius>ceiling))return{failure:'above-ceiling'};
    return{route:{points:pointsOut,backbone:backbone.map(p=>({...p})),centres:offset.map(p=>({...p})),trayIds:ids,sections,minimumWidthM:Math.min(...widths),intakeDistancesM:[first.cost,last.cost],intakeWidthsM:[usableWidth(first.segment),usableWidth(last.segment)],basis:'registered-centrelines/1',junctionToleranceM:EPS,laneFraction:lane}};
  }
}
