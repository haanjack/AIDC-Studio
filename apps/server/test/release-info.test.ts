import { expect, it, vi } from 'vitest';
import { releaseAssetNames } from '../../../packages/core/src/releaseInfo.ts';
import { createLatestReleaseLookup } from '../src/releaseInfo.ts';

it('matches published package names while filtering unrelated and incomplete uploads', async () => {
  const version = '0.1.7';
  const names = releaseAssetNames(version, { platform: 'win32', arch: 'x64', edition: 'desktop' });
  expect(names).toEqual(['aidc-studio-0.1.7-desktop-win64-setup.exe', 'aidc-studio-0.1.7-desktop-win64-portable.zip']);
  expect(releaseAssetNames(version, { platform: 'linux', arch: 'arm64', edition: 'server' })).toEqual([]);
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
