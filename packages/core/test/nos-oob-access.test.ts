// Management (OOB) switches carry the BMC, PDU, switch mgmt0 and facility-controller ports. The IP plan documents their
// addressing: "/24 per OOB switch, .1 SVI, hosts from .10 (VLAN 10)". The switch configs never said so: the NOS model joined
// host interfaces against plan.hosts only, the OOB hosts live in plan.oob, and those entries carried neither a gateway nor a
// VLAN. So none of the 79 OOB switches of the reference project had an SVI, and none of their 3,570 host ports an access VLAN.
import { describe, expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildIpPlan, buildNosModel, createNvidiaReferenceProject, generateNosConfigs, type CableScheduleRow, type GeneratedFile, type NosTarget } from '../src/index.ts';
import { sonicName } from '../src/deploy/nos/targets.ts';
import type { NosSwitch } from '../src/deploy/nos/model.ts';

const project = createNvidiaReferenceProject().project;
const analysis = analyzeProject(project);
const rows: CableScheduleRow[] = buildCableSchedule(project, analysis);
const plan = buildIpPlan(project, analysis, { cableSchedule: rows });
const model = buildNosModel(project, analysis, plan, rows);
const oob = model.switches.filter((s) => s.device.fabricKey === 'oob');
const hostPorts = (sw: NosSwitch) => sw.interfaces.filter((i) => i.kind === 'host');
const networkOf = (ip: string) => ip.replace(/\.\d+\/24$/, '');
/** "interface Vlan10" followed by its address — a verify comment may sit between the two lines */
const sviBlock = (svi: NosSwitch['svis'][number]) => new RegExp(`interface Vlan${svi.vlan}\\n(?:[ \\t]*[!#][^\\n]*\\n)*[ \\t]*ip address ${svi.ip.replaceAll('.', '\\.')}`);
const ETHERNET: NosTarget[] = ['sonic', 'cumulus-nvue', 'arista-eos', 'cisco-nxos', 'dell-os10', 'juniper-junos'];

describe('management switch addressing in the switch configs', () => {
  it('the plan gives every OOB host its access VLAN and the gateway of its switch', () => {
    expect(plan.oob.length).toBeGreaterThan(1000);
    expect(oob.length).toBeGreaterThan(50);
    for (const entry of plan.oob) {
      expect(entry.vlan, entry.deviceId).toBe(10);
      expect(entry.ip.endsWith('/24')).toBe(true);
      expect(entry.gw, entry.deviceId).toBe(`${networkOf(entry.ip)}.1`);
    }
  });

  it('every OOB switch has the .1 SVI of its /24 on VLAN 10, and its host ports are access ports of that VLAN', () => {
    for (const sw of oob) {
      const ports = hostPorts(sw);
      expect(ports.length, sw.hostname).toBeGreaterThan(0);
      expect(sw.svis, sw.hostname).toHaveLength(1);
      const [svi] = sw.svis;
      expect(svi.vlan).toBe(10);
      // every host of the switch sits in the SVI's /24, above .9
      for (const i of ports) {
        expect(i.vlan, `${sw.hostname} ${i.peer}`).toBe(10);
        expect(i.ip, `${sw.hostname} ${i.peer}`).toBeUndefined(); // an access port, not a routed /31
        const entry = plan.oob.find((o) => o.deviceId === `${i.peer}:${i.peerPort}`);
        expect(entry, `${sw.hostname} ${i.peer}:${i.peerPort}`).toBeDefined();
        expect(networkOf(entry!.ip)).toBe(networkOf(svi.ip));
      }
      const hostsHere = plan.oob.filter((o) => o.gw === svi.ip.replace(/\/24$/, ''));
      expect(hostsHere.length, sw.hostname).toBe(ports.length);
      expect(hostsHere.every((o) => Number(o.ip.split('.')[3].split('/')[0]) >= 10)).toBe(true);
    }
  });

  it('every target configures the SVI and the access VLAN', () => {
    const sw = oob[0];
    const svi = sw.svis[0];
    for (const target of ETHERNET) {
      const files = generateNosConfigs(project, analysis, plan, target);
      const own = files.filter((f) => f.path.split('/')[0].split('.')[0] === sw.hostname);
      expect(own.length, target).toBeGreaterThan(0);
      const text = (pick: (f: GeneratedFile) => boolean) => own.find(pick)!.content;
      const sviIp = svi.ip.replace('/24', '');
      if (target === 'cumulus-nvue') {
        const nvue = text((f) => f.path.endsWith('.nvue.sh'));
        expect(nvue).toContain(`nv set interface vlan10 ip address ${svi.ip}`);
        expect(nvue).toContain('bridge domain br_default access 10');
      } else if (target === 'cisco-nxos') {
        const nxos = text((f) => f.path.endsWith('.nxos.cfg'));
        expect(nxos).toContain('feature interface-vlan');
        expect(nxos).toMatch(sviBlock(svi));
        expect(nxos).toContain('switchport access vlan 10');
      } else if (target === 'arista-eos') {
        expect(text((f) => f.path.endsWith('.eos.cfg'))).toContain('switchport access vlan 10');
      } else if (target === 'dell-os10') {
        const dell = text((f) => f.path.endsWith('.sonic-cli.cfg'));
        expect(dell).toMatch(sviBlock(svi));
        expect(dell).toContain('switchport access Vlan 10');
      } else if (target === 'juniper-junos') {
        const junos = text((f) => f.path.endsWith('.set'));
        expect(junos).toContain('family ethernet-switching vlan members 10');
      } else {
        const db = JSON.parse(text((f) => f.path.endsWith('config_db.json'))) as { VLAN: Record<string, unknown>; VLAN_MEMBER: Record<string, { tagging_mode: string }>; INTERFACE: Record<string, unknown> };
        expect(Object.keys(db.VLAN).some((name) => name.startsWith('Vlan10'))).toBe(true);
        // every host port is an untagged member of the VLAN
        const members = Object.keys(db.VLAN_MEMBER);
        for (const i of hostPorts(sw)) expect(members).toContain(`Vlan10|${sonicName(sw, i)}`);
        expect(Object.values(db.VLAN_MEMBER).every((m) => m.tagging_mode === 'untagged')).toBe(true);
        expect(members.length).toBe(hostPorts(sw).length);
        const sviKey = Object.keys(db.INTERFACE).find((k) => k.startsWith('Vlan10|'));
        expect(sviKey).toContain(sviIp);
      }
    }
  });
});
