// Original, low-detail storage exteriors. Coordinates are rack-local metres, Z up, front +Y.
import { findNodeSpec } from '../catalog/seeds/index.ts';
import { findCatalogItem } from '../catalog/catalog.ts';
import { compactHostRegions } from '../layout/compactServerChassis.ts';
import { rackSlotMap, type RackSlotMap } from '../layout/rackContents.ts';
import { rackDeviceLayout } from '../layout/rackDevices.ts';
import { rackDevicePortPanel, type RackDevice } from '../layout/rackPortPanel.ts';
import type { CatalogItem } from '../model/types.ts';
import { hexToRgb, type Tuple3 } from './transforms.ts';

export const STORAGE_NODE_ID = 'node-storage-nvme-24';
export const STORAGE_NODE_ASSET = 'generic_storage_nvme_24';
export const STORAGE_RACK_ASSET = 'generic_rack_afa_48u';

export interface StorageBox { name: string; center: Tuple3; size: Tuple3; color: string }
export interface StoragePlacement { name: string; center: Tuple3; uStart: number; units: number }
export interface StorageExterior { boxes: StorageBox[]; nodes: StoragePlacement[] }
const steel = '#667682', dark = '#18232b', trim = '#9baab3', shell = '#374550';

export function storageNodeExterior(device: RackDevice, item: CatalogItem): StorageExterior {
  const { widthM: w, depthM: d, heightM: h } = device;
  const regions = compactHostRegions(device);
  const boxes: StorageBox[] = [];
  const add = (name: string, center: Tuple3, size: Tuple3, color: string) => boxes.push({ name, center, size, color });
  // The front carrier latches and rear socket lips are included in the 780 mm envelope.
  add('Enclosure', [0, 0, h/2], [w, d-.012, h], shell);
  for (const side of [-1, 1]) {
    const ear = ((device.mounting?.panelSpanM ?? .4826)-w)/2;
    add(side < 0 ? 'LeftEar' : 'RightEar', [side*(w+ear)/2, d/2-.008, h/2], [ear,.004,h-.002], steel);
  }
  for (const [i, bay] of regions.bays.entries()) {
    const name = 'Bay'+String(i+1).padStart(2,'0'), z = h/2+bay.z;
    add(name, [bay.x,d/2-.004,z], [bay.widthM,.004,bay.heightM], dark);
    add(name+'_Latch', [bay.x,d/2-.001,z-bay.heightM*.33], [bay.widthM*.72,.002,.005], trim);
    for (const row of [-2,-1,0,1,2]) {
      add(name+'_Vent'+(row+2), [bay.x,d/2-.0015,z+.005+row*.007], [bay.widthM*.54,.001,.002], steel);
    }
  }
  for (const p of rackDevicePortPanel(item,device,findCatalogItem).ports) {
    add(p.name+'_Cage',[p.x,-d/2+.003,h/2+p.z],[p.widthM+.003,.005,p.heightM+.003],trim);
    add(p.name+'_Socket',[p.x,-d/2+.00025,h/2+p.z],[p.widthM,.0005,p.heightM],dark);
  }
  for (const [i,p] of regions.powerBays.entries()) {
    const prefix = 'PSU'+(i+1), z = h/2+p.z;
    add(prefix,[p.x,-d/2+.003,z],[p.widthM,.004,p.heightM],steel);
    add(prefix+'_AC',[p.x-.004,-d/2+.0005,z],[.019,.001,.013],dark);
    add(prefix+'_Latch',[p.x+.015,-d/2+.0005,z],[.004,.001,p.heightM*.63],trim);
  }
  for (const [i,v] of regions.rearVents.entries()) {
    for (const row of [-1,0,1]) add('Exhaust'+i+'_'+(row+1),[v.x,-d/2+.005,h/2+v.z+row*.005],[v.widthM,.003,.0025],dark);
  }
  return { boxes, nodes: [] };
}

export function isStorageAssetNode(device: RackDevice) {
  const dims = findNodeSpec(STORAGE_NODE_ID)!.chassisDims!;
  return device.slot.componentRef === STORAGE_NODE_ID && device.kind === 'storage' && device.slot.units === 2
    && device.widthM === dims.w && device.depthM === dims.d && device.heightM === dims.h;
}

