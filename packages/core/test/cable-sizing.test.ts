import {expect,it} from 'vitest';
import {createReferenceProject,estimateCableInstallation,planningCableDiameterMm,resolveCablePlanning,validCablePlanning,TrayRouteNetwork,type CablePlanRow,type CablePlanningOptions,type CableSizingRoute,type ProjectAnalysis} from '../src/index.ts';

function fixture() {
  const project=createReferenceProject().project,hallId=project.halls[0].id;
  const equipment=project.equipment.filter(e=>e.hallId===hallId);
  const a=equipment[0].id,b=equipment[1].id;
  project.trays=[{id:'tray',hallId,kind:'row',widthM:.1,points:[{x:0,y:0,z:3},{x:10,y:0,z:3}]}];
  project.cablePlanning={trayDepthMm:10,trayWallAllowanceMm:0,growthReserveRatio:0,harnessSpareRatio:0};
  const row=(id:string,from='P'+id,to='P'+id):CablePlanRow=>({cableId:id,connectionKey:id,fromEndpoint:{equipmentId:a,port:from},toEndpoint:{equipmentId:b,port:to},fromRack:a,toRack:b,fromPort:from,toPort:to,fabric:'test',fabricKey:'storage',tier:'endpoint-leaf',cableTypeId:'aoc-100',lengthM:10,speedGbps:100,labelA:id,labelB:id,source:'automatic',state:'active',problems:[],runId:id});
  const route=(id:string,from:number,to:number):CableSizingRoute=>({runId:id,registered:{trayIds:['tray'],sections:[{trayId:'tray',segmentIndex:0,from,to}]}});
  const run=(rows:CablePlanRow[],routes:CableSizingRoute[]=[],options?:CablePlanningOptions)=>{
    const analysis={network:{cablePlan:{rows,baseline:[],topologyChanged:false},rackLoads:[]}} as unknown as ProjectAnalysis;
    return estimateCableInstallation(project,analysis,hallId,routes,options);
  };
  return {project,hallId,row,route,run};
}

it('proposes one explicit four-way fanout for four legs, never groups generic neighbouring port names',()=>{
  const f=fixture(),rows=[1,2,3,4].map(i=>f.row('c'+i,'N'+i,'U10:P1/'+i));
  const before=JSON.stringify({project:f.project,rows}),plan=f.run(rows);
  expect(plan.summary).toMatchObject({scheduledLegs:4,assemblies:1,fanouts:1});
  expect(plan.assemblies[0]).toMatchObject({fanout:4,usedLegs:4,unusedLegs:0});
  const plain=f.run(rows.map((r,i)=>({...r,toEndpoint:{...r.toEndpoint,port:'U10:P'+(i+1)}})));
  expect(plain.summary.assemblies).toBe(4);expect(plain.summary.fanouts).toBe(0);
  expect(JSON.stringify({project:f.project,rows})).toBe(before);
});

it('keeps partially used fanouts and mixed or double-ended breakout designs explicit',()=>{
  const f=fixture(),partial=f.run([f.row('a','N1','U10:P1/1'),f.row('b','N2','U10:P1/3')]);
  expect(partial.assemblies[0]).toMatchObject({fanout:4,usedLegs:2,unusedLegs:2});
  const mixed=f.run([f.row('a','N1','U10:P1/1'),{...f.row('b','N2','U10:P1/2'),cableTypeId:'dac-100'}]);
  expect(mixed.summary.unresolvedAllowances).toBe(2);
  const both=f.run([f.row('a','U10:P1/1','U10:P2/1'),f.row('b','U10:P1/2','U10:P2/2')]);
  expect(both.summary.unresolvedAllowances).toBe(2);expect(both.summary.fanouts).toBe(0);
});

it('uses the maximum simultaneously loaded section instead of summing every link visiting a tray',()=>{
  const f=fixture(),rows=[f.row('a'),f.row('b')];
  const separated=f.run(rows,[f.route('a',0,.4),f.route('b',.6,1)]),overlap=f.run(rows,[f.route('a',0,.6),f.route('b',.4,1)]);
  expect(separated.trayLoads[0].peakAreaMm2).toBeCloseTo(Math.PI*2.25,8);
  expect(overlap.trayLoads[0].peakAreaMm2).toBeCloseTo(Math.PI*4.5,8);
  expect(overlap.trayLoads[0].legsAtPeak).toBe(2);
  expect(overlap.trayLoads[0].peak).toMatchObject({from:.4,to:.6});
  expect(separated.trayLoads[0].fillRatio).toBeCloseTo(Math.PI*2.25/1000,8);
});

