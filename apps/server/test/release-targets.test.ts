import {spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {describe, expect, it} from 'vitest';

const script = resolve(import.meta.dirname, '../../../tools/release/build-release.mjs');
const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], {encoding: 'utf8'});
const plan = (...args: string[]) => {
  const result = run(...args, '--dry-run');
  expect(result.status, result.stderr).toBe(0);
  return JSON.parse(result.stdout);
};

describe('release target selection', () => {
  it('builds both editions for both platforms by default', () => {
    expect(plan()).toMatchObject({platforms: ['win', 'linux'], editions: ['server', 'desktop']});
  });
  it('includes the Windows desktop ZIP when Windows is selected', () => {
    expect(plan('--platform', 'win')).toMatchObject({platforms: ['win'], editions: ['server', 'desktop']});
  });
  it('can build only a Linux desktop without producing Windows artifacts', () => {
    expect(plan('--platform', 'linux', '--edition', 'desktop')).toMatchObject({platforms: ['linux'], editions: ['desktop']});
  });
  it.each(['win', 'linux'])('preserves the legacy --only %s server command', platform => {
    expect(plan('--only', platform)).toMatchObject({platforms: [platform], editions: ['server']});
  });
  it('preserves the legacy desktop command', () => {
    expect(plan('--only', 'desktop')).toMatchObject({platforms: ['win', 'linux'], editions: ['desktop']});
  });
  it.each([
    ['--platform'], ['--platform', 'mac'], ['--edition', 'mobile'], ['--only', 'unknown'],
    ['--platform', 'win', '--platform', 'linux'], ['--only', 'win', '--edition', 'desktop'], ['--unknown'],
    ['--platform', '--skip-build'], ['--platform', 'linux', '--require-installers'],
  ])('rejects invalid options before packaging: %j', (...args) => {
    const result = run(...args, '--dry-run');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('[release]');
    expect(result.stdout).not.toContain('server precompiled');
  });
});
