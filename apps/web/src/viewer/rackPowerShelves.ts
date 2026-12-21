import type { RackDevice } from '@aidc/core';

type Box = (component: string, color: string, width: number, height: number, depth: number,
  x: number, y: number, z: number, metalness?: number) => void;

const HELIOS_OUTLET_DEPTH_M = .012;
const HELIOS_OUTLET_FACE_OFFSET_M = .018;

/** Appearance of rack-level shelves. The installed slots supply the heights and counts. */
export function rackPowerShelf(device: RackDevice, style: 'helios' | 'gb' | 'rubin', detailed: boolean, box: Box) {
  const { widthM, centerM, heightM, frontM, depthM, slot } = device;
  const helios = style === 'helios';
  const rubin = style === 'rubin';
  const width = widthM * (helios ? .57 : .80);
  const height = heightM - .007;
  if (height <= .01 || width <= .08) return false;
  // The management patch crosses above the upper PSU releases. Recess the
  // module face while keeping the outlet at the installed rear plane.
  const rear = depthM - frontM;
  const front = -frontM + (helios ? .035 : 0);
  const chamber = helios ? '#738089' : '#22292d';
  box('power-shelf-chassis', chamber, width, height, rear - front, 0, centerM, (front + rear) / 2, .43);
  box('power-shelf-front', helios ? '#8c979b' : '#151b20', helios ? width : widthM, height, .012, 0, centerM, front - .005, .32);
  const columns = helios ? 3 : rubin ? 2 : 6;
  const rows = helios ? Math.min(2, slot.units) : rubin ? 3 : 1;
  const cellW = width / columns;
  const cellH = height / rows;
  for (let row = 0; row < rows; row++) {
    const y = centerM + (row - (rows - 1) / 2) * cellH;
    for (let col = 0; col < columns; col++) {
      const x = (col - (columns - 1) / 2) * cellW;
      const ventW = cellW * (rubin ? .88 : .72);
      box('psu-trim', helios ? '#a3adb0' : '#383f44', cellW - .006, cellH - .004, .012, x, y, front - .016, .44);
      box('psu-inlet', '#141a1e', ventW, cellH * .57, .004, x+.012*cellW, y, front - .023, .08);
      box('psu-release', helios ? '#327fa0' : '#606970', cellW * .075, cellH*.67, .013,
        x+(helios ? -.43 : .43)*cellW, y, front - .025, .34);
      if (detailed) {
        const vents = rubin ? 7 : 3;
        for (let i = 0; i < vents; i++) {
          const vy = y + ((i + .5) / vents - .5) * cellH * .54;
          box('psu-grille', '#586168', ventW, .0013, .002, x+.012*cellW, vy, front - .0255, .36);
        }
        box('psu-status', helios ? '#60a5c1' : '#91ae76', .003, .003, .002, x+cellW*.42, y+cellH*.3, front-.025, .2);
      }
    }
  }
  if (!helios) {
    box('power-shelf-management', '#42494e', widthM*.05, height*.72, .010, -widthM*.44, centerM, front-.017, .28);
    return true;
  }
  box('power-shelf-rear', '#929ba0', width, height, .008, 0, centerM, rear, .53);
  // The rear power bank has two mirrored connector fields in the OCP photos.
  for (const side of [-1, 1]) {
    const x = side * width * .25;
    for (let row = 0; row < rows; row++) {
      const y = centerM + (row - (rows - 1) / 2) * cellH;
      const socketX = x - side * width * .13, ventX = x + side * width * .062;
      box('psu-rear-module', '#a0aaad', width*.48, cellH-.003, .010, x, y, rear+.006, .5);
      box('psu-rear-inset', '#333b3e', width*.285, cellH*.63, .003, ventX, y, rear+.012, .22);
      if (detailed) for (let i=0; i<3; i++) {
        box('psu-rear-grille', '#75828a', width*.283, .0016, .002, ventX, y+(i-1)*cellH*.17, rear+.014, .43);
      }
      box('psu-rear-outlet', '#245478', width*.123, cellH*.63, HELIOS_OUTLET_DEPTH_M, socketX, y,
        rear + HELIOS_OUTLET_FACE_OFFSET_M - HELIOS_OUTLET_DEPTH_M / 2, .35);
      for (const pin of [-1,0,1]) {
        box('psu-rear-socket', '#121c28', width*.023, cellH*.32, .003, socketX+pin*width*.033, y, rear+.019, .16);
      }
    }
  }
  return true;
}

/** The rear side panels close the empty flanks beside each bank and leave the central modules visible. */
export function heliosPowerBankSurround(devices: readonly RackDevice[], rackWidth: number, box: Box) {
  const banks: RackDevice[][] = [];
  const shelves = devices.filter(device => device.kind === 'power').sort((a, b) => a.slot.uStart - b.slot.uStart);
  for (const shelf of shelves) {
    const previous = banks.at(-1)?.at(-1);
    if (previous && previous.slot.uEnd + 1 === shelf.slot.uStart) banks.at(-1)!.push(shelf);
    else banks.push([shelf]);
  }
  for (const bank of banks) {
    const first = bank[0], last = bank.at(-1)!;
    const y0 = first.baseM, y1 = last.baseM + last.heightM;
    const y = (y0 + y1) / 2, h = y1 - y0 - .004;
    const edge = (rackWidth - .105) / 2, cut = Math.max(...bank.map(shelf => shelf.widthM)) * .57 / 2;
    const flank = edge - cut;
    if (h <= .02 || flank <= .02) continue;
    const z = -Math.max(...bank.map(shelf => shelf.frontM)) + .035;
    const outletFace = Math.max(...bank.map(shelf => shelf.depthM - shelf.frontM)) + HELIOS_OUTLET_FACE_OFFSET_M;
    // Leave the front risers and their roof transition open beside the
    // upper power shelves. The rear outlet covers still span the full flank.
    const frontFlank = Math.min(flank, rackWidth / 2 - .235 - cut);
    const panelDepth = .012, trimDepth = .009, trimWidth = .008;
    const trimX = cut + .003 - trimWidth / 2;
    for (const side of [-1, 1]) {
      const x = side * (cut + flank / 2);
      if (frontFlank > .02) {
        const frontX = side * (cut + frontFlank / 2);
        box('helios-power-bank-cover', '#858c8d', frontFlank-.003, h, .014, frontX, y, z, .45);
        // Recess the outer panel behind the vertical bundle instead of
        // closing the cable channel with a full-width front plate.
        const channel = flank - frontFlank;
        if (channel > .01) {
          box('helios-power-bank-cover', '#343c43', channel-.003, h, .014, side*(edge-channel/2), y, -.055, .3);
        }
        for (const dy of [-h*.25, h*.25]) {
          box('helios-power-pressed-panel', '#939a99', frontFlank*.72, h*.39, .003, frontX, y+dy, z-.008, .38);
        }
      }
      box('helios-rear-power-cover', '#28323a', flank-.006, h, panelDepth, x, y, outletFace - panelDepth / 2, .36);
      box('helios-rear-power-cover-edge', '#68777d', trimWidth, h, trimDepth, side * trimX, y, outletFace - trimDepth / 2, .55);
    }
    // Keep the rear support behind the modules, outside their access faces.
    box('helios-power-bank-support', '#57636b', .025, h, .020, 0, y, outletFace, .47);
  }
}
