import { releaseAssetNames, versionFromReleaseTag, type LatestRelease } from '../../../packages/core/src/index.ts';

const LATEST_RELEASE_API = 'https://api.github.com/repos/haanjack/AIDC-Studio/releases/latest';

export function createLatestReleaseLookup(token?: string, fetchRelease = fetch) {
  let expiresAt = 0;
  let cached: Promise<LatestRelease | null> | undefined;

  async function lookup(): Promise<LatestRelease | null> {
    try {
      const response = await fetchRelease(LATEST_RELEASE_API, {
        redirect: 'error', signal: AbortSignal.timeout(4000),
        headers: { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
      });
      if (!response.ok) return null;
      const { tag_name: tag, draft, prerelease, assets } = await response.json() as {
        tag_name: string; draft?: boolean; prerelease?: boolean; assets?: { name: string; state?: string }[];
      };
      const version = versionFromReleaseTag(tag);
      if (!version || draft || prerelease || !Array.isArray(assets)) return null;
      const packageNames = ['linux', 'win32'].flatMap(platform => (['desktop', 'server'] as const)
        .flatMap(edition => releaseAssetNames(version, { platform, arch: 'x64', edition })));
      return { tag, version, assets: packageNames.filter(name => assets.some(asset => asset?.name === name && asset.state === 'uploaded')) };
    } catch { return null; }
  }

  return () => {
    if (!cached || Date.now() >= expiresAt) {
      expiresAt = Date.now() + 60_000;
      cached = lookup();
    }
    return cached;
  };
}
