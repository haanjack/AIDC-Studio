// open-app (desktop app window): the Chromium lookup must only return existing binaries, and the URL
// opening must stay detached-friendly (no throw) in every mode. Spawn behaviour itself is covered by the
// installer smoke test, not by unit tests (it would open real windows).
import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { findChromiumApp } from '../src/open-app.ts';

describe('open-app: Chromium app-window lookup', () => {
  it('returns an existing browser path or null — never a path that does not exist', () => {
    const bin = findChromiumApp();
    expect(bin === null || existsSync(bin)).toBe(true);
  });

  it('prefers Chrome over Edge in the candidate order (both installed → Chrome wins)', () => {
    const bin = findChromiumApp();
    if (bin && process.platform === 'win32' && existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')) {
      expect(bin.replace(/\\/g, '/').toLowerCase()).toContain('chrome');
    }
  });
});
