import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import { describe, expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildIpPlan, buildSwitchUnits, createGpuExampleProject, findCatalogItem, layoutOptionsFromProject, summarizeCableSchedule } from '../src/index.ts';

describe('Helios supply pods and physical network planes', () => {
  it.each([[864,5000,12,4],[3456,20000,48,16]] as const)('keeps %i GPUs within the planned supply capacity', (gpus,supplyKW,racks,pods) => {
    const project = JSON.parse(JSON.stringify(heliosCapacityFixture(gpus)));
    const analysis = analyzeProject(project);
    expect(analysis.summary).toMatchObject({gpus,gpuRacks:racks,errors:0});
    expect(project.halls[0].facilityPowerBudgetKW).toBe(supplyKW);
    expect(analysis.power.facilityKW).toBeLessThan(supplyKW);
    const compute = project.equipment.filter((e: {catalogId:string})=>e.catalogId==='amd-helios-mi455x-2nic');
    expect(new Set(compute.map((e:{podId:string})=>e.podId)).size).toBe(pods);
    const options = layoutOptionsFromProject(project,project.halls[0]);
    expect(options.fabrics?.scaleOut?.planes).toBe(2);
    const fabrics = analysis.network.fabrics.filter(f=>f.plane);
    expect(fabrics.map(f=>f.plane)).toEqual([1,2]);
    for(const fabric of fabrics) {
      expect(fabric).toMatchObject({links:gpus,linkGbps:800,rails:4,feasible:true});
      expect(fabric.tiers).toHaveLength(2);
      expect(fabric.tiers[0]).toMatchObject({switches:pods*4,portsPerSwitch:128});
    }
    const rows = buildCableSchedule(project,analysis), units=buildSwitchUnits(project,analysis);
    const ends = rows.flatMap(row=>[row.fromPort,row.toPort]);
    expect(new Set(ends).size).toBe(ends.length);
    expect(summarizeCableSchedule(rows,units)).toMatchObject({unresolvedEnds:0,overflowPorts:0});
    const devices = new Map(units.map(unit=>[`H${project.halls.findIndex((h:{id:string})=>h.id===unit.hallId)+1}.${unit.rackTag}-U${unit.u}`,unit]));
    for(const row of rows.filter(row=>row.fabricKey==='scale-out')) {
      expect([1,2]).toContain(row.plane);
      const destination=devices.get(row.toPort.slice(0,row.toPort.lastIndexOf(':')))!;
      expect(destination?.plane).toBe(row.plane);
      if(row.tier==='endpoint-leaf') {
        const nic=Number(/:be(\d+)$/.exec(row.fromPort)![1]);
        expect(nic%2).toBe(row.plane!-1);
      } else {
        const source=devices.get(row.fromPort.slice(0,row.fromPort.lastIndexOf(':')))!;
        expect(source?.plane).toBe(row.plane);
      }
    }
    for(const plane of [1,2]) expect(rows.filter(row=>row.plane===plane&&row.tier==='endpoint-leaf')).toHaveLength(gpus);
    const ip=buildIpPlan(project,analysis);
    const ips=[...ip.hosts.map(h=>h.ip),...ip.loopbacks.map(l=>l.ip),...ip.oob.map(o=>o.ip)].map(value=>value.split('/')[0]);
    expect(new Set(ips).size).toBe(ips.length);
    const backend = ip.hosts.filter(h=>h.network==='backend');
    expect(backend).toHaveLength(gpus*2);
    for(const host of backend) expect(Number(/be(\d+)$/.exec(host.nic)![1])%2).toBe(host.plane);
    const trays = new Map<string, number>();
    for(const host of backend) trays.set(host.nodeId,(trays.get(host.nodeId)??0)+1);
    expect(trays.size).toBe(gpus/4);
    expect([...trays.values()].every(n=>n===8)).toBe(true);
  });

  it('reaches the public 96-rack dual-plane limit with 128 leaf and 64 spine switches per plane',()=>{
    const analysis=analyzeProject(createGpuExampleProject('helios-mi455x',6912));
    for(const fabric of analysis.network.fabrics.filter(f=>f.plane)) expect(fabric.tiers.map(t=>t.switches)).toEqual([128,64]);
    expect(analysis.summary.errors).toBe(0);
  });

  it('reports a facility supply shortfall and invalid NIC/plane assignments',()=>{
    const project=heliosCapacityFixture();
    project.halls[0].facilityPowerBudgetKW=1000;
    expect(analyzeProject(project).issues.some(i=>i.id==='power-supply-budget'&&i.severity==='error')).toBe(true);
    project.network.scaleOut.planes=4;
    expect(analyzeProject(project).issues.some(i=>i.id==='network-plane-nics')).toBe(true);
    project.network.scaleOut.planes=0;
    expect(analyzeProject(project).issues.some(i=>i.id==='network-plane-count')).toBe(true);
  });

  it('preserves the original three-NIC catalog profile',()=>{
    expect(findCatalogItem('amd-helios-mi455x')!.compute!.scaleOutPortsPerGpu).toBe(3);
    expect(findCatalogItem('amd-helios-mi455x-2nic')).toMatchObject({compute:{scaleOutPortsPerGpu:2,railsPerNode:8,memBandwidthGBps:23300}});
  });
});
