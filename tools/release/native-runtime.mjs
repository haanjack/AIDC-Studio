import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, open, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

/** How much of a file is read to tell what kind of executable it is: the headers lie within the first bytes. */
const HEADER_BYTES = 64 * 1024;
const PE_MACHINE = { 0x8664: 'x86-64', 0xaa64: 'ARM64', 0x14c: 'x86 (32-bit)' };
const ELF_MACHINE = { 0x3e: 'x86-64', 0xb7: 'ARM64' };
/** the two digests a publisher checksum can be given as, and the environment variables of the release build that carry them */
const DIGEST = {
  sha256: { hex: /^[a-f0-9]{64}$/i, length: 64, variable: 'AIDC_GODOT_SHA256_WIN / AIDC_GODOT_SHA256_LINUX' },
  sha512: { hex: /^[a-f0-9]{128}$/i, length: 128, variable: 'AIDC_GODOT_SHA512_WIN / AIDC_GODOT_SHA512_LINUX' },
};
/** the first `n` bytes of a file */
async function head(file, n) {
  const handle = await open(file, 'r');
  try {
    const buffer = Buffer.alloc(n);
    const { bytesRead } = await handle.read(buffer, 0, n, 0);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

/**
 * Why `bytes` cannot be the engine executable of `platform`: null when it can.
 *
 * A release build takes whatever file AIDC_GODOT_BUNDLE_WIN / LINUX names, and ships it to every desktop user. The file was
 * never looked at: the other platform's build, an ARM64 or 32-bit build, a truncated download, or Godot's Windows console
 * launcher (a small program that only starts the real executable, which would then be missing) were staged as the engine, and
 * the native view failed on every installation. These are the headers of a PE32+ x86-64 Windows GUI image and of an ELF64
 * x86-64 Linux image — what Godot publishes as `Godot_v<version>-stable_win64.exe` and `…_linux.x86_64`.
 */
export function executableProblem(bytes, platform) {
  if (platform === 'win32') {
    if (bytes.length < 0x40 || bytes.toString('latin1', 0, 2) !== 'MZ') return 'not a Windows x64 executable (no MZ header)';
    const peOffset = bytes.readUInt32LE(0x3c);
    if (peOffset < 0x40 || peOffset + 24 + 70 > bytes.length || bytes.readUInt32LE(peOffset) !== 0x00004550) return 'not a Windows x64 executable (no PE signature)';
    const machine = bytes.readUInt16LE(peOffset + 4);
    if (machine !== 0x8664) return `a ${PE_MACHINE[machine] ?? `machine 0x${machine.toString(16)}`} Windows build, not an x64 one`;
    if (bytes.readUInt16LE(peOffset + 24) !== 0x20b) return 'a 32-bit PE Windows build, not a PE32+ (x64) one';
    const subsystem = bytes.readUInt16LE(peOffset + 24 + 68);
    if (subsystem === 3) return "Godot's console launcher (a console program that only starts the real executable, which would then be missing): give the win64.exe itself, not the _console.exe";
    if (subsystem !== 2) return `not a Windows GUI executable (subsystem ${subsystem})`;
    return null;
  }
  if (platform === 'linux') {
    if (bytes.length < 0x40 || bytes.readUInt32BE(0) !== 0x7f454c46) return 'not a Linux x86-64 executable (no ELF header)';
    if (bytes[4] !== 2) return 'a 32-bit ELF Linux build, not a 64-bit one';
    if (bytes[5] !== 1) return 'a big-endian ELF Linux build, not a little-endian one';
    const machine = bytes.readUInt16LE(18);
    if (machine !== 0x3e) return `a ${ELF_MACHINE[machine] ?? `machine 0x${machine.toString(16)}`} Linux build, not an x86-64 one`;
    return null;
  }
  return `not a platform with an engine executable (${platform})`;
}

/**
 * Copy the engine executable `source` (an explicit build-time input; the resulting package has no dependency on a developer's
 * path) and Godot's `LICENSE.txt` / `COPYRIGHT.txt` beside it into `projectDir`, and write `native-runtime.json`.
 *
 * The file has to be an executable of `platform` (see executableProblem). `expected` holds the checksum the publisher lists
 * for the file — `sha512` from the Godot release's SHA512-SUMS.txt, and/or `sha256`: when given, a file that does not match
 * stops the build. Nothing is copied unless every check passes. The manifest records both digests and `integrity`: the
 * algorithm the file was checked against, or 'unverified' when none was given.
 */
export async function stageGodotRuntime(projectDir, source, platform, expected = {}) {
  if (!source) return { bundled: false };
  if (!['win32', 'linux'].includes(platform)) throw new Error('Unsupported native runtime platform');
  const binary = resolve(source), licenses = ['LICENSE.txt', 'COPYRIGHT.txt'];
  if (!(await stat(binary)).isFile()) throw new Error('Godot runtime must be a file');
  for (const name of licenses) if (!(await stat(join(dirname(binary), name))).isFile()) throw new Error(`Godot runtime needs ${name}`);
  for (const algorithm of ['sha256', 'sha512']) {
    const value = expected[algorithm];
    if (value !== undefined && (typeof value !== 'string' || !DIGEST[algorithm].hex.test(value))) {
      throw new Error(`The expected ${algorithm} of the Godot runtime (${DIGEST[algorithm].variable}) must be a ${DIGEST[algorithm].length}-character hex digest`);
    }
  }
  const problem = executableProblem(await head(binary, HEADER_BYTES), platform);
  if (problem) throw new Error(`${basename(binary)} cannot be the ${platform} engine: ${problem}`);
  const sha256 = createHash('sha256'), sha512 = createHash('sha512');
  for await (const chunk of createReadStream(binary)) { sha256.update(chunk); sha512.update(chunk); }
  const digest = { sha256: sha256.digest('hex'), sha512: sha512.digest('hex') };
  for (const algorithm of ['sha512', 'sha256']) {
    if (expected[algorithm] !== undefined && digest[algorithm] !== expected[algorithm].toLowerCase()) {
      throw new Error(`${basename(binary)} does not match the expected ${algorithm} of the Godot runtime (${digest[algorithm].slice(0, 16)}… found) — not the file the checksum was published for`);
    }
  }
  const integrity = expected.sha512 !== undefined ? 'sha512' : expected.sha256 !== undefined ? 'sha256' : 'unverified';
  const destination = join(projectDir, 'bin');
  await mkdir(destination, { recursive: true });
  const filename = platform === 'win32' ? 'godot.exe' : 'godot';
  await copyFile(binary, join(destination, filename));
  for (const name of licenses) await copyFile(join(dirname(binary), name), join(destination, name));
  const manifest = { schema: 'aidc.native-runtime/1', engine: 'Godot', platform, binary: `bin/${filename}`, sourceFile: basename(binary), sha256: digest.sha256, sha512: digest.sha512, integrity, licenses: licenses.map(name => `bin/${name}`) };
  await writeFile(join(projectDir, 'native-runtime.json'), JSON.stringify(manifest, null, 2));
  return { bundled: true, ...manifest };
}
