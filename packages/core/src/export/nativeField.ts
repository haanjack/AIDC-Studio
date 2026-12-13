/** Lossless numerical field packet. Coordinates are plan x/y, z up, in metres; velocity is m/s. */
export interface NativeFieldGrid { nx: number; ny: number; nz: number; cellSize: number; origin: { x: number; y: number; z: number } }
export interface NativeFieldData {
  grid: NativeFieldGrid;
  temperature: Float32Array;
  velocity: Float32Array;
  solid: Uint8Array;
  blockedFaces: { x: Uint8Array; y: Uint8Array; z: Uint8Array };
}
export interface NativeFieldIdentity {
  sceneSha256: string;
  projectId: string;
  hallId: string;
  solverVersion: string;
  inputSha256: string;
  /** Exact canonical captured input text; hash this UTF-8 string without reserializing it. */
  inputsJSON: string;
  caseKind: 'current' | 'baseline' | 'load' | 'supply' | 'containment' | 'cooling-loss';
  converged: boolean;
  step: number;
  residual: number;
}
export interface NativeFieldHeader extends NativeFieldIdentity {
  schema: 'aidc.native-field/1';
  provenance: 'solver';
  axes: 'plan-z-up';
  units: 'm';
  floatEncoding: 'f32-le';
  grid: NativeFieldGrid;
}
/** Written into the actual scene snapshot before its SHA256 is computed. */
export interface NativeAnalysisContext {
  schema: 'aidc.native-analysis/1';
  projectId: string;
  hallId: string;
  inputSha256: string;
  solverVersion: string;
  caseKind: NativeFieldIdentity['caseKind'];
  containment: 'as-designed' | 'none';
}
export function validateNativeAnalysisContext(value: unknown): NativeAnalysisContext {
  const v = value as NativeAnalysisContext;
  if (!v || v.schema !== 'aidc.native-analysis/1' || !v.projectId || typeof v.projectId !== 'string' || !v.hallId || typeof v.hallId !== 'string'
    || !hash(v.inputSha256) || typeof v.solverVersion !== 'string' || !v.solverVersion.startsWith('cfd-lite/')
    || !['current', 'baseline', 'load', 'supply', 'containment', 'cooling-loss'].includes(v.caseKind) || !['as-designed', 'none'].includes(v.containment)) throw new Error('Invalid native analysis context');
  return { schema: v.schema, projectId: v.projectId, hallId: v.hallId, inputSha256: v.inputSha256, solverVersion: v.solverVersion, caseKind: v.caseKind, containment: v.containment };
}
export function nativeFieldContext(header: NativeFieldIdentity): NativeAnalysisContext {
  const inputs = JSON.parse(header.inputsJSON);
  return validateNativeAnalysisContext({ schema: 'aidc.native-analysis/1', projectId: header.projectId, hallId: header.hallId, inputSha256: header.inputSha256, solverVersion: header.solverVersion, caseKind: header.caseKind, containment: inputs.options?.overrides?.containment ?? 'as-designed' });
}
const MAGIC = 0x46444941; // AIDF
const align4 = (n: number) => Math.ceil(n / 4) * 4;
const hash = (value: unknown) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
function lengths(grid: NativeFieldGrid) {
  if (!grid || ![grid.nx, grid.ny, grid.nz].every(n => Number.isInteger(n) && n > 0 && n <= 2048)
    || !Number.isFinite(grid.cellSize) || grid.cellSize <= 0 || !grid.origin || ![grid.origin.x, grid.origin.y, grid.origin.z].every(Number.isFinite)) throw new Error('Invalid native field grid');
  const n = grid.nx * grid.ny * grid.nz;
  if (n > 10_000_000) throw new Error('Native field exceeds the cell budget');
  return [n, n * 3, n, (grid.nx + 1) * grid.ny * grid.nz, grid.nx * (grid.ny + 1) * grid.nz, grid.nx * grid.ny * (grid.nz + 1)];
}
function validateHeader(header: NativeFieldHeader) {
  if (!header || header.schema !== 'aidc.native-field/1' || header.provenance !== 'solver' || header.axes !== 'plan-z-up' || header.units !== 'm' || header.floatEncoding !== 'f32-le'
    || typeof header.projectId !== 'string' || !header.projectId || typeof header.hallId !== 'string' || !header.hallId
    || !hash(header.sceneSha256) || !hash(header.inputSha256) || typeof header.solverVersion !== 'string' || !header.solverVersion.startsWith('cfd-lite/')
    || typeof header.inputsJSON !== 'string' || !['current', 'baseline', 'load', 'supply', 'containment', 'cooling-loss'].includes(header.caseKind)
    || typeof header.converged !== 'boolean' || !Number.isInteger(header.step) || header.step < 0 || !Number.isFinite(header.residual) || header.residual < 0) throw new Error('Invalid native field identity');
  const inputs = JSON.parse(header.inputsJSON) as Record<string, unknown> | null;
  const proj = inputs && typeof inputs === 'object' && !Array.isArray(inputs) ? inputs.project as Record<string, unknown> | undefined : undefined;
  const opts = inputs && typeof inputs === 'object' && !Array.isArray(inputs) ? inputs.options as Record<string, unknown> | undefined : undefined;
  if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)
    || inputs.schema !== 'aidc.thermal-experiment/1' || inputs.solverVersion !== header.solverVersion
    || !proj || typeof proj !== 'object' || proj.id !== header.projectId
    || !opts || typeof opts !== 'object' || opts.hallId !== header.hallId
    || !Array.isArray(proj.halls) || !proj.halls.some((h: unknown) => !!h && typeof h === 'object' && (h as { id?: unknown }).id === header.hallId)) {
    throw new Error('Native field input identity mismatch');
  }
  return lengths(header.grid);
}

