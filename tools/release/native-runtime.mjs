import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';

/** Explicit build-time input only; the resulting package has no dependency on a developer's path. */
export async function stageGodotRuntime(projectDir, source, platform) {
  if (!source) return { bundled: false };
  if (!['win32', 'linux'].includes(platform)) throw new Error('Unsupported native runtime platform');
  const binary = resolve(source), licenses = ['LICENSE.txt', 'COPYRIGHT.txt'];
  if (!(await stat(binary)).isFile()) throw new Error('Godot runtime must be a file');
  for (const name of licenses) if (!(await stat(join(dirname(binary), name))).isFile()) throw new Error(`Godot runtime needs ${name}`);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(binary)) hash.update(chunk);
  const sha256 = hash.digest('hex'), destination = join(projectDir, 'bin');
  await mkdir(destination, { recursive: true });
  const filename = platform === 'win32' ? 'godot.exe' : 'godot';
  await copyFile(binary, join(destination, filename));
  for (const name of licenses) await copyFile(join(dirname(binary), name), join(destination, name));
  const manifest = { schema: 'aidc.native-runtime/1', engine: 'Godot', platform, binary: `bin/${filename}`, sourceFile: basename(binary), sha256, licenses: licenses.map(name => `bin/${name}`) };
  await writeFile(join(projectDir, 'native-runtime.json'), JSON.stringify(manifest, null, 2));
  return { bundled: true, ...manifest };
}
