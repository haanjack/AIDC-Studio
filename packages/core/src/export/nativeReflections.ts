/** Static visual reflection regions. They never change engineering envelopes or CFD geometry. */
export interface NativeReflectionVolume {
  id: string;
  kind: 'aisle' | 'service';
  sourceIds: string[];
  center: number[];
  size: number[];
  rotationYRad: number;
  capture: number[];
}
export interface NativeReflectionVolumes {
  schema: 'aidc.reflection-volumes/1';
  units: 'm';
  axes: 'glTF-y-up';
  hallId: string | null;
  volumes: NativeReflectionVolume[];
}
export function validateNativeReflectionVolumes(value: unknown): NativeReflectionVolumes {
  const data = value as NativeReflectionVolumes;
  const vector = (v: unknown): v is number[] => Array.isArray(v) && v.length === 3 && v.every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 100000);
  if (!data || data.schema !== 'aidc.reflection-volumes/1' || data.units !== 'm' || data.axes !== 'glTF-y-up'
    || !(data.hallId === null || typeof data.hallId === 'string' && data.hallId.length > 0 && data.hallId.length <= 200)
    || !Array.isArray(data.volumes) || data.volumes.length > 1024) throw new Error('Invalid native reflection volumes');
  const ids = new Set<string>();
  for (const v of data.volumes) {
    if (!v || typeof v.id !== 'string' || !v.id.length || v.id.length > 200 || ids.has(v.id) || !['aisle','service'].includes(v.kind)
      || !Array.isArray(v.sourceIds) || !v.sourceIds.length || v.sourceIds.length > 1024 || !v.sourceIds.every(id => typeof id === 'string' && id.length > 0 && id.length <= 200)
      || !vector(v.center) || !vector(v.size) || v.size.some(n => n <= .05 || n > 1000) || !vector(v.capture)
      || !Number.isFinite(v.rotationYRad) || Math.abs(v.rotationYRad) > Math.PI * 2) throw new Error('Invalid native reflection volume');
    ids.add(v.id);
    const dx = v.capture[0]-v.center[0], dz = v.capture[2]-v.center[2], c = Math.cos(v.rotationYRad), s = Math.sin(v.rotationYRad);
    const local = [c*dx-s*dz, v.capture[1]-v.center[1], s*dx+c*dz];
    if (local.some((n,i) => Math.abs(n) >= v.size[i]/2)) throw new Error('Reflection capture must be inside its volume');
  }
  return structuredClone(data);
}
