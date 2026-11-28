// Run with node --import tsx. The project USD exporter and these catalog models use the same exteriors.
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { defaultStorageExteriors, storageAssetLayer, STORAGE_NODE_ASSET, STORAGE_RACK_ASSET } from '../../packages/core/src/export/storageAsset.ts';

const out = process.argv[2], { node, rack } = defaultStorageExteriors();
await mkdir(join(out,'models'),{recursive:true});
await mkdir(join(out,'usd/Generic'),{recursive:true});
// The three.js binary exporter uses the browser FileReader API.
globalThis.FileReader ??= class {
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(buffer => { this.result=buffer; this.onloadend(); }); }
};
function solidGroup(boxes,lod) {
  const buckets = new Map();
  for (const {name,center:[x,y,z],size:[w,d,h],color} of boxes) {
    if (lod && (name.includes('_Vent') || name.startsWith('Exhaust'))) continue;
    const bucket = buckets.get(color) ?? [];
    bucket.push(new T.BoxGeometry(w,h,d).translate(x,z,-y));
    buckets.set(color,bucket);
  }
  const group = new T.Group();
  for (const [color,geometry] of buckets) {
    group.add(new T.Mesh(mergeGeometries(geometry),new T.MeshStandardMaterial({color,roughness:.64,metalness:.23})));
    geometry.forEach(g=>g.dispose());
  }
  return group;
}
for (const [name,exterior] of [[STORAGE_NODE_ASSET,node],[STORAGE_RACK_ASSET,rack]]) {
  await writeFile(join(out,'usd/Generic',name+'.usda'),storageAssetLayer(name,exterior));
  for (const lod of [0,1]) {
    const root=solidGroup(exterior.boxes,lod);
    root.name=name;
    if (exterior.nodes.length) {
      const prototype=solidGroup(node.boxes,lod);
      for (const p of exterior.nodes) {
        const group=prototype.clone();
        group.name=p.name; group.userData={uStart:p.uStart,units:p.units};
        group.position.set(p.center[0],p.center[2],-p.center[1]);
        root.add(group);
      }
    }
    const bytes=await new GLTFExporter().parseAsync(root,{binary:true});
    await writeFile(join(out,'models',name+(lod?'_lod1':'')+'.glb'),Buffer.from(bytes));
  }
}