export function storageRackExterior(item: CatalogItem, map: RackSlotMap, blanking = true): StorageExterior {
  const { w,d,h } = item.dims;
  const boxes: StorageBox[] = [], nodes: StoragePlacement[] = [];
  const add = (name: string, center: Tuple3, size: Tuple3, color: string) => boxes.push({ name, center, size, color });
  add('Plinth',[0,0,.022],[w,d,.044],dark);
  add('Roof',[0,0,h-.012],[w,d,.024],shell);
  for (const side of [-1,1]) {
    add(side<0?'LeftPanel':'RightPanel',[side*(w/2-.006),0,h/2],[.012,d-.02,h-.06],shell);
    for (const end of [-1,1]) add('Post'+(side+1)+(end+1),[side*(w/2-.023),end*(d/2-.018),h/2],[.025,.032,h-.04],steel);
  }
  const {frame,devices} = rackDeviceLayout(item,map,findCatalogItem);
  if (frame.mounting?.fits) {
    const m = frame.mounting;
    for (const side of [-1, 1]) {
      for (const [end, y] of [['Front',m.frontM], ['Rear',m.rearM]] as const) {
        add(end+(side<0?'LeftRail':'RightRail'), [side*m.railCenterX,y-m.sheetM/2,(m.railMinM+m.railMaxM)/2],
          [m.railWidthM,m.sheetM,m.railMaxM-m.railMinM], steel);
      }
    }
  }
  for (const device of devices) {
    const {slot,frontM,widthM,depthM,heightM,baseM,centerM} = device;
    if (isStorageAssetNode(device)) {
      nodes.push({ name:'Node_U'+slot.uStart, center:[0,frontM-depthM/2,baseM], uStart:slot.uStart, units:slot.units });
    } else if (slot.category==='blank' || slot.category==='reserved') {
      if (blanking) for (let n=0;n<slot.units;n++) add('Blank_U'+(slot.uStart+n),
        [0,frontM-.004,baseM+(n+.5)*frame.pitchM],[device.mounting?.panelSpanM??widthM,.008,frame.pitchM-.002],dark);
    } else {
      add('Device_U'+slot.uStart,[0,frontM-depthM/2,centerM],[widthM,depthM,heightM-.002],steel);
    }
  }
  return { boxes, nodes };
}

export function defaultStorageExteriors() {
  const item = findCatalogItem('storage-rack-afa')!, map = rackSlotMap(item,undefined,findCatalogItem);
  const device = rackDeviceLayout(item,map,findCatalogItem).devices.find(isStorageAssetNode)!;
  return { node:storageNodeExterior(device,item), rack:storageRackExterior(item,map) };
}

const vector = (v: Tuple3) => '('+v.map(x=>Number(x.toFixed(6))).join(', ')+')';

export function storageUsdBody(exterior: StorageExterior, nodeReference: string, indent = ''): string {
  const lines: string[] = [];
  for (const box of exterior.boxes) {
    lines.push(`def Cube "${box.name}" {`, '    double size = 1',
      `    color3f[] primvars:displayColor = [${vector(hexToRgb(box.color))}]`,
      `    double3 xformOp:translate = ${vector(box.center)}`, `    double3 xformOp:scale = ${vector(box.size)}`,
      '    uniform token[] xformOpOrder = ["xformOp:translate", "xformOp:scale"]','}');
  }
  for (const node of exterior.nodes) {
    lines.push(`def Xform "${node.name}" (`, '    instanceable = true', `    prepend references = ${nodeReference}`, ') {',
      `    custom int aidc:uStart = ${node.uStart}`, `    custom int aidc:units = ${node.units}`,
      `    double3 xformOp:translate = ${vector(node.center)}`, '    uniform token[] xformOpOrder = ["xformOp:translate"]','}');
  }
  return lines.map(line=>indent+line).join('\n');
}

export function storageAssetLayer(name: string, exterior: StorageExterior) {
  return `#usda 1.0\n(\n    defaultPrim = "${name}"\n    upAxis = "Z"\n    metersPerUnit = 1\n)\ndef Xform "${name}" {\n${storageUsdBody(exterior,'@./'+STORAGE_NODE_ASSET+'.usda@','    ')}\n}\n`;
}
