import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { stageGodotRuntime } = await import(new URL('../../../tools/release/native-runtime.mjs', import.meta.url).href);

/** a minimal PE32+ image: what a file needs at its start to read as a Windows executable of `machine` (x86-64 by default) */
function pe(machine = 0x8664, subsystem = 2, magic = 0x20b) {
  const b = Buffer.alloc(0x200);
  b.write('MZ', 0);
  b.writeUInt32LE(0x80, 0x3c); // e_lfanew
  b.write('PE\0\0', 0x80);
  b.writeUInt16LE(machine, 0x80 + 4); // 0x8664 x86-64 · 0xaa64 ARM64 · 0x14c x86
  b.writeUInt16LE(1, 0x80 + 6);
  b.writeUInt16LE(magic, 0x80 + 24); // optional header: 0x20b PE32+ (64-bit) · 0x10b PE32 (32-bit)
  b.writeUInt16LE(subsystem, 0x80 + 24 + 68); // 2 Windows GUI · 3 Windows console
  return Buffer.concat([b, Buffer.from('godot payload')]);
}
/** a minimal ELF image: 64-bit little endian by default, of `machine` (0x3e x86-64) */
function elf(machine = 0x3e, cls = 2) {
  const b = Buffer.alloc(0x100);
  b.set([0x7f, 0x45, 0x4c, 0x46], 0);
  b[4] = cls; // 1 ELFCLASS32 · 2 ELFCLASS64
  b[5] = 1; // little endian
  b.writeUInt16LE(3, 16); // e_type: ET_DYN (a position-independent executable)
  b.writeUInt16LE(machine, 18);
  return Buffer.concat([b, Buffer.from('godot payload')]);
}

const sha = (algorithm: string, bytes: Buffer) => createHash(algorithm).update(bytes).digest('hex');

async function fixture(bytes: Buffer, name = 'Godot.exe') {
  const root = await mkdtemp(join(tmpdir(), 'aidc-native-package-'));
  const source = join(root, 'download');
  await mkdir(source);
  await writeFile(join(source, name), bytes);
  await writeFile(join(source, 'LICENSE.txt'), 'test MIT notice');
  await writeFile(join(source, 'COPYRIGHT.txt'), 'test dependency notices');
  return { root, source, binary: join(source, name), output: join(root, 'app', 'engines', 'godot') };
}

