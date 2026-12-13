// Spines peer with leaves that have an ASN each (RFC 7938: a unique AS per leaf). The EOS and NX-OS templates only emitted
// "remote-as <asn>" when a switch had a single peer ASN, so on every spine they fell back: EOS to "peer-filter FABRIC_PEERS"
// — a filter the file never defines, with no remote-as at all — and NX-OS to "remote-as external", which the file itself
// marks as not confirmed. The peer's ASN is now carried per fabric interface and stated for each neighbour.
import { describe, expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildIpPlan, buildNosModel, createNvidiaReferenceProject, generateNosConfigs, type CableScheduleRow } from '../src/index.ts';
import type { NosSwitch } from '../src/deploy/nos/model.ts';

const project = createNvidiaReferenceProject().project;
const analysis = analyzeProject(project);
const rows: CableScheduleRow[] = buildCableSchedule(project, analysis);
const plan = buildIpPlan(project, analysis, { cableSchedule: rows });
const model = buildNosModel(project, analysis, plan, rows);
const byHost = new Map(model.switches.map((s) => [s.hostname, s] as const));
const spines = model.switches.filter((s) => s.device.role === 'spine' && s.interfaces.some((i) => i.kind !== 'host'));
const fabric = (sw: NosSwitch) => sw.interfaces.filter((i) => i.kind !== 'host');
const fileOf = (target: 'arista-eos' | 'cisco-nxos', sw: NosSwitch) => generateNosConfigs(project, analysis, plan, target).find((f) => f.path.startsWith(`${sw.hostname}.`))!.content;

describe('the remote AS of every fabric neighbour', () => {
  it('every fabric interface carries the ASN of the switch it is cabled to', () => {
    expect(spines.length).toBeGreaterThan(5);
    for (const sw of model.switches) for (const i of fabric(sw)) {
      const peer = byHost.get(i.peer);
      expect(peer, `${sw.hostname} → ${i.peer}`).toBeDefined();
      expect(i.peerAsn, `${sw.hostname} → ${i.peer}`).toBe(peer!.asn);
    }
    // a spine really does peer with several ASNs — the case the single-peer-ASN form could not express
    for (const sw of spines) expect(new Set(fabric(sw).map((i) => i.peerAsn)).size, sw.hostname).toBeGreaterThan(1);
  });

  it('EOS states each neighbour\'s remote AS and names no peer filter', () => {
    for (const sw of [...spines, ...model.switches.filter((s) => s.device.role === 'leaf')]) {
      const cfg = fileOf('arista-eos', sw);
      expect(cfg).not.toContain('peer-filter');
      const lines = cfg.split('\n').filter((l) => /^\s*neighbor interface \S+ peer-group FABRIC remote-as \d+$/.test(l));
      expect(lines.length, sw.hostname).toBe(fabric(sw).length);
      for (const i of fabric(sw)) expect(lines.some((l) => l.includes(`neighbor interface Ethernet`) && l.endsWith(`remote-as ${i.peerAsn}`)), `${sw.hostname} ${i.peer}`).toBe(true);
      // and states it as verified syntax: no verify note above the line
      const all = cfg.split('\n');
      for (const [k, l] of all.entries()) if (/neighbor interface .* remote-as \d+$/.test(l)) expect(all[k - 1]?.trim(), l).not.toMatch(/^!.*verify/);
    }
  });

  it('NX-OS states each neighbour\'s remote AS and never falls back to "external"', () => {
    for (const sw of spines) {
      const cfg = fileOf('cisco-nxos', sw);
      expect(cfg).not.toContain('remote-as external');
      const lines = cfg.split('\n');
      const stated = lines.flatMap((l, k) => (/^\s*neighbor Ethernet\S+$/.test(l) ? [lines[k + 1]] : []));
      expect(stated.length, sw.hostname).toBe(fabric(sw).length);
      for (const next of stated) expect(next.trim()).toMatch(/^remote-as \d+$/);
    }
  });
});