export function encodeNativeField(data: NativeFieldData, identity: NativeFieldIdentity): ArrayBuffer {
  const header: NativeFieldHeader = { ...identity, schema: 'aidc.native-field/1', provenance: 'solver', axes: 'plan-z-up', units: 'm', floatEncoding: 'f32-le', grid: structuredClone(data.grid) };
  const sizes = validateHeader(header);
  const arrays = [data.temperature, data.velocity, data.solid, data.blockedFaces?.x, data.blockedFaces?.y, data.blockedFaces?.z];
  for (const [i, array] of arrays.entries()) {
    if (!(i < 2 ? array instanceof Float32Array : array instanceof Uint8Array) || array.length !== sizes[i]) throw new Error('Native field arrays do not match the grid');
    // MAC flags retain 0=open, 1=blocked, 2=prescribed flow; only 1 is an obstacle.
    for (const value of array) if (i < 2 ? !Number.isFinite(value) : value !== 0 && value !== 1 && !(i >= 3 && value === 2)) throw new Error('Invalid native field value');
  }
  const json = new TextEncoder().encode(JSON.stringify(header));
  if (json.length > 4 * 1024 * 1024) throw new Error('Native field captured inputs are too large');
  const start = align4(16 + json.length), total = start + arrays.reduce((sum, array) => sum + align4(array.byteLength), 0);
  if (total > 256 * 1024 * 1024) throw new Error('Native field packet is too large');
  const result = new ArrayBuffer(total), bytes = new Uint8Array(result), view = new DataView(result);
  view.setUint32(0, MAGIC, true); view.setUint32(4, 1, true); view.setUint32(8, total, true); view.setUint32(12, json.length, true); bytes.set(json, 16);
  let offset = start;
  for (const [i, array] of arrays.entries()) {
    if (i < 2) for (let j = 0; j < array.length; j++) view.setFloat32(offset + j * 4, array[j], true);
    else bytes.set(array, offset);
    offset += align4(array.byteLength);
  }
  return result;
}

/** Structure inspection with independent arrays. Use verifyNativeField before activation. */
export function decodeNativeField(bytes: Uint8Array): { header: NativeFieldHeader; data: NativeFieldData } {
  if (bytes.byteLength < 16 || bytes.byteLength > 256 * 1024 * 1024) throw new Error('Truncated or oversized native field');
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(0, true) !== MAGIC || view.getUint32(4, true) !== 1 || view.getUint32(8, true) !== bytes.byteLength) throw new Error('Invalid native field container');
  const jsonLength = view.getUint32(12, true);
  if (jsonLength < 2 || jsonLength > 4 * 1024 * 1024 || 16 + jsonLength > bytes.length) throw new Error('Invalid native field header size');
  const header = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(16, 16 + jsonLength))) as NativeFieldHeader;
  const sizes = validateHeader(header), start = align4(16 + jsonLength);
  const expected = start + sizes.reduce((sum, n, i) => sum + align4(n * (i < 2 ? 4 : 1)), 0);
  if (expected !== bytes.length) throw new Error('Native field array sizes do not match its container');
  let offset = start;
  const arrays = sizes.map((n, i) => {
    if (i < 2) {
      const array = new Float32Array(n);
      for (let j = 0; j < n; j++) { const value = view.getFloat32(offset + j * 4, true); if (!Number.isFinite(value)) throw new Error('Non-finite native field value'); array[j] = value; }
      offset += n * 4; return array;
    }
    const array = bytes.slice(offset, offset + n);
    for (const value of array) if (value !== 0 && value !== 1 && !(i >= 3 && value === 2)) throw new Error('Invalid native field obstacle flag');
    offset += align4(n); return array;
  });
  return { header, data: { grid: structuredClone(header.grid), temperature: arrays[0] as Float32Array, velocity: arrays[1] as Float32Array, solid: arrays[2] as Uint8Array, blockedFaces: { x: arrays[3] as Uint8Array, y: arrays[4] as Uint8Array, z: arrays[5] as Uint8Array } } };
}

/** Byte/input identity only. The app must also bind its selected simulation case to the scene. */
export async function verifyNativeField(bytes: Uint8Array, expectedSha256: string, sceneSha256: string) {
  if (bytes.byteLength < 16 || bytes.byteLength > 256 * 1024 * 1024) throw new Error('Truncated or oversized native field');
  if (!hash(expectedSha256) || !hash(sceneSha256)) throw new Error('Missing native field checksum context');
  const digest = async (value: Uint8Array) => {
    const view = value.buffer instanceof ArrayBuffer
      ? new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
      : new Uint8Array(value);
    return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', view)), n => n.toString(16).padStart(2, '0')).join('');
  };
  const sha256 = await digest(bytes);
  if (sha256 !== expectedSha256) throw new Error('Native field SHA256 mismatch');
  const parsed = decodeNativeField(bytes);
  if (parsed.header.sceneSha256 !== sceneSha256) throw new Error('Native field belongs to another scene');
  if (await digest(new TextEncoder().encode(parsed.header.inputsJSON)) !== parsed.header.inputSha256) throw new Error('Native field input SHA256 mismatch');
  return { sha256, ...parsed };
}
