// Port speeds that are not whole numbers — 2.5G / 5G Ethernet on a user-defined switch, or 2.5G lanes of a breakout — went
// through Math.round in the NOS templates: a 2.5G port came out as 3G, 3G-4x, and as 3000 Mbit/s on SONiC and Dell. Only the
// fallback (port speed ÷ lanes, for a link without a speed of its own) is rounded; a finite positive link speed is written as it is.
import { describe, expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildIpPlan, buildNosModel, createNvidiaReferenceProject, generateNosConfigs, type CableScheduleRow } from '../src/index.ts';
import type { NosInterface, NosSwitch } from '../src/deploy/nos/model.ts';

const project = createNvidiaReferenceProject().project;
const analysis = analyzeProject(project);
const rows: CableScheduleRow[] = buildCableSchedule(project, analysis);
const plan = buildIpPlan(project, analysis, { cableSchedule: rows });
const base = buildNosModel(project, analysis, plan, rows).switches.find((s) => s.device.role === 'leaf' && s.interfaces.length > 4)!;
const host = (port: number, speedGbps: number, lanes = 1): NosInterface => ({ port, lane: 1, lanes, breakout: lanes > 1, kind: 'host', peer: `peer-${port}`, peerPort: 'eth0', speedGbps, cableId: `c-${port}` });
/** a 10G switch whose first port is split into four 2.5G lanes; the others are whole 10G ports */
const split: NosSwitch = { ...base, svis: [], peerAsns: [], interfaces: [host(1, 2.5, 4), host(2, 2.5, 4), host(3, 10), host(4, 10)], device: { ...base.device, portGbps: 10 } };
/** a 2.5G switch: every port is one 2.5G lane */
const slow: NosSwitch = { ...base, svis: [], peerAsns: [], interfaces: [host(1, 2.5), host(2, 2.5), host(3, 2.5)], device: { ...base.device, portGbps: 2.5 } };
const modelOf = (sw: NosSwitch) => ({ switches: [sw], ibSwitches: [], isIbScaleOut: false, isDdc: false, planEmpty: false, notes: [] });
/** the text of the switch's own config file (the JSON data for SONiC) */
const fileOf = (target: Parameters<typeof generateNosConfigs>[3], sw: NosSwitch, suffix: string) => generateNosConfigs(project, analysis, plan, target, { model: modelOf(sw) }).find((f) => f.path.startsWith(sw.hostname) && f.path.endsWith(suffix))!.content;
const render = (target: Parameters<typeof generateNosConfigs>[3], sw: NosSwitch) => fileOf(target, sw, target === 'sonic' ? 'config_db.json' : target === 'juniper-junos' ? '.set' : '');
const portSpeeds = (text: string) => Object.fromEntries(Object.entries(JSON.parse(text).PORT as Record<string, { speed: string }>).map(([name, p]) => [name, p.speed]));

describe('fractional port speeds in the NOS configs', () => {
  it('four 2.5G lanes of a 10G port are written as 2.5G — not rounded to 3G', () => {
    const nvue = render('cumulus-nvue', split);
    expect(nvue).toContain('nv set interface swp1 link breakout 4x');
    expect(nvue).toContain('nv set interface swp1s0 link speed 2.5G');
    expect(nvue).not.toContain('3G');
    const nxos = render('cisco-nxos', split);
    expect(nxos).toContain('interface breakout module 1 port 1 map 2.5g-4x');
    expect(nxos).not.toContain('3g-4x');
    expect(fileOf('sonic', split, 'apply.sh')).toContain('sudo config interface breakout Ethernet0 4x2.5G');
    expect(portSpeeds(render('sonic', split))).toMatchObject({ Ethernet0: '2500', Ethernet1: '2500', Ethernet2: '10000' });
    const dell = render('dell-os10', split);
    expect(dell).toContain('speed 2500');
    expect(dell).not.toContain('speed 3000');
    const eos = render('arista-eos', split);
    expect(eos).toContain('speed 2.5g-4');
  });

  it('a whole 2.5G port keeps its speed too', () => {
    expect(portSpeeds(render('sonic', slow))).toEqual({ Ethernet0: '2500', Ethernet1: '2500', Ethernet2: '2500' });
    expect(render('dell-os10', slow)).toContain('speed 2500');
    expect(render('cisco-nxos', slow)).not.toContain('interface breakout');
  });

  it('the fallback for a link without a speed is still a whole number (port speed ÷ lanes)', () => {
    const noSpeed: NosSwitch = { ...split, interfaces: [{ ...host(1, 2.5, 4), speedGbps: undefined }, { ...host(2, 2.5, 4), speedGbps: undefined }] };
    const nvue = render('cumulus-nvue', noSpeed);
    expect(nvue).toContain('nv set interface swp1s0 link speed 3G'); // 10 ÷ 4 = 2.5 → 3
    expect(nvue).toContain('nv set interface swp2s0 link speed 3G');
  });

  it('a speed that is not a usable number (zero, negative, NaN, infinite) falls back to the port speed ÷ lanes', () => {
    for (const bad of [0, -5, Number.NaN, Number.POSITIVE_INFINITY]) {
      const sw: NosSwitch = { ...split, interfaces: [{ ...host(1, bad, 4) }] };
      for (const target of ['sonic', 'cumulus-nvue', 'arista-eos', 'cisco-nxos', 'dell-os10', 'juniper-junos'] as const) {
        const text = render(target, sw);
        expect(text, `${target} ${bad}`).not.toMatch(/NaN|Infinity/);
      }
      expect(render('cumulus-nvue', sw), String(bad)).toContain('nv set interface swp1s0 link speed 3G');
      expect(portSpeeds(render('sonic', sw)), String(bad)).toEqual({ Ethernet0: '3000' });
    }
  });
});
