// Switches with slow access ports — the management switches, e.g. SN2201: 48 × 1G + 4 × 100G uplinks — have one physical lane
// per access port. On SONiC they are Ethernet0 … Ethernet47, and the four uplinks are Ethernet48 … Ethernet51 (the uplink
// cages are four lanes wide each, but the index follows the port). Treating every port below 800G as a four-lane cage named
// them Ethernet0, Ethernet4, Ethernet8 … and Ethernet192 for the first uplink: in all 79 OOB configs of the reference project.
// Junos names a port by its media: ge- for 1G, xe- for 10G, et- from 25G and for the uplink cages.
import { describe, expect, it } from 'vitest';
import { analyzeProject, buildCableSchedule, buildIpPlan, buildNosModel, createNvidiaReferenceProject, generateNosConfigs, planDevices, type CableScheduleRow } from '../src/index.ts';
import { eosName, junosName, nxosName, sonicName } from '../src/deploy/nos/targets.ts';
import { lanesPerCage, type NosInterface, type NosSwitch } from '../src/deploy/nos/model.ts';
import { nosFixture } from './nos-fixtures.ts';

const project = createNvidiaReferenceProject().project;
const analysis = analyzeProject(project);
const rows: CableScheduleRow[] = buildCableSchedule(project, analysis);
const plan = buildIpPlan(project, analysis, { cableSchedule: rows });
const model = buildNosModel(project, analysis, plan, rows);
const oob = model.switches.filter((s) => s.device.fabricKey === 'oob');
const port = (n: number, lane = 1, lanes = 1): NosInterface => ({ port: n, lane, lanes, breakout: false, kind: 'host', peer: '', peerPort: '', cableId: '' });

describe('slow access ports in the NOS configs', () => {
  it('lanes per port follow the port speed: 1G–25G one lane, 50G–400G four, 800G eight', () => {
    for (const [speed, lanes] of [[1, 1], [10, 1], [25, 1], [50, 4], [100, 4], [200, 4], [400, 4], [800, 8]] as const) expect(lanesPerCage(speed), `${speed}G`).toBe(lanes);
    expect(lanesPerCage(undefined)).toBe(4);
  });

  it('the reference project has management switches with 48 × 1G ports and four uplinks', () => {
    expect(oob.length).toBeGreaterThan(50);
    for (const sw of oob) expect(sw.device, sw.hostname).toMatchObject({ portGbps: 1, ports: 48 });
  });

  it('SONiC: Ethernet0 … Ethernet47 for the access ports and Ethernet48 … Ethernet51 for the uplinks', () => {
    const sw = oob[0];
    expect(sonicName(sw, port(1))).toBe('Ethernet0');
    expect(sonicName(sw, port(48))).toBe('Ethernet47');
    expect(sonicName(sw, port(49))).toBe('Ethernet48'); // UP1
    expect(sonicName(sw, port(52))).toBe('Ethernet51'); // UP4
    const names = Array.from({ length: 52 }, (_, k) => sonicName(sw, port(k + 1)));
    expect(new Set(names).size).toBe(52);
    // every port of the generated configs is one of them
    const files = generateNosConfigs(project, analysis, plan, 'sonic');
    const configOf = new Map<string, typeof files>();
    for (const f of files) { const host = f.path.split('/')[0].split('.')[0]; if (host !== f.path) configOf.set(host, [...(configOf.get(host) ?? []), f]); }
    for (const s of oob) {
      const ports = Object.keys(JSON.parse(configOf.get(s.hostname)!.find((f) => f.path.endsWith('config_db.json'))!.content).PORT as object);
      expect(ports.length).toBeGreaterThan(0);
      for (const name of ports) {
        expect(name).toMatch(/^Ethernet\d+$/);
        expect(Number(name.slice(8)), `${s.hostname} ${name}`).toBeLessThanOrEqual(51);
      }
    }
  });

  it('SONiC: switches with 400G and 800G ports keep four and eight lanes per port', () => {
    const q = model.switches.find((s) => s.device.portGbps === 400)!;
    expect(sonicName(q, port(3))).toBe('Ethernet8');
    expect(sonicName(q, port(3, 3, 4))).toBe('Ethernet10');
    const fx = nosFixture();
    const wide = buildNosModel(fx.project, fx.analysis, fx.plan, fx.rows).switches.find((s) => s.device.portGbps === 800)!;
    expect(sonicName(wide, port(2))).toBe('Ethernet8');
    expect(sonicName(wide, port(2, 2, 2))).toBe('Ethernet12');
  });

  it('Junos: a port is named by its media — ge- for 1G, xe- for 10G, et- from 25G and for the uplink cages', () => {
    const one = oob[0];
    expect(junosName(one, port(5))).toBe('ge-0/0/4');
    expect(junosName(one, port(49))).toBe('et-0/0/48');
    const ten: NosSwitch = { ...one, device: { ...one.device, portGbps: 10 } };
    expect(junosName(ten, port(5))).toBe('xe-0/0/4');
    const twentyFive: NosSwitch = { ...one, device: { ...one.device, portGbps: 25 } };
    expect(junosName(twentyFive, port(5))).toBe('et-0/0/4');
    const q = model.switches.find((s) => s.device.portGbps === 400)!;
    expect(junosName(q, port(3))).toBe('et-0/0/2');
    expect(junosName(q, port(3, 3, 4))).toBe('et-0/0/2:2');
    // the other targets name a slow whole port like any whole port
    expect(eosName(one, port(5))).toBe('Ethernet5/1');
    expect(nxosName(port(5))).toBe('Ethernet1/5');
  });
});