it('copies an explicitly selected Windows runtime with its hashes and complete license files', async () => {
  const bytes = pe();
  const { root, binary, output } = await fixture(bytes);
  try {
    const manifest = await stageGodotRuntime(output, binary, 'win32');
    expect(manifest).toMatchObject({ bundled: true, binary: 'bin/godot.exe', sha256: sha('sha256', bytes), sha512: sha('sha512', bytes), platform: 'win32', integrity: 'unverified' });
    expect(await readFile(join(output, 'bin/godot.exe'))).toEqual(bytes);
    expect(await readFile(join(output, 'bin/COPYRIGHT.txt'), 'utf8')).toBe('test dependency notices');
    expect(JSON.parse(await readFile(join(output, 'native-runtime.json'), 'utf8')).sourceFile).toBe('Godot.exe');
    expect(JSON.stringify(manifest)).not.toContain(root);
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('… and a Linux one, of the Linux executable', async () => {
  const bytes = elf();
  const { root, binary, output } = await fixture(bytes, 'Godot_v4.7.2-stable_linux.x86_64');
  try {
    const manifest = await stageGodotRuntime(output, binary, 'linux');
    expect(manifest).toMatchObject({ bundled: true, binary: 'bin/godot', platform: 'linux', sha256: sha('sha256', bytes) });
    expect((await readdir(join(output, 'bin'))).sort()).toEqual(['COPYRIGHT.txt', 'LICENSE.txt', 'godot']);
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('refuses a file that is not an executable of the platform — the build fails instead of shipping a broken native view', async () => {
  const cases: [string, Buffer, 'win32' | 'linux', RegExp][] = [
    ['the Linux executable given for Windows', elf(), 'win32', /not a Windows x64 executable/],
    ['the Windows executable given for Linux', pe(), 'linux', /not a Linux x86-64 executable/],
    ['an ARM64 Windows build', pe(0xaa64), 'win32', /ARM64|not a Windows x64 executable/],
    ['a 32-bit Windows build', pe(0x14c), 'win32', /x86 \(32-bit\)/],
    ['a 32-bit PE image that claims the x86-64 machine', pe(0x8664, 2, 0x10b), 'win32', /32-bit PE/],
    ['an ARM64 Linux build', elf(0xb7), 'linux', /ARM64|not a Linux x86-64 executable/],
    ['a 32-bit Linux build', elf(0x03, 1), 'linux', /32-bit|not a Linux x86-64 executable/],
    ['a text file', Buffer.from('test executable payload'), 'win32', /not a Windows x64 executable/],
    ['an empty file', Buffer.alloc(0), 'linux', /not a Linux x86-64 executable/],
  ];
  for (const [label, bytes, platform, message] of cases) {
    const { root, binary, output } = await fixture(bytes);
    try {
      await expect(stageGodotRuntime(output, binary, platform), label).rejects.toThrow(message);
      // nothing was staged
      await expect(readFile(join(output, 'native-runtime.json')), label).rejects.toThrow();
    } finally { await rm(root, { recursive: true, force: true }); }
  }
});

it("refuses Godot's Windows console launcher: it only starts the real executable, which would then be missing", async () => {
  const { root, binary, output } = await fixture(pe(0x8664, 3), 'Godot_v4.7.2-stable_win64_console.exe');
  try {
    await expect(stageGodotRuntime(output, binary, 'win32')).rejects.toThrow(/console launcher|win64\.exe/);
    await expect(readFile(join(output, 'native-runtime.json'))).rejects.toThrow();
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('checks the binary against the publisher’s checksum when one is given, and says so either way', async () => {
  const bytes = pe();
  const good = await fixture(bytes);
  try {
    // the value from the Godot release's SHA512-SUMS.txt
    const manifest = await stageGodotRuntime(good.output, good.binary, 'win32', { sha512: sha('sha512', bytes) });
    expect(manifest).toMatchObject({ bundled: true, integrity: 'sha512' });
    expect(JSON.parse(await readFile(join(good.output, 'native-runtime.json'), 'utf8')).integrity).toBe('sha512');
    // … or a SHA-256
    const bySha256 = await stageGodotRuntime(join(good.root, 'sha256'), good.binary, 'win32', { sha256: sha('sha256', bytes) });
    expect(bySha256.integrity).toBe('sha256');
    // both: each is checked, and the manifest names the publisher's
    const both = await stageGodotRuntime(join(good.root, 'both'), good.binary, 'win32', { sha512: sha('sha512', bytes), sha256: sha('sha256', bytes) });
    expect(both.integrity).toBe('sha512');
    // … written in upper case, as some checksum lists are
    const upper = await stageGodotRuntime(join(good.root, 'upper'), good.binary, 'win32', { sha512: sha('sha512', bytes).toUpperCase() });
    expect(upper.integrity).toBe('sha512');
  } finally { await rm(good.root, { recursive: true, force: true }); }
  // a binary that is not the one the checksum was published for stops the build
  for (const expected of [{ sha512: 'f'.repeat(128) }, { sha256: '0'.repeat(64) }, { sha512: sha('sha512', pe(0xaa64)) }, { sha512: sha('sha512', bytes), sha256: '0'.repeat(64) }]) {
    const other = await fixture(bytes);
    try {
      await expect(stageGodotRuntime(other.output, other.binary, 'win32', expected)).rejects.toThrow(/does not match/);
      await expect(readFile(join(other.output, 'native-runtime.json'))).rejects.toThrow();
    } finally { await rm(other.root, { recursive: true, force: true }); }
  }
  // a fingerprint that is not a fingerprint is refused before anything is read
  const odd = await fixture(bytes);
  try {
    await expect(stageGodotRuntime(odd.output, odd.binary, 'win32', { sha512: 'not a digest' })).rejects.toThrow(/AIDC_GODOT_SHA/);
  } finally { await rm(odd.root, { recursive: true, force: true }); }
});

it('refuses an incomplete runtime distribution and leaves server-only packages optional', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aidc-native-notices-'));
  try {
    expect(await stageGodotRuntime(root, undefined, 'win32')).toEqual({ bundled: false });
    const source = join(root, 'Godot.exe'); await writeFile(source, 'test');
    await expect(stageGodotRuntime(join(root, 'app'), source, 'win32')).rejects.toThrow();
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('the release build hands the checksums it is given to the staging, and names the unchecked case', async () => {
  const { readFile } = await import('node:fs/promises');
  const build = await readFile(new URL('../../../tools/release/build-release.mjs', import.meta.url), 'utf8');
  // AIDC_GODOT_SHA512_WIN / LINUX and AIDC_GODOT_SHA256_WIN / LINUX reach stageGodotRuntime as its `expected`
  const staging = build.split('\n').find((line) => line.includes('await stageGodotRuntime(')) ?? '';
  expect(staging).toContain('expected');
  expect(build).toMatch(/AIDC_GODOT_SHA512_\$\{host\}/);
  expect(build).toMatch(/AIDC_GODOT_SHA256_\$\{host\}/);
  // … and a bundled runtime whose checksum was not given is said to be unchecked — on that branch, not merely somewhere
  expect(build).toMatch(/else if \(native\.integrity === 'unverified'\) log\(`[^`]*NOT checked against the publisher's checksum[^`]*`\)/);
  expect(build).toMatch(/else log\(`[^`]*matches the given \$\{native\.integrity\}`\)/);
  expect(build).toMatch(/AIDC_GODOT_BUNDLE_\$\{host\}/);
});
