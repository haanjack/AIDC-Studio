// Breakout lane count in the NOS model, through the real cable schedule of the reference project.
// The schedule names a lane only on a broken-out port (`P62/3`) and fills the lanes of a port in order, so a port can be in use
// with one, two or three of its four lanes. The number of lanes a port is split into is therefore its port speed divided by
// the link speed — the rule the schedule itself uses. Taking the highest lane in use instead produced no breakout at all for a
// port with lane 1 in use, `100g-3x` for lanes 1–3, and switch configs whose port names disagreed with topology.dot.
import { describe, expect, it } from 'vitest';
import {
  analyzeProject, buildCableSchedule, buildIpPlan, buildNosModel, createNvidiaReferenceProject, generateNosConfigs, planDevices, topologyDot,
  type CableScheduleRow, type GeneratedFile, type IpPlan, type NosTarget, type Project, type ProjectAnalysis,
} from '../src/index.ts';
import { dellName, eosName, junosName, nvueName, nxosName, sonicName } from '../src/deploy/nos/targets.ts';
import { nvuePortName, topologyDot as ptmOf } from '../src/deploy/cables.ts';
import type { NosInterface, NosSwitch } from '../src/deploy/nos/model.ts';
import { nosFixture } from './nos-fixtures.ts';

const project: Project = createNvidiaReferenceProject().project;
const analysis: ProjectAnalysis = analyzeProject(project);
const rows: CableScheduleRow[] = buildCableSchedule(project, analysis);
const plan: IpPlan = buildIpPlan(project, analysis, { cableSchedule: rows });
const model = buildNosModel(project, analysis, plan, rows);
const ETHERNET = ['sonic', 'cumulus-nvue', 'arista-eos', 'cisco-nxos', 'dell-os10', 'juniper-junos'] as const satisfies readonly NosTarget[];
const NAME: Record<(typeof ETHERNET)[number], (sw: NosSwitch, i: NosInterface) => string> = {
  sonic: sonicName, 'cumulus-nvue': (_sw, i) => nvueName(i), 'arista-eos': eosName, 'cisco-nxos': (_sw, i) => nxosName(i), 'dell-os10': (_sw, i) => dellName(i), 'juniper-junos': junosName,
};

/** The generated files of a target, with the config text of each switch under its hostname. */
const configsOf = (target: NosTarget): Map<string, GeneratedFile[]> => {
  const out = new Map<string, GeneratedFile[]>();
  for (const f of generateNosConfigs(project, analysis, plan, target)) {
    const host = f.path.split('/')[0].split('.')[0];
    if (host === f.path) continue; // README.txt, switches.csv
    out.set(host, [...(out.get(host) ?? []), f]);
  }
  return out;
};
/** Where a target names its interfaces: the config_db PORT table for SONiC, the single config file otherwise. */
const portTextOf = (target: NosTarget, files: GeneratedFile[]): string => target === 'sonic'
  ? files.find((f) => f.path.endsWith('config_db.json'))!.content
  : files[0].content;

