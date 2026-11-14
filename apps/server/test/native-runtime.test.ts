import { expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const { stageGodotRuntime } = await import(new URL('../../../tools/release/native-runtime.mjs', import.meta.url).href);

it('copies an explicitly selected native runtime with its hash and complete license files', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aidc-native-package-'));
  try {
    const source = join(root, 'download'); await mkdir(source);
    const bytes = Buffer.from('test executable payload'); await writeFile(join(source, 'Godot.exe'), bytes);
    await writeFile(join(source, 'LICENSE.txt'), 'test MIT notice'); await writeFile(join(source, 'COPYRIGHT.txt'), 'test dependency notices');
    const output = join(root, 'app', 'engines', 'godot');
    const manifest = await stageGodotRuntime(output, join(source, 'Godot.exe'), 'win32');
    expect(manifest).toMatchObject({ bundled: true, binary: 'bin/godot.exe', sha256: createHash('sha256').update(bytes).digest('hex'), platform: 'win32' });
    expect(await readFile(join(output, 'bin/godot.exe'))).toEqual(bytes);
    expect(await readFile(join(output, 'bin/COPYRIGHT.txt'), 'utf8')).toBe('test dependency notices');
    expect(JSON.parse(await readFile(join(output, 'native-runtime.json'), 'utf8')).sourceFile).toBe('Godot.exe');
    expect(JSON.stringify(manifest)).not.toContain(source);
  } finally { await rm(root, { recursive: true, force: true }); }
});

it('refuses an incomplete runtime distribution and leaves server-only packages optional', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aidc-native-notices-'));
  try {
    expect(await stageGodotRuntime(root, undefined, 'win32')).toEqual({ bundled: false });
    const source = join(root, 'Godot.exe'); await writeFile(source, 'test');
    await expect(stageGodotRuntime(join(root, 'app'), source, 'win32')).rejects.toThrow();
  } finally { await rm(root, { recursive: true, force: true }); }
});
