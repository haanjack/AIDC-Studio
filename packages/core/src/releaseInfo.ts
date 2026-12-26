export const RELEASES_URL = 'https://github.com/haanjack/AIDC-Studio/releases';

export interface ReleaseRuntime {
  platform: string;
  arch: string;
  edition: 'desktop' | 'source';
}

export interface LatestRelease {
  tag: string;
  version: string;
  assets: string[];
}

export function versionFromReleaseTag(tag: unknown): string | undefined {
  return typeof tag === 'string' ? /^v(\d+\.\d+\.\d+)(?:-r\d+)?$/.exec(tag)?.[1] : undefined;
}

export function releaseAssetNames(version: string, runtime: ReleaseRuntime): string[] {
  if (!/^\d+\.\d+\.\d+$/.test(version)) return [];
  const name = `aidc-studio-${version}`;
  if (runtime.platform === 'darwin') {
    if (runtime.arch !== 'x64' && runtime.arch !== 'arm64') return [];
    return [`${name}-desktop-macos-${runtime.arch}.zip`];
  }
  if (runtime.arch !== 'x64') return [];
  if (runtime.platform === 'linux') return [`${name}-desktop-linux64.tar.gz`];
  if (runtime.platform !== 'win32') return [];
  return [`${name}-desktop-win64-setup.exe`, `${name}-desktop-win64-portable.zip`];
}
