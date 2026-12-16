import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { EquipmentModel } from '../models.ts';
import { bevelBox, metricSurfaceUV } from './industrialGeometry.ts';
import { industrialMaterial } from './surfaceMaps.ts';
import { perforatedPanel } from './perforatedPanel.ts';
import {cduLocalPorts,type CatalogItem} from '@aidc/core';

export type ServiceAssetKind = 'cdu' | 'crah' | 'ups';
let cduScreenTexture: THREE.DataTexture | undefined;
function cduScreenMap(): THREE.DataTexture {
  if (cduScreenTexture) return cduScreenTexture;
  const width = 352, height = 200;
  const pixels = new Uint8Array(width * height * 4);
  const stripe = (left: number, bottom: number, w: number, h: number, color: readonly number[]) => {
    for (let y = bottom; y < bottom + h; y++) {
      for (let x = left; x < left + w; x++) pixels.set(color, (y * width + x) * 4);
    }
  };
  stripe(0, 0, width, height, [121, 186, 232, 255]);
  for (let row = 0; row < 9; row++) {
    const y = 166 - row * 18;
    if (row % 2 === 0) stripe(9, y - 7, 334, 14, [161, 213, 246, 255]);
    for (const [x, length] of [[37, 46], [143, 25], [218, 28], [292, 21]]) {
      stripe(x, y, length, 2, [82, 142, 183, 255]);
    }
  }
  cduScreenTexture = new THREE.DataTexture(pixels, width, height);
  cduScreenTexture.colorSpace = THREE.SRGBColorSpace;
  cduScreenTexture.magFilter = THREE.LinearFilter;
  cduScreenTexture.minFilter = THREE.LinearMipmapLinearFilter;
  cduScreenTexture.generateMipmaps = true;
  cduScreenTexture.needsUpdate = true;
  return cduScreenTexture;
}

export function serviceAssetKind(category: string): ServiceAssetKind | null {
  if (category === 'cdu') return 'cdu';
  if (category === 'crah' || category === 'fan-wall') return 'crah';
  if (['ups', 'rpp', 'pdu', 'switchgear'].includes(category)) return 'ups';
  return null;
}

/** One instanced metal part for the four recessed SimReady sanitary flanges.
 * Keep the manufacturer's roof and use the connection points in its local frame. */
export function cduFlanges(item:CatalogItem, directHose:boolean){
  const connections=item.cdu?.pipeConnections;
  if(!connections?.flangeDiameterMM)return [];
  const pieces:THREE.BufferGeometry[]=[];
  for(const port of cduLocalPorts(item.dims,connections)){
    if(directHose&&port.circuit==='tcs')continue;
    const {x,y,z}=port.tip,r=port.radiusM,flange=connections.flangeDiameterMM/2000;
    const profile=[[r,-.08],[r,-.016],[flange,-.007],[flange,-.001],[flange-.001,0],
      [r+.002,0],[r+.001,-.002],[r,-.002],[r-.001,0],[r-.004,0],[r-.004,-.08]];
    const metal=new THREE.LatheGeometry(profile.map(([a,b])=>new THREE.Vector2(a,b)),48).translate(x,z,-y);
    const band=new THREE.CylinderGeometry(r+.0008,r+.0008,.015,40,1,true).translate(x,z-.032,-y);
    const bore=new THREE.CircleGeometry(r-.004,40).rotateX(-Math.PI/2).translate(x,z-.078,-y);
    for(const g of [metal,band,bore]){
      const color=new THREE.Color(g===metal?'#bbc3c6':g===bore?'#0c1821':port.direction==='supply'?'#216dcc':'#c52f32');
      const colors=new Float32Array(g.attributes.position.count*3);
      for(let i=0;i<colors.length;i+=3)color.toArray(colors,i);
      g.setAttribute('color',new THREE.BufferAttribute(colors,3));
      pieces.push(g);
    }
  }
  const geometry=mergeGeometries(pieces,false)!;
  pieces.forEach(g=>g.dispose());
  geometry.userData.component='cdu-sanitary-flanges';
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.35,metalness:.63});
  return [{geometry,material,tint:false,castShadow:true}];
}

