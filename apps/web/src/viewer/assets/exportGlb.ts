import type { Object3D } from 'three';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';

/** Standard GLB packing, also used if FileReader cannot re-read the exporter's final Blob. */
export function packGlb(json: Record<string, any>, buffers: ArrayBuffer[]): ArrayBuffer {
  const length = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
  const binaryLength = Math.ceil(length / 4) * 4;
  if (json.buffers?.length !== 1 || buffers.some(buffer => !(buffer instanceof ArrayBuffer))) throw new Error('Unsupported glTF buffer layout');
  const description = { ...json, buffers: [{ ...json.buffers[0], byteLength: length }] };
  const text = new TextEncoder().encode(JSON.stringify(description)), jsonLength = Math.ceil(text.length / 4) * 4;
  const total = 12 + 8 + jsonLength + 8 + binaryLength;
  if (!Number.isSafeInteger(total) || total > 0xffffffff) throw new Error('Scene exceeds the GLB container size limit');
  const result = new ArrayBuffer(total), bytes = new Uint8Array(result), header = new DataView(result);
  header.setUint32(0, 0x46546c67, true); header.setUint32(4, 2, true); header.setUint32(8, total, true);
  header.setUint32(12, jsonLength, true); header.setUint32(16, 0x4e4f534a, true);
  bytes.fill(0x20, 20, 20 + jsonLength); bytes.set(text, 20);
  const binaryOffset = 20 + jsonLength;
  header.setUint32(binaryOffset, binaryLength, true); header.setUint32(binaryOffset + 4, 0x004e4942, true);
  let offset = binaryOffset + 8;
  for (const buffer of buffers) { bytes.set(new Uint8Array(buffer), offset); offset += buffer.byteLength; }
  return result;
}

export async function exportSceneGlb(root: Object3D): Promise<ArrayBuffer> {
  const exporter = new GLTFExporter();
  // The writer is supplied by the supported exporter plug-in hook. Retain its already generated
  // JSON/buffer chunks only for recovery; never put renderer resources in serialised userData.
  let generated: { json: Record<string, any>; buffers: ArrayBuffer[] } | undefined;
  exporter.register(writer => {
    generated = writer as unknown as NonNullable<typeof generated>;
    return {};
  });
  let result = await exporter.parseAsync(root, { binary: true, onlyVisible: true });
  if (result == null && generated) {
    // Observed on a real Windows Chrome export: 259 MB first read succeeded, final FileReader
    // returned NotReadableError/null even outside the sandbox. Pack the same source bytes directly.
    result = packGlb(generated.json, generated.buffers);
    console.warn('AIDC: recovered the GLB from its generated binary chunks after a Blob read failure.');
  }
  if (!(result instanceof ArrayBuffer) || result.byteLength < 20 || new DataView(result).getUint32(0, true) !== 0x46546c67) throw new Error('GLB export did not produce readable binary data.');
  return result;
}
