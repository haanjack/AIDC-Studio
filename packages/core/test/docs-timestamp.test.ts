// The design document and the deployment files print the instant they were generated at (analysis.generatedAt, or the project's
// updatedAt), as "2026-12-13 14:56:28". That instant is UTC — it comes from toISOString() — and nothing said so: a reader in
// Seoul took it for local time, nine hours off.
import { describe, expect, it } from 'vitest';
import { analyzeProject, buildDeployBundle, createNvidiaReferenceProject, docTimestamp, generateDesignDocument, renderDesignDocumentHtml, type ProjectAnalysis } from '../src/index.ts';

const AT = '2026-12-13T14:56:28.123Z';
const STAMP = '2026-12-13 14:56:28';

describe('document timestamps', () => {
  it('docTimestamp states the zone the timestamp itself states, and no other', () => {
    expect(docTimestamp(AT)).toBe(`${STAMP} UTC`);
    expect(docTimestamp('2026-12-13T14:56:28Z')).toBe(`${STAMP} UTC`);
    expect(docTimestamp('2026-12-13T14:56:28+00:00')).toBe(`${STAMP} UTC`);
    // an instant given in another zone keeps its offset
    expect(docTimestamp('2026-12-13T23:56:28+09:00')).toBe('2026-12-13 23:56:28 +09:00');
    // … and one without a zone is printed without claiming one
    expect(docTimestamp('2026-12-13T14:56:28')).toBe(STAMP);
    expect(docTimestamp('')).toBe('');
    expect(docTimestamp(undefined)).toBe('');
  });

  it('the design document marks its generation time as UTC, in both languages and both formats', () => {
    const project = createNvidiaReferenceProject({ pods: 1 }).project;
    const analysis: ProjectAnalysis = { ...analyzeProject(project), generatedAt: AT };
    const en = generateDesignDocument(project, analysis);
    const ko = generateDesignDocument(project, analysis, { locale: 'ko' });
    expect(en).toContain(`| Generated | ${STAMP} UTC |`);
    expect(ko).toContain(`| 생성 시각 | ${STAMP} UTC |`);
    for (const locale of ['en', 'ko'] as const) {
      const html = renderDesignDocumentHtml(project, analysis, { locale });
      expect(html).toContain(`${STAMP} UTC`);
      expect(html).not.toMatch(new RegExp(`${STAMP}(?! UTC)`));
    }
  });

  it('every file of the deployment bundle marks the generation time as UTC', () => {
    const project = createNvidiaReferenceProject({ pods: 1 }).project;
    const analysis: ProjectAnalysis = { ...analyzeProject(project), generatedAt: AT };
    for (const locale of ['en', 'ko'] as const) {
      const files = buildDeployBundle(project, analysis, { locale });
      const stamped = files.filter((file) => typeof file.content === 'string' && file.content.includes(STAMP));
      expect(stamped.length, locale).toBeGreaterThan(3);
      for (const file of stamped) {
        // every occurrence carries the zone right after it
        expect(file.content, `${locale} ${file.path}`).not.toMatch(new RegExp(`${STAMP}(?! UTC)`));
      }
    }
  });
});
