import { heliosCapacityFixture } from './fixtures/heliosCapacity.ts';
import {describe,expect,it} from 'vitest';
import {analyzeProject,backendP2p,buildCableSchedule,buildIpPlan,buildSwitchUnits,createGpuExampleProject,findCatalogItem,HELIOS_CLUSTER_SCALES,ipHallLayout,ipPlanCapacity,l2l3Verdict,spineSwitchesFor,summarizeCableSchedule,summarizeStorage} from '../src/index.ts';

describe('AMD–Arista Helios cluster references',()=>{
  it('keeps the full 129K address space inside disjoint plane and leaf blocks',()=>{
    const L=ipHallLayout(1,8,true),ranges:{start:number;end:number}[]=[];
    for(let plane=0;plane<8;plane++)for(let leaf=0;leaf<512;leaf++){
      const a=backendP2p({hall:0,plane,leaf,hostLanesPerLeaf:256,slot:255,hallShift:L.shift['backend-host'],planeShift:L.planeShift,planeBits:L.planeBits});
      expect(a.overflow).toBe(false);ranges.push({start:a.leafBase,end:a.leafBase+a.leafBlock-1});
    }
    ranges.sort((a,b)=>a.start-b.start);for(let i=1;i<ranges.length;i++)expect(ranges[i-1].end).toBeLessThan(ranges[i].start);
    expect(ipPlanCapacity({halls:1,gpusPerHall:129024,lanesPerGpu:1,leafHostLanes:256,planes:8,accessLeavesPerHall:384,oobSwitchesPerHall:1200}).every(c=>c.ok)).toBe(true);
  });
  it.each([
    [6912,32,2,128,64,128],
    [31104,144,2,576,64,576],
    [129024,128,8,512,256,512],
    [580608,576,8,2304,256,2304],
  ])('matches the public %i GPU port budget', (gpus,pods,planes,leaves,spines,spineRadix)=>{
    const scale=HELIOS_CLUSTER_SCALES.find(s=>s.gpus===gpus)!;
    const leaf=findCatalogItem(scale.leafSwitchId)!,spine=findCatalogItem(scale.spineSwitchId??scale.leafSwitchId)!;
    const rack=findCatalogItem('amd-helios-mi455x-2nic')!;
    expect(gpus).toBe(pods*scale.podRacks*72);
    const sized=spineSwitchesFor(scale.podRacks*72*2,pods,leaf,1,rack,false,planes,scale.planesPerNic,spine);
    expect(sized).toMatchObject({leaves:leaves*planes,spines:spines*planes,cores:0,tiers:2});
    expect(spine.switch!.ports).toBe(spineRadix);
    const verdict=l2l3Verdict({endpoints:gpus,switches:leaves,k:leaf.switch!.ports,spineK:spineRadix});
    expect(verdict.reason).not.toContain('exceed');
  });

  it('assigns every 200G channel to exactly one plane without multiplying physical NIC bandwidth',()=>{
    const project=createGpuExampleProject('helios-mi455x',1008),analysis=analyzeProject(project);
    expect(project.network.scaleOut).toMatchObject({planes:8,planesPerNic:4});
    expect(analysis.summary).toMatchObject({gpus:1008,gpuRacks:14,errors:0});
    const racks=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='gpu-rack');
    const aisles=project.containments.filter(c=>c.kind==='hot-aisle');
    expect(aisles).toHaveLength(2);
    const cdus=project.equipment.filter(e=>findCatalogItem(e.catalogId)?.category==='cdu');
    expect(cdus).toHaveLength(4);
    expect(new Set(cdus.map(e=>e.rowId)).size).toBe(cdus.length);
    const placement=project.notes.find(note=>note.id==='reference-hydraulic-basis');
    expect(placement?.body).toContain('reduced modeled TCS pipe centerline length');
    for (const aisle of aisles) {
      const members=racks.filter(rack=>rack.podId===aisle.podId);
      const rows=new Set(members.map(rack=>rack.rowId));
      expect([...rows].map(row=>members.filter(rack=>rack.rowId===row).length).sort()).toEqual([3,4]);
    }
    const rows=buildCableSchedule(project,analysis),units=buildSwitchUnits(project,analysis);
    expect(summarizeCableSchedule(rows,units)).toMatchObject({unresolvedEnds:0,overflowPorts:0});
    const ends=rows.flatMap(row=>[row.fromPort,row.toPort]);
    expect(new Set(ends).size).toBe(ends.length);
    const devices=new Map(units.map(u=>[`H1.${u.rackTag}-U${u.u}`,u]));
    const endpoints=rows.filter(r=>r.fabricKey==='scale-out'&&r.tier==='endpoint-leaf');
    expect(endpoints).toHaveLength(1008*8);
    const nicChannels=new Map<string,Set<number>>();
    for(const row of rows.filter(r=>r.fabricKey==='scale-out')) {
      expect(devices.get(row.toPort.slice(0,row.toPort.lastIndexOf(':')))?.plane).toBe(row.plane);
      if(row.tier!=='endpoint-leaf')expect(devices.get(row.fromPort.slice(0,row.fromPort.lastIndexOf(':')))?.plane).toBe(row.plane);
    }
    for(const row of endpoints) {
      const match=/:be(\d+)\/(\d+)$/.exec(row.fromPort)!;
      expect(Number(match[1])%2).toBe(Math.floor((row.plane!-1)/4));
      expect(Number(match[2])).toBe((row.plane!-1)%4+1);
      const nic=row.fromPort.slice(0,row.fromPort.lastIndexOf('/'));
      const channels=nicChannels.get(nic)??new Set<number>();channels.add(Number(match[2]));nicChannels.set(nic,channels);
    }
    expect(nicChannels.size).toBe(1008*2);
    expect([...nicChannels.values()].every(channels=>channels.size===4)).toBe(true);
    const fabrics=analysis.network.fabrics.filter(f=>f.plane);
    expect(fabrics).toHaveLength(8);
    expect(fabrics.every(f=>f.tiers.map(t=>t.switches).join(',')==='4,2')).toBe(true);
    expect(fabrics.reduce((sum,f)=>sum+f.links!*f.linkGbps!,0)).toBe(1008*2*800);
    const ip=buildIpPlan(project,analysis),backend=ip.hosts.filter(h=>h.network==='backend');
    expect(backend).toHaveLength(1008*8);
    const ips=backend.map(h=>h.ip.split('/')[0]);expect(new Set(ips).size).toBe(ips.length);
    for(const host of backend){const m=/be(\d+)\/(\d+)$/.exec(host.nic)!;expect(Number(m[1])%2).toBe(Math.floor(host.plane!/4));expect(Number(m[2])).toBe(host.plane!%4+1);}
  });

  it('exposes existing storage inventory without claiming workload I/O sizing',()=>{
    const project=heliosCapacityFixture();
    expect(summarizeStorage(project)).toMatchObject({racks:1,rawTB:5760,usableTB:4600,declaredThroughputGBps:64,gpuStoragePorts:0,storageFrontendGbps:800,workloadIoModelled:false});
    const withStorage=analyzeProject(project);
    const item=project.equipment.find(e=>findCatalogItem(e.catalogId)?.category==='storage-rack')!;
    expect(withStorage.network.cableRuns.some(r=>r.fromId===item.id&&r.fabricKey==='storage')).toBe(true);
    expect(withStorage.network.cableRuns.some(r=>r.fromId===item.id&&r.fabricKey==='frontend')).toBe(true);
    project.equipment=project.equipment.filter(e=>e.id!==item.id);
    const withoutStorage=analyzeProject(project);
    expect(summarizeStorage(project)).toMatchObject({racks:0,usableTB:0,declaredThroughputGBps:0});
    expect(withoutStorage.power.itDesignKW).toBeLessThan(withStorage.power.itDesignKW);
    expect(withoutStorage.cost.capexUSD).toBeLessThan(withStorage.cost.capexUSD);
    expect(withoutStorage.cooling.airHeatKW).toBeLessThan(withStorage.cooling.airHeatKW);
  });
});
