import {expect,it} from 'vitest';
import {TrayRouteNetwork,type CableTray,type Vec3} from '../../../packages/core/src/index.ts';
const p=(x:number,y:number,z=2.8):Vec3=>({x,y,z});
const tray=(id:string,points:Vec3[],kind:CableTray['kind']='row',extra:Partial<CableTray>={}):CableTray=>({id,hallId:'hall',points,kind,widthM:.3,...extra});
const route=(trays:CableTray[],from:Vec3,to:Vec3,extra={})=>new TrayRouteNetwork(trays).route(from,to,{maxIntakeM:.2,...extra});

it('splits T joints and follows an explicit vertical drop between real tray decks',()=>{
  const trays=[tray('row',[p(0,0),p(4,0)]),tray('drop',[p(3,0),p(3,0,3.2)],'drop'),tray('main',[p(3,0,3.2),p(3,4,3.2)],'main')],result=route(trays,p(1,.05,2),p(3.05,3,2));
  expect(result.failure).toBeUndefined();expect(result.route!.trayIds).toEqual(['row','drop','main']);
  expect(result.route!.backbone).toContainEqual(p(3,0));expect(result.route!.backbone).toContainEqual(p(3,0,3.2));
  expect(result.route!.points[0]).toEqual(p(1,.05,2));expect(result.route!.points.at(-1)).toEqual(p(3.05,3,2));
});

it('keeps coincident plan crossings at different elevations disconnected',()=>{
  const result=route([tray('low',[p(0,0),p(4,0)]),tray('high',[p(2,-2,3.2),p(2,2,3.2)])],p(.5,0,2),p(2,1.5,2));
  expect(result.failure).toBe('disconnected-trays');expect(result.route).toBeUndefined();
});

it('honours service carries and tier separation instead of inventing a crossover',()=>{
  const a=tray('a',[p(0,0),p(4,0)],'row',{tier:'T1',carries:['oob']}),b=tray('b',[p(2,-2),p(2,2)],'row',{tier:'T2',carries:['oob']});
  expect(route([a,b],p(.5,0,2),p(2,1.5,2),{fabricKey:'oob'}).failure).toBe('disconnected-trays');
  expect(route([a],p(.5,0,2),p(3,0,2),{fabricKey:'storage'}).failure).toBe('no-start-tray');
  expect(route([a,{...b,kind:'drop'}],p(.5,0,2),p(2,1.5,2),{fabricKey:'oob'}).route).toBeDefined();
});

it('routes collinear overlaps and stays stable when tray input order and segment direction change',()=>{
  const trays=[tray('a',[p(-4,0),p(1,0)]),tray('b',[p(0,0),p(4,0)])],a=route(trays,p(-3,0,2),p(3,0,2)),b=route([...trays].reverse().map(t=>({...t,points:[...t.points].reverse()})),p(-3,0,2),p(3,0,2));
  expect(a.route!.points).toEqual(b.route!.points);expect(a.route!.trayIds).toEqual(b.route!.trayIds);
});

it('reports missing capacity, reach and ceiling data without a straight-line route fallback',()=>{
  const trays=[tray('a',[p(0,0),p(4,0)])];
  expect(route(trays,p(1,2,2),p(3,0,2)).failure).toBe('no-start-tray');
  expect(route(trays,p(1,0,2.95),p(3,0,2)).failure).toBe('no-start-tray');
  expect(route(trays,p(1,0,2),p(3,0,2),{radiusM:.2,centerAboveDeckM:.21}).failure).toBe('no-start-tray');
  expect(route(trays,p(1,0,2),p(3,0,2),{ceilingM:2.84}).failure).toBe('above-ceiling');
  expect(()=>route(trays,p(1,0,2),p(3,0,2),{ceilingM:NaN})).toThrow(RangeError);
});

it('does not mutate stored geometry, earlier routes or caller data across lane queries',()=>{
  const trays=[tray('a',[p(0,0),p(4,0)])],before=JSON.stringify(trays),network=new TrayRouteNetwork(trays),first=network.route(p(1,0,2),p(3,0,2),{laneFraction:-.5}).route!,copy=structuredClone(first),second=network.route(p(1,0,2),p(3,0,2),{laneFraction:.5}).route!;
  expect(first).toEqual(copy);expect(JSON.stringify(trays)).toBe(before);expect(first.points[2].y).toBeLessThan(0);expect(second.points[2].y).toBeGreaterThan(0);
});

it('rejects mixing hall-local coordinate systems and records invalid trays',()=>{
  expect(()=>new TrayRouteNetwork([tray('a',[p(0,0),p(1,0)]),tray('b',[p(0,0),p(1,0)],'row',{hallId:'other'})])).toThrow(RangeError);
  const network=new TrayRouteNetwork([tray('bad',[p(0,0),p(1,0)],'row',{widthM:NaN})]);expect(network.invalidTrayIds).toEqual(['bad']);expect(network.route(p(0,0,1),p(1,0,1)).route).toBeUndefined();
});

it('keeps lane frames continuous and mitres bounded across a nearly straight oblique joint',()=>{
  const result=route([tray('v',[p(0,.001),p(1,0),p(2,.001)])],p(.2,0,2),p(1.8,0,2),{laneFraction:.8}).route!;
  expect(result).toBeDefined();for(const center of result.centres){expect(center.x).toBeGreaterThan(-.1);expect(center.x).toBeLessThan(2.1);expect(Math.abs(center.y)).toBeLessThan(.2);}
});
