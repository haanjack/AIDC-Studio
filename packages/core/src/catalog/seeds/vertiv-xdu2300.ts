import type { CatalogItem } from '../../model/types.ts';
import type { CduPipeConnections } from '../../standards/types.ts';

const SIMREADY = 'https://huggingface.co/datasets/Vertiv/simready-assets/tree/9c4312e3c8a21b7f92b186bdf396d12b98655fcf/XDU2300AA0S000F';
const INSTALLATION = 'https://www.vertiv.com/49eab6/globalassets/shared/vertiv-coolchip-cdu2300_installation-commissioning-and-maintenance_gl-english_sl-80095_rev0625.pdf';

export const XDU2300_CONNECTIONS: CduPipeConnections = {
  diameterMM: 152.4,
  flangeDiameterMM: 166.9, // SL-80095, DN150 sanitary flange outside diameter
  // ConnectionPoints, SimReady XDU2300AA0S000F. Plan X = −USD Y, plan Y = USD X.
  top: {
    'tcs-supply': { x: 0.442230, y: -0.378803, z: 2.301887 },
    'tcs-return': { x: 0.452269, y: -0.041415, z: 2.301887 },
    'fws-supply': { x: -0.448031, y: -0.080257, z: 2.301887 },
    'fws-return': { x: -0.360712, y: -0.394565, z: 2.301887 },
  },
};

// SimReady supplies flange geometry. SL-80095 table 4.1 supplies the dual-pump operating point.
export const XDU2300_PUMP_POINT = { flowLpm: 3400, headKPa: 320 };
export const XDU2300_DIMS = { w: 1.2, d: 1.2, h: 2.4 };
export const XDU2300_ASSET: NonNullable<CatalogItem['asset']> = {
  glb: 'generic_cdu_1200x2400.glb',
  usd: 'usd/Generic/generic_cdu_1200x2400.usd',
  referenceExterior: { glb: 'vertiv_xdu2300_simready.glb', nearUsd: 'vertiv_xdu2300_near.usdc.gz' },
  color: '#d9dadb',
};
export const XDU2300_SOURCES = [
  { label: 'Vertiv XDU2300 SimReady top connections (CC BY 4.0)', url: SIMREADY },
  { label: 'Vertiv XDU2300 installation guide SL-80095 (PDF)', url: INSTALLATION },
];