/** Generic serviceable cabinet, not a manufacturer's internal assembly.
 * Footprint-centred, base Y=0, front -Z. Doors/fans/ports have actual recesses and openings.
 * Material buckets bound draw calls independently of the number of screws, blades and grille holes.
 */
export function serviceEquipmentModel(kind: ServiceAssetKind, dims: { w: number; d: number; h: number }, detailed = true, connections?:NonNullable<CatalogItem['cdu']>['pipeConnections'], directHose = false): EquipmentModel {
  const { w, d } = dims;
  const ports = kind === 'cdu' ? cduLocalPorts(dims, connections) : [];
  const h = connections && ports.length ? Math.min(dims.h, ...ports.map(port => port.base.z)) : dims.h;
  if (![w, d, h].every(value => Number.isFinite(value) && value > .15)) throw new Error('Invalid service cabinet dimensions');
  const buckets = new Map<string, { color: string; metalness: number; geometry: THREE.BufferGeometry[]; tint: boolean }>();
  const add = (key: string, color: string, geometry: THREE.BufferGeometry, metalness = .5, tint = false) => {
    const bucket = buckets.get(key) ?? { color, metalness, geometry: [], tint };
    bucket.geometry.push(geometry); buckets.set(key, bucket);
  };
  const box = (key: string, color: string, width: number, height: number, depth: number, x: number, y: number, z: number, metalness = .5, tint = false) => {
    const geometry = detailed ? bevelBox(width, height, depth, .002) : new THREE.BoxGeometry(width, height, depth);
    geometry.translate(x, y, z); add(key, color, geometry, metalness, tint);
  };
  const tube = (key: string, color: string, radius: number, length: number, position: [number, number, number], front = false, segments = 16) => {
    const geometry = new THREE.CylinderGeometry(radius, radius, length, segments);
    if (front) geometry.rotateX(Math.PI / 2);
    geometry.translate(...position); add(key, color, geometry, .75);
  };
  const ring = (radius: number, x: number, y: number, z: number) => {
    const geometry = new THREE.TorusGeometry(radius, .0022, 5, detailed ? 32 : 16);
    geometry.translate(x, y, z); add('guard', '#aaa9a6', geometry, .8);
  };
  const front = -d / 2, wall = Math.min(.012, w * .03);
  // Hollow case. The top/front edge highlights are actual small bevels.
  for (const x of [-w / 2 + wall / 2, w / 2 - wall / 2]) box('shell', '#aab2ba', wall, h - .08, d, x, h / 2 + .04, 0, .35, true);
  for (const y of [.05, h - .006]) box('shell', '#aab2ba', w, .012, d, 0, y, 0, .35, true);
  box('shell', '#aab2ba', w - wall * 2, h - .08, wall, 0, h / 2 + .04, d / 2 - wall / 2, .35, true);
  box('plinth', '#26303b', w - .012, .055, d - .012, 0, .0275, 0, .25);
  for (const x of [-w / 2 + .025, w / 2 - .025]) box('frame', '#6c7883', .025, h - .08, .025, x, h / 2 + .02, front + .012, .8);

  if (kind === 'crah') {
    const fanY = h * .24, fanRadius = Math.min(h * .17, w / 5.4);
    const fans = Math.max(1, Math.min(4, Math.floor((w - .08) / (fanRadius * 2.35))));
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2 + wall, .065); shape.lineTo(w / 2 - wall, .065);
    shape.lineTo(w / 2 - wall, h * .48); shape.lineTo(-w / 2 + wall, h * .48); shape.closePath();
    for (let i = 0; i < fans; i++) {
      const x = (i - (fans - 1) / 2) * (w - .08) / fans;
      const hole = new THREE.Path(); hole.absarc(x, fanY, fanRadius, 0, Math.PI * 2, true); shape.holes.push(hole);
      for (let j = 1; j <= (detailed ? 5 : 2); j++) ring(fanRadius * j / (detailed ? 5 : 2), x, fanY, front - .008);
      tube('hub', '#4e5d68', fanRadius * .15, .022, [x, fanY, front + .035], true);
      for (let blade = 0; blade < (detailed ? 7 : 4); blade++) {
        const angle = blade * Math.PI * 2 / (detailed ? 7 : 4), geometry = bevelBox(fanRadius * .8, fanRadius * .24, .004, .001);
        geometry.rotateZ(angle + .4); geometry.translate(x + Math.cos(angle) * fanRadius * .52, fanY + Math.sin(angle) * fanRadius * .52, front + .04);
        add('blade', '#354552', geometry, .2);
      }
      for (let spoke = 0; spoke < 8; spoke++) {
        const angle = spoke * Math.PI / 4, geometry = new THREE.CylinderGeometry(.0018, .0018, fanRadius * 2, 5);
        geometry.rotateZ(angle); geometry.translate(x, fanY, front - .012); add('guard', '#aaa9a6', geometry, .8);
      }
    }
    const panel = new THREE.ExtrudeGeometry(shape, { depth: .003, bevelEnabled: false, curveSegments: detailed ? 24 : 12 });
    panel.translate(0, 0, front); add('fan-panel', '#40403f', panel, .28);
    const doors = Math.max(1, Math.min(4, Math.ceil(w / .65)));
    for (let door = 0; door < doors; door++) {
      const width = (w - .06) / doors, x = (door - (doors - 1) / 2) * width;
      box('doors', '#c3c8ce', width - .006, h * .48, .012, x, h * .73, front, .35, true);
      box('latch', '#4f5c66', .012, Math.min(.16, h * .1), .025, x + width * .35, h * .72, front - .018, .8);
    }
  } else {
    const doors = kind === 'cdu' ? 2 : 1, height = h * .72;
    for (let door = 0; door < doors; door++) {
      const width = (w - .055) / doors, x = (door - (doors - 1) / 2) * width;
      box('doors', kind === 'cdu' ? '#c2c8ce' : '#8795a1', width - .005, height, .012, x, h - height / 2 - .025, front, .35, true);
      box('latch', '#3b4853', .014, Math.min(.18, h * .12), .03, x + width * .3, h * .55, front - .018, .8);
      if(kind==='cdu' && detailed){
        const handle=x+width*.3;
        box('latch', '#3b4853', .035, Math.min(.24,h*.16), .006, handle,h*.55,front-.008,.8);
        tube('fastener','#566874',.006,.005,[handle,h*.55+.05,front-.034],true,8);
        for(const fraction of [.34,.62,.91]){
          const hinge=x+(door===0?-1:1)*(width/2-.012);
          tube('coupling','#a9b3bb',.008,.062,[hinge,h*fraction,front-.006]);
          tube('latch','#3b4853',.009,.006,[hinge,h*fraction,front-.006]);
        }
      }
    }
    const grille = detailed ? perforatedPanel(w - .07, h * .2, .007, 500) : new THREE.PlaneGeometry(w - .07, h * .2);
    grille.rotateY(Math.PI); grille.translate(0, h * .15, front - .004); add('grille', '#687987', grille, .65);
    // Dark recessed volume and generic internal pump/module silhouettes; no fabricated readings.
    box('recess', '#151e25', w - .06, h * .22, .005, 0, h * .15, front + .12, .1);
    if (kind === 'cdu') for (const side of [-1, 1]) {
      const x = side * w * .23;
      tube('pipe', '#a0aeb9', Math.min(.025, w * .04), h * .22, [x, h * .16, front + .075]);
      tube('pump', '#415564', Math.min(.048, w * .08), .06, [x, h * .14, front + .075], true);
      for (const y of [h * .09, h * .23]) tube('coupling', '#a9b3bb', Math.min(.031, w * .05), .016, [x, y, front + .075]);
    }
    if (kind === 'ups') for (let slot = 0; slot < 4; slot++) {
      box('module-joint', '#445564', w * .66, .003, .004, 0, h * (.4 + slot * .11), front - .009, .45);
      for (const x of [-w * .24, w * .24]) box('latch', '#3b4853', .025, .012, .018, x, h * (.42 + slot * .11), front - .023, .8);
    }
  }
  if (kind === 'cdu') {
    // Pale blue industrial display with a generic table and no process readings.
    const x = -w * .225, y = h * .76;
    const width = w * .34, height = Math.min(h * .11, width / 1.76);
    box('control-frame', '#20252b', width + .026, height + .026, .014, x, y, front - .012, .25);
    const screen = new THREE.PlaneGeometry(width, height);
    screen.rotateY(Math.PI);
    add('cdu-screen', '#111b23', screen.translate(x, y, front - .022), 0);
    for (const offset of [-.36, -.23, -.10]) {
      tube('latch', '#3b4853', Math.min(.007, width * .022), .006, [x + width * offset, y - height / 2 - .029, front - .011], true);
    }
  } else {
    box('control-frame', '#455564', w * .24, h * .075, .014, -w * .18, h * .85, front - .012, .5);
    box('control-glass', '#101b23', w * .20, h * .055, .002, -w * .18, h * .85, front - .021, .05);
  }
  for(const port of ports){
    if(directHose && port.circuit==='tcs')continue;
    const key=port.circuit==='fws'?'fws-ports':port.id,color=port.circuit==='fws'?'#7d8993':port.direction==='supply'?'#216dcc':'#c52f32',height=port.tip.z-port.base.z;
    tube(key,color,port.radiusM,height,[port.base.x,port.base.z+height/2,-port.base.y]);
    const flange=(connections?.flangeDiameterMM??port.radiusM*2500)/2000;
    const profile=[[port.radiusM,-.024],[flange,-.014],[flange,-.002],[flange-.002,0],[port.radiusM,0]];
    const rim=new THREE.LatheGeometry(profile.map(([r,y])=>new THREE.Vector2(r,y)),32);
    add('coupling','#a9b3bb',rim.translate(port.tip.x,port.tip.z,-port.tip.y),.75);
    tube('coupling','#a9b3bb',port.radiusM*1.08,.009,[port.tip.x,port.base.z+.012,-port.tip.y],false,24);
    if(port.capped)tube(key,color,port.radiusM*1.3,.014,[port.tip.x,port.tip.z+.007,-port.tip.y]);
  }
  if (detailed) for (const x of [-w / 2 + .04, w / 2 - .04]) for (const y of [.09, h - .04]) tube('fastener', '#566874', .003, .004, [x, y, front - .008], true, 6);

  const parts = [...buckets.entries()].map(([key, bucket]) => {
    const prepared = bucket.geometry.map(geometry => geometry.index ? geometry.toNonIndexed() : geometry);
    const illuminated = key === 'cdu-screen';
    const geometry = mergeGeometries(prepared, false)!;
    if (!illuminated) metricSurfaceUV(geometry);
    new Set([...prepared, ...bucket.geometry]).forEach(g => g.dispose());
    geometry.userData = { asset: `generic-${kind}`, component: key, nominalDimensions: dims };
    const material = illuminated
      ? new THREE.MeshStandardMaterial({ color: bucket.color, emissive: '#ffffff', emissiveMap: cduScreenMap(), emissiveIntensity: .27, roughness: .65 })
      : detailed ? industrialMaterial(key === 'shell' || key === 'doors' ? 'powder' : 'brushed', bucket.color, bucket.metalness) : new THREE.MeshStandardMaterial({ color: bucket.color, roughness: .6, metalness: bucket.metalness });
    if (illuminated) material.name = 'aidc-cdu-display';
    if (kind === 'cdu' && (key === 'shell' || key === 'doors')) material.name = 'aidc-demo-cdu';
    return { geometry, material, tint: bucket.tint, castShadow: !illuminated };
  });
  return { parts, dims: { ...dims }, source: 'procedural', ownsMaterials: true };
}
