import { expect, it, vi } from 'vitest';
import { releaseAssetNames } from '../../../packages/core/src/releaseInfo.ts';
import { createLatestReleaseLookup } from '../src/releaseInfo.ts';

it('matches published package names while filtering unrelated and incomplete uploads', async () => {
  const version = '0.1.7';
  const names = releaseAssetNames(version, { platform: 'win32', arch: 'x64', edition: 'desktop' });
  expect(names).toEqual(['aidc-studio-0.1.7-desktop-win64-setup.exe', 'aidc-studio-0.1.7-desktop-win64-portable.zip']);
  expect(releaseAssetNames(version, { platform: 'linux', arch: 'arm64', edition: 'source' })).toEqual([]);
  const fetcher = vi.fn(async (_url: string | URL | Request, _options?: RequestInit) => Response.json({
    tag_name: 'v0.1.7-r2', assets: [{ name: names[0], state: 'uploaded' }, { name: names[1], state: 'new' }, { name: 'tool.exe', state: 'uploaded' }],
  }));
  const load = createLatestReleaseLookup('test-token', fetcher);
  expect(await load()).toEqual({ tag: 'v0.1.7-r2', version, assets: [names[0]] });
  expect(await load()).not.toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(fetcher).toHaveBeenCalledWith('https://api.github.com/repos/haanjack/AIDC-Studio/releases/latest', expect.objectContaining({
    redirect: 'error', headers: expect.objectContaining({ authorization: 'Bearer test-token' }),
  }));
});

it('returns the browser sign-in fallback when private release metadata is unavailable', async () => {
  expect(await createLatestReleaseLookup(undefined, async () => new Response(null, { status: 404 }))()).toBeNull();
});

it('finds both macOS desktop architectures and ignores obsolete server downloads', async () => {
  const version = '0.1.17';
  const intel = 'aidc-studio-0.1.17-desktop-macos-x64.zip';
  const appleSilicon = 'aidc-studio-0.1.17-desktop-macos-arm64.zip';
  const server = 'aidc-studio-0.1.17-server-macos.tar.gz';
  expect(releaseAssetNames(version, { platform: 'darwin', arch: 'x64', edition: 'desktop' })).toEqual([intel]);
  expect(releaseAssetNames(version, { platform: 'darwin', arch: 'arm64', edition: 'desktop' })).toEqual([appleSilicon]);
  for (const arch of ['x64', 'arm64']) {
    expect(releaseAssetNames(version, { platform: 'darwin', arch, edition: 'source' })).toEqual([arch === 'arm64' ? appleSilicon : intel]);
  }
  const load = createLatestReleaseLookup(undefined, async () => Response.json({
    tag_name: `v${version}`,
    assets: [intel, appleSilicon, server].map(name => ({ name, state: 'uploaded' })),
  }));
  const release = await load();
  expect(release?.assets.sort()).toEqual([intel, appleSilicon].sort());
});