it('does not double count repeated coverage or introduce a simultaneous load at touching interval endpoints',()=>{
  const f=fixture(),route=f.route('a',0,.5);route.registered!.sections!.push({...route.registered!.sections![0]});
  const plan=f.run([f.row('a'),f.row('b')],[route,f.route('b',.5,1)]);
  expect(plan.trayLoads[0].legsAtPeak).toBe(1);expect(plan.trayLoads[0].peakAreaMm2).toBeCloseTo(Math.PI*2.25,8);
});

it('applies diameter squared, future capacity and stock spares separately, and reports overload above one hundred percent',()=>{
  const f=fixture(),rows=[f.row('a'),f.row('b')],routes=[f.route('a',0,1),f.route('b',0,1)];
  const options={...f.project.cablePlanning,diameterMmByType:{'aoc-100':30},growthReserveRatio:.25,harnessSpareRatio:.1};
  const plan=f.run(rows,routes,options),load=plan.trayLoads[0],area=2*Math.PI*15*15;
  expect(load.peakAreaMm2).toBeCloseTo(area,8);expect(load.fillRatio).toBeCloseTo(area/1000,8);
  expect(load.designFillRatio).toBeCloseTo(area*1.25/1000,8);expect(load.designFillRatio).toBeGreaterThan(1);expect(load.overTarget).toBe(true);
  expect(load.requiredInnerWidthMm).toBe(Math.ceil(area*1.25/(10*.5)));
  expect(plan.summary.spares).toBe(1);expect(plan.summary.plannedOrder).toBe(3);
});

it('excludes local and unrouted legs from assigned fill, but includes the latter in a separate all-pending-legs stress scenario',()=>{
  const f=fixture(),a=f.row('a'),local=f.row('local');local.toEndpoint.equipmentId=local.fromEndpoint.equipmentId;
  const disabled={...f.row('disabled'),state:'disabled' as const};
  const plan=f.run([a,local,f.row('pending'),disabled],[f.route('a',0,1)]);
  expect(plan.summary).toMatchObject({scheduledLegs:3,registeredLegs:1,localLegs:1,unassignedLegs:1});
  expect(plan.trayLoads[0].legsAtPeak).toBe(1);
  expect(plan.trayLoads[0].unassignedStressFillRatio).toBeCloseTo(2*plan.trayLoads[0].designFillRatio!,8);
});

it('supports explicit internal tray dimensions without changing the stored nominal geometry',()=>{
  const f=fixture(),before=JSON.stringify(f.project.trays),plan=f.run([f.row('a')],[f.route('a',0,1)],{trayOverrides:{tray:{innerWidthMm:200,innerDepthMm:50}},growthReserveRatio:0});
  expect(plan.trayLoads[0]).toMatchObject({nominalWidthMm:100,innerWidthMm:200,innerDepthMm:50});
  expect(plan.trayLoads[0].fillRatio).toBeCloseTo(Math.PI*2.25/10000,8);expect(JSON.stringify(f.project.trays)).toBe(before);
  const invalid=f.run([f.row('a')],[f.route('a',0,1)],{trayWallAllowanceMm:200});
  expect(invalid.trayLoads[0].status).toBe('invalid-section');expect(invalid.trayLoads[0].fillRatio).toBeNull();
});

it('validates saved assumptions and never converts renderer radii into product diameters',()=>{
  expect(validCablePlanning({trayDepthMm:0})).toBe(false);expect(validCablePlanning({targetFillRatio:NaN})).toBe(false);
  expect(validCablePlanning({diameterMmByType:{bad:-1}})).toBe(false);
  expect(resolveCablePlanning({trayDepthMm:NaN}).trayDepthMm).toBe(50);
  const f=fixture(),plan=f.run([f.row('a')]);expect(plan.diameterProfiles[0].diameterMm).toBe(3);
  expect(planningCableDiameterMm({kind:'power'} as never)).toBeNull();
  const missing=f.run([{...f.row('unknown'),cableTypeId:'not-in-catalog'}],[f.route('unknown',0,1)]);
  expect(missing.summary.unknownDiameterLegs).toBe(1);expect(missing.trayLoads[0].status).toBe('incomplete-diameter');
});

it('records exact fractions of stored tray segments without changing the path when its direction is reversed',()=>{
  const points=[{x:0,y:0,z:3},{x:4,y:0,z:3}],tray={id:'tray',hallId:'hall',kind:'row' as const,widthM:.3,points};
  const result=new TrayRouteNetwork([tray]).route({x:1,y:0,z:2},{x:3,y:0,z:2}).route!;
  expect(result.sections).toEqual([{trayId:'tray',segmentIndex:0,from:.25,to:.75}]);
  const reverse=new TrayRouteNetwork([{...tray,points:[...points].reverse()}]).route({x:1,y:0,z:2},{x:3,y:0,z:2}).route!;
  expect(reverse.points).toEqual(result.points);expect(reverse.sections).toEqual(result.sections);
});