describe('NOS breakout lanes', () => {
  const ends = model.switches.flatMap((sw) => sw.interfaces.map((i) => ({ sw, i })));
  const broken = ends.filter((x) => x.i.breakout);
  const portKey = (sw: NosSwitch, i: NosInterface) => `${sw.hostname}|${i.port}`;

  it('a broken-out port has port speed / link speed lanes, however few of them carry a cable', () => {
    expect(broken.length).toBeGreaterThan(0);
    for (const { sw, i } of broken) {
      expect(i.speedGbps, `${sw.hostname} P${i.port}/${i.lane}`).toBeGreaterThan(0);
      expect(i.lanes, `${sw.hostname} P${i.port}/${i.lane}`).toBe(Math.max(1, Math.round(sw.device.portGbps! / i.speedGbps!)));
      expect(i.lane).toBeGreaterThanOrEqual(1);
      expect(i.lane).toBeLessThanOrEqual(i.lanes);
    }
    for (const { sw, i } of ends.filter((x) => !x.i.breakout)) expect(i.lanes, `${sw.hostname} P${i.port}`).toBe(1);
    // every lane of one port reports the same count
    const lanesByPort = new Map<string, Set<number>>();
    for (const { sw, i } of broken) lanesByPort.set(portKey(sw, i), (lanesByPort.get(portKey(sw, i)) ?? new Set()).add(i.lanes));
    for (const [key, lanes] of lanesByPort) expect([...lanes], key).toHaveLength(1);
    // the sample has partly filled ports — the case the highest-lane rule got wrong, down to a single lane in use
    const highestLane = new Map<string, number>();
    for (const { sw, i } of broken) highestLane.set(portKey(sw, i), Math.max(highestLane.get(portKey(sw, i)) ?? 1, i.lane));
    const partly = broken.filter(({ sw, i }) => highestLane.get(portKey(sw, i))! < i.lanes);
    expect(partly.length).toBeGreaterThan(0);
    expect(partly.some((x) => x.i.lane === 1)).toBe(true);
  });

  it('every target configures each lane of a broken-out port under a name of its own, in split-port form where the NOS has one', () => {
    /** the form a split port takes in the NOSs whose naming tells a split port from a whole one (EOS and SONiC name lane 1 like the whole port) */
    const splitForm: Partial<Record<NosTarget, (port: number, lane: number) => RegExp>> = {
      'cumulus-nvue': (p, l) => new RegExp(`^swp${p}s${l - 1}$`),
      'cisco-nxos': (p, l) => new RegExp(`^Ethernet1/${p}/${l}$`),
      'dell-os10': (p, l) => new RegExp(`^Eth1/${p}/${l}$`),
      'juniper-junos': (p, l) => new RegExp(`^et-0/0/${p - 1}:${l - 1}$`),
    };
    for (const target of ETHERNET) {
      const configs = configsOf(target);
      for (const sw of model.switches) {
        const text = portTextOf(target, configs.get(sw.hostname)!);
        const seen = new Set<string>();
        for (const i of sw.interfaces) {
          const name = NAME[target](sw, i);
          expect(seen.has(name), `${target} ${sw.hostname} ${name} used twice`).toBe(false);
          seen.add(name);
          expect(text, `${target} ${sw.hostname} ${name}`).toMatch(new RegExp(`(?:interface |interfaces |")${name}(?![\\ds/:])`));
          if (i.breakout && splitForm[target]) expect(name, `${target} ${sw.hostname} P${i.port}/${i.lane}`).toMatch(splitForm[target]!(i.port, i.lane));
        }
      }
    }
  });

  it('each target splits every broken-out port into its full lane count, once', () => {
    const perSwitch = model.switches.map((sw) => ({ sw, ports: [...new Map(sw.interfaces.filter((i) => i.breakout).map((i) => [i.port, i] as const)).values()] })).filter((x) => x.ports.length);
    expect(perSwitch.length).toBeGreaterThan(0);
    const sonic = configsOf('sonic'), nvue = configsOf('cumulus-nvue'), nxos = configsOf('cisco-nxos'), junos = configsOf('juniper-junos');
    for (const { sw, ports } of perSwitch) {
      const apply = sonic.get(sw.hostname)!.find((f) => f.path.endsWith('apply.sh'))!.content;
      const nv = nvue.get(sw.hostname)![0].content, nx = nxos.get(sw.hostname)![0].content, jn = junos.get(sw.hostname)![0].content;
      for (const i of ports) {
        const { lanes, speedGbps: speed } = i;
        expect(apply).toContain(`sudo config interface breakout ${sonicName(sw, { ...i, lane: 1 })} ${lanes}x${speed}G`);
        expect(nv).toContain(`nv set interface swp${i.port} link breakout ${lanes}x\n`);
        expect(nx).toContain(`interface breakout module 1 port ${i.port} map ${speed}g-${lanes}x\n`);
        expect(jn).toContain(`set interfaces et-0/0/${i.port - 1} number-of-sub-ports ${lanes}\n`);
      }
      expect(apply.match(/sudo config interface breakout /g), sw.hostname).toHaveLength(ports.length);
      expect(nv.match(/ link breakout \d+x/g), sw.hostname).toHaveLength(ports.length);
      expect(nx.match(/interface breakout module 1 port /g), sw.hostname).toHaveLength(ports.length);
      expect(jn.match(/number-of-sub-ports /g), sw.hostname).toHaveLength(ports.length);
    }
  });

  it('topology.dot and the NVUE config use the same name for every switch end of every cable', () => {
    const configOf = new Map([...configsOf('cumulus-nvue')].map(([host, files]) => [host, files[0].content] as const));
    let switchEnds = 0;
    let splitEnds = 0;
    for (const [, hostA, portA, hostB, portB] of topologyDot(rows, planDevices(project, analysis, plan)).matchAll(/"([^"]+)":"([^"]+)" -- "([^"]+)":"([^"]+)"/g)) {
      for (const [host, port] of [[hostA, portA], [hostB, portB]] as const) {
        // every switch end named after a front-panel port — access ports and the management switches' UP uplink ports alike
        if (!configOf.has(host) || !/^(swp\d+(s\d+)?|UP\d+(\/\d+)?)$/.test(port)) continue; // server ends keep the node id and NIC name; switch management ends are not front-panel ports
        switchEnds++;
        if (/s\d+$/.test(port)) splitEnds++;
        expect(configOf.get(host), `${host} ${port}`).toMatch(new RegExp(`^nv set interface ${port} `, 'm'));
      }
    }
    expect(switchEnds).toBeGreaterThan(1000);
    expect(splitEnds).toBeGreaterThan(0);
    // the management switches' uplink ports (UP1 … after the 48 access ports) are swp49 …, as the NVUE config names them
    const dot = topologyDot(rows, planDevices(project, analysis, plan));
    expect(dot).not.toContain('"UP');
    const uplinkEnds = [...dot.matchAll(/"([^"\s]*-oob-[^"\s]*)":"(swp(?:49|5\d))"/g)].map((m) => [m[1], m[2]] as const);
    expect(uplinkEnds.length).toBeGreaterThan(50);
    for (const [host, port] of uplinkEnds) expect(configOf.get(host), `${host} ${port}`).toMatch(new RegExp(`^nv set interface ${port} `, 'm'));
  });

  it('names the uplink ports of a management switch after its access radix: UP1 on 48 access ports is swp49', () => {
    expect(nvuePortName('P12')).toBe('swp12');
    expect(nvuePortName('P12/2')).toBe('swp12s1');
    expect(nvuePortName('P12', 2)).toBe('swp12s0');
    expect(nvuePortName('UP1', 1, 48)).toBe('swp49');
    expect(nvuePortName('UP4', 1, 48)).toBe('swp52');
    expect(nvuePortName('UP2/2', 1, 48)).toBe('swp50s1');
    // without the radix the port is left as it is named
    expect(nvuePortName('UP1')).toBe('UP1');
  });

  it('the ends the reference project leaves whole follow the same rule: leaf uplinks and management uplink ports', () => {
    // On the reference project every broken-out end is a spine or leaf "to" end towards a host; a leaf's own uplink (the "from"
    // end of a leaf–spine cable) and the dedicated UP ports of a management switch are whole-port links there.
    const fx = nosFixture();
    const [leaf, spineA, spineB] = [fx.leaves[0].tia, fx.spines[0].tia, fx.spines[1].tia];
    const rackOf = (tia: string) => tia.replace(/-U\d+$/, '');
    const uOf = (tia: string) => Number(/-U(\d+)$/.exec(tia)![1]);
    const link = (cableId: string, from: string, fromPort: string, to: string, toPort: string, speedGbps: number): CableScheduleRow & { tier: string; speedGbps: number } => ({
      cableId, fabric: 'Generic RoCEv2 Ethernet 800G', fromRack: rackOf(from), fromU: uOf(from), fromPort: `${from}:${fromPort}`, toRack: rackOf(to), toU: uOf(to), toPort: `${to}:${toPort}`,
      cableTypeId: 'aoc-400', lengthM: 12.5, labelA: cableId, labelB: cableId, wave: 'wave-01', tier: 'leaf-spine', speedGbps,
    });
    const switches = buildNosModel(fx.project, fx.analysis, fx.plan, [
      ...fx.rows,
      link('BE-H1-900001', leaf, 'P35/1', spineA, 'P9/1', 400), // 800G ports, 400G links: 2 lanes
      link('BE-H1-900002', leaf, 'P35/2', spineB, 'P9/1', 400),
      link('BE-H1-900003', leaf, 'UP1/1', spineA, 'P10/1', 200), // 200G links: 4 lanes, one in use on each end
    ]).switches;
    const sw = (tia: string) => switches.find((s) => s.device.tia === tia)!;
    const shape = (s: NosSwitch, kind: NosInterface['kind'], port: number) => s.interfaces.filter((i) => i.kind === kind && i.port === port).map((i) => `${i.lane}/${i.lanes} ${nvueName(i)}`);
    const up = sw(leaf).device.ports! + 1; // UP1 follows the 64 front-panel ports
    expect(shape(sw(leaf), 'uplink', 35)).toEqual(['1/2 swp35s0', '2/2 swp35s1']);
    expect(shape(sw(leaf), 'uplink', up)).toEqual([`1/4 swp${up}s0`]);
    expect(shape(sw(spineA), 'downlink', 9)).toEqual(['1/2 swp9s0']);
    expect(shape(sw(spineA), 'downlink', 10)).toEqual(['1/4 swp10s0']);
    expect(shape(sw(spineB), 'downlink', 9)).toEqual(['1/2 swp9s0']);
  });
});
