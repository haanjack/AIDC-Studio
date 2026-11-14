import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { decodeNativeField, encodeNativeField, verifyNativeField, type NativeFieldData, type NativeFieldIdentity } from '@aidc/core';

function fixture() {
  const grid = { nx: 3, ny: 2, nz: 2, cellSize: .5, origin: { x: 0, y: 0, z: -.6 } }, n = 12;
  const data: NativeFieldData = { grid, temperature: Float32Array.from({ length: n }, (_, i) => 20 + i / 7), velocity: Float32Array.from({ length: n * 3 }, (_, i) => i / 11 - 1), solid: new Uint8Array(n), blockedFaces: { x: new Uint8Array(16), y: new Uint8Array(18), z: new Uint8Array(18) } };
  data.solid[2] = 1; data.blockedFaces.x[7] = 1; data.blockedFaces.x[8] = 2;
  const inputsJSON = JSON.stringify({ schema: 'aidc.thermal-experiment/1', solverVersion: 'cfd-lite/test', project: { id: 'p', halls: [{ id: 'h' }] }, options: { hallId: 'h' } });
  const identity: NativeFieldIdentity = { sceneSha256: 'a'.repeat(64), projectId: 'p', hallId: 'h', solverVersion: 'cfd-lite/test', inputsJSON, inputSha256: createHash('sha256').update(inputsJSON).digest('hex'), caseKind: 'baseline', converged: true, step: 100, residual: .001 };
  return { data, identity };
}

it('round trips exact float32 values and all solid/MAC masks with no dependence on the source buffer', () => {
  const { data, identity } = fixture();
  const packet = encodeNativeField(data, identity), { header, data: actual } = decodeNativeField(new Uint8Array(packet));
  expect(header).toMatchObject(identity); expect(actual).toEqual(data);
  new Uint8Array(packet).fill(0);
  expect(actual.temperature).toEqual(data.temperature); expect(actual.blockedFaces.x[7]).toBe(1);
});

it('rejects non-finite fields, invalid flags, missing thin-wall masks and array/grid mismatches', () => {
  const { data, identity } = fixture();
  for (const changed of [
    { ...data, velocity: new Float32Array(3) },
    { ...data, solid: Uint8Array.from([2, ...data.solid.subarray(1)]) },
    { ...data, temperature: Float32Array.from([NaN, ...data.temperature.subarray(1)]) },
    { ...data, blockedFaces: undefined } as unknown as NativeFieldData,
    { ...data, grid: { ...data.grid, nx: 0 } },
  ]) expect(() => encodeNativeField(changed, identity)).toThrow();
});

it('rejects wrong input identity, non-solver provenance and corrupted container lengths', () => {
  const { data, identity } = fixture();
  expect(() => encodeNativeField(data, { ...identity, hallId: 'other' })).toThrow(/identity mismatch/);
  expect(() => encodeNativeField(data, { ...identity, solverVersion: 'synthetic/arrows' })).toThrow();
  const packet = new Uint8Array(encodeNativeField(data, identity));
  expect(() => decodeNativeField(packet.subarray(0, packet.length - 1))).toThrow();
  new DataView(packet.buffer).setUint32(12, 0xffffffff, true);
  expect(() => decodeNativeField(packet)).toThrow();
});

it('verifies complete byte, source scene and exact canonical-input hashes before activation', async () => {
  const { data, identity } = fixture(), bytes = new Uint8Array(encodeNativeField(data, identity));
  const hash = (value: Uint8Array) => createHash('sha256').update(value).digest('hex');
  expect((await verifyNativeField(bytes, hash(bytes), identity.sceneSha256)).data).toEqual(data);
  await expect(verifyNativeField(bytes, '0'.repeat(64), identity.sceneSha256)).rejects.toThrow(/SHA256/);
  await expect(verifyNativeField(bytes, hash(bytes), 'b'.repeat(64))).rejects.toThrow(/another scene/);
  const incorrect = new Uint8Array(encodeNativeField(data, { ...identity, inputSha256: '0'.repeat(64) }));
  await expect(verifyNativeField(incorrect, hash(incorrect), identity.sceneSha256)).rejects.toThrow(/input SHA256/);
});
