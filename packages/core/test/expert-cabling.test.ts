import { describe, expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildGeneratedCableSchedule, buildIpPlan, buildSwitchUnits, cableEditFromRow, createReferenceProject, resolveCablePlan, type Project } from '../src/index.ts';
const fixture = () => createReferenceProject({ pods: 1 }).project;
const setup = (p: Project) => { const a=analyzeProject(p), rows=buildGeneratedCableSchedule(p,a), units=buildSwitchUnits(p,a); return {a,rows,units,plan:resolveCablePlan(p,rows,units)}; };
describe('expert cabling uses a shared persistent physical plan',()=>{
 it('keeps identity across rack renames and retains explicit length edits in analysis and CSV / IP inputs',()=>{
  const p=fixture(), {plan}=setup(p), row=plan.rows[0], edit=cableEditFromRow(row,'pin-1');
  edit.lengthM+=1;p.network.cableEdits=[edit];p.equipment.find(e=>e.id===edit.from.equipmentId)!.tag='RENAMED';
  const a=analyzeProject(p), effective=buildCableSchedule(p,a), pinned=effective.find(r=>r.connectionKey===row.connectionKey)!;
  expect(pinned.lengthM).toBe(edit.lengthM);expect(pinned.fromRack).toContain('RENAMED');
  expect(a.network.cablePlan?.rows.filter(r=>r.state==='conflict')).toHaveLength(0);
  expect(effective.length).toBe(a.network.cableRuns.reduce((s,r)=>s+r.count,0));
  expect(effective.reduce((s,r)=>s+r.lengthM,0)).toBeCloseTo(a.network.cablesByType.reduce((s,r)=>s+r.totalLengthM,0));
  expect(buildIpPlan(p,a).blocks.length).toBeGreaterThan(0);
 });
 it('excludes a disabled automatic link from physical bundles and BOM, and restores it when the edit is removed',()=>{
  const p=fixture(),{a,plan}=setup(p),edit=cableEditFromRow(plan.rows[0],'disable');edit.disabled=true;p.network.cableEdits=[edit];
  const changed=analyzeProject(p);expect(buildCableSchedule(p,changed)).toHaveLength(plan.rows.length-1);
  expect(changed.network.cablesByType.reduce((s,r)=>s+r.count,0)).toBe(plan.rows.length-1);
  expect(changed.network.costUSD).toBeLessThan(a.network.costUSD);
  p.network.cableEdits=[];expect(buildCableSchedule(p,analyzeProject(p))).toHaveLength(plan.rows.length);
 });
 it('does not silently drop pinned edits after a rack disappears',()=>{
  const p=fixture(),{plan}=setup(p),edit=cableEditFromRow(plan.rows[0],'orphan');p.network.cableEdits=[edit];p.equipment=p.equipment.filter(e=>e.id!==edit.from.equipmentId);
  const a=analyzeProject(p),conflict=a.network.cablePlan!.rows.find(r=>r.editId==='orphan')!;
  expect(conflict.state).toBe('conflict');expect(conflict.problems).toContain('equipment-missing');expect(a.issues.some(i=>i.id.startsWith('cable-edit-'))).toBe(true);
 });
 it('rejects occupied ports and over-reach media instead of publishing invalid connections',()=>{
  const p=fixture(),{rows,units,plan}=setup(p),edit={...cableEditFromRow(plan.rows[0],'duplicate'),baseKey:undefined,lengthM:1e6};p.network.cableEdits=[edit];
  const preview=resolveCablePlan(p,rows,units),conflict=preview.rows.find(r=>r.editId==='duplicate')!;
  expect(conflict.problems).toContain('port-occupied');expect(conflict.problems).toContain('reach');
 });
});

it('adds a valid link between spare physical ports and exports that exact connection after a project round trip',async()=>{
 const {cablePortInventory,exportPhysicalTopology}=await import('../src/index.ts');
 const p=fixture(),{plan,rows,units}=setup(p);
 const used=new Set(plan.rows.flatMap(r=>[r.fromEndpoint,r.toEndpoint]).map(e=>JSON.stringify([e.equipmentId,e.port.split('/')[0]])));
 const spare=[...cablePortInventory(rows,units).values()].filter(v=>v.fabrics.has('scale-out')&&v.speedGbps>=400&&/^U\d+:P\d+$/.test(v.endpoint.port)&&!used.has(JSON.stringify([v.endpoint.equipmentId,v.endpoint.port])));
 const from=spare[0].endpoint,to=spare.find(v=>v.endpoint.equipmentId!==from.equipmentId)!.endpoint;
 p.network.cableEdits=[{id:'spare-link',from,to,fabricKey:'scale-out',tier:'uplink',speedGbps:400,cableTypeId:'smf-400-dr4',lengthM:25}];
 const restored=JSON.parse(JSON.stringify(p)) as Project,a=analyzeProject(restored),effective=buildCableSchedule(restored,a),graph=exportPhysicalTopology(restored,a);
 expect(effective).toHaveLength(plan.rows.length+1);expect(a.network.cablePlan?.rows.find(r=>r.editId==='spare-link')?.state).toBe('active');
 expect(graph.links.find(l=>l.id==='manual:spare-link')).toMatchObject({from,to,speedGbps:400,lengthM:25});
 expect(graph.nodes.find(n=>n.id===from.equipmentId)?.ports).toContain(from.port);expect(graph.unresolvedConnections).toBe(0);
});
