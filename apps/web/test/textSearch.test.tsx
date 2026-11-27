import { describe, expect, it } from 'vitest';
import { createTextSearch } from '../src/app/textSearch.ts';

describe('catalog and deliverable search', () => {
  it('matches model separators and terms across fields in either order', () => {
    const fields = ['GB300 NVL72', 'NVIDIA', 'GPU 랙'];
    expect(createTextSearch('  GB-300 NVIDIA 랙 ').matches(...fields)).toBe(true);
    expect(createTextSearch('랙, ｎｖｉｄｉａ gb_300').matches(...fields)).toBe(true);
    expect(createTextSearch('GB300 AMD').matches(...fields)).toBe(false);
  });

  it('matches the requested format and composes decomposed Hangul', () => {
    const search = createTextSearch(`${'케이블'.normalize('NFD')} CSV`);
    expect(search.matches('케이블 스케줄', 'cable-schedule.csv')).toBe(true);
    expect(search.matches('케이블 스케줄', 'cable-schedule.html')).toBe(false);
    expect(search.matches('랙 플랜', 'rack-plan.csv')).toBe(false);
  });

  it('keeps the full list available for empty queries', () => {
    const search = createTextSearch('  · . ');
    expect(search.active).toBe(false);
    expect(search.matches('랙 플랜', undefined)).toBe(true);
  });
});
