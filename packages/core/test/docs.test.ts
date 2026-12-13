import { describe, expect, it } from 'vitest';
import { DOC_CHAPTERS, analyzeProject, createNvidiaReferenceProject, docStrings, findCatalogItem, generateDesignDocument, type ProjectAnalysis } from '../src/index.ts';

const project = createNvidiaReferenceProject().project;
const a: ProjectAnalysis = analyzeProject(project);

describe('design document — locale-aware generator', () => {
  it('keeps the money aggregates in millions, with their dollar sign', () => {
    const S = docStrings('en');
    for (const label of [S.bom.capex, S.bom.opex, S.bom.perMw]) {
      const row = en.split('\n').find((l) => l.startsWith(`| ${label} |`));
      expect(row, label).toMatch(/^\| [^|]+ \| \$[\d,.]+M \|$/);
    }
  });

  it('states every BOM line total in dollars, so that unit price × quantity reconciles with it', () => {
    // the BOM detail table, in the order of the analysis (the same item names appear in other tables)
    const start = en.indexOf(`### ${docStrings('en').bom.detailTitle}`);
    const section = en.slice(start, en.indexOf('\n### ', start + 1));
    // the first block after the heading is the table itself
    const rows = section.split('\n\n')[1].split('\n').filter((l) => l.startsWith('| ') && l.endsWith(' |')).slice(2);
    expect(a.cost.bom.length).toBeGreaterThan(10);
    expect(rows).toHaveLength(a.cost.bom.length);
    for (const [index, line] of a.cost.bom.entries()) {
      const row = rows[index];
      expect(row).toContain(`| ${line.description.replace(/\|/g, '\\|')} |`);
      // columns: domain · item · qty · unit · unit price · total · lead time · source
      const cells = row.split('|').slice(1, -1).map((c) => c.trim());
      const amount = (text: string) => Number(text.replace(/[$,]/g, ''));
      // dollars — a line below $50,000 used to print as "$0.0M"
      expect(cells[5], line.description).toMatch(/^\$[\d,]+$/);
      expect(amount(cells[5])).toBeCloseTo(line.totalUSD, 0);
      // … and unit price × quantity is the total to the precision each is shown with (a cent when it is not a whole number)
      const shownUnit = Number.isInteger(line.unitUSD) ? 1 : 0.01, shownQty = Number.isInteger(line.qty) ? 1 : 0.01;
      expect(Math.abs(amount(cells[4]) * amount(cells[2]) - line.totalUSD)).toBeLessThanOrEqual(line.qty * shownUnit / 2 + line.unitUSD * shownQty / 2 + 0.5);
    }
  });

  const en = generateDesignDocument(project, a, { thermal: { maxInletC: 26.8, rciHi: 100, rti: 95 } });
  const ko = generateDesignDocument(project, a, { locale: 'ko', thermal: { maxInletC: 26.8, rciHi: 100, rti: 95 } });

  it('defaults to English and renders all 11 chapters in reference-design order', () => {
    const S = docStrings('en');
    expect(en.startsWith('# ')).toBe(true);
    expect(en).toContain('— Technical Design Document');
    let last = -1;
    for (const ch of DOC_CHAPTERS) {
      const idx = en.indexOf(`## ${S.chapters[ch]}`);
      expect(idx, S.chapters[ch]).toBeGreaterThan(last);
      last = idx;
    }
    expect(en).toContain('## 1. Overview, challenges & goals');
    expect(en).toContain('## 11. Assumptions & data sources');
    expect(en).toContain('| Metric | Value |');
    // chapter headings are English even though project-authored text (description, notes, issues) may be Korean
    expect(en.split('\n').filter((l) => l.startsWith('## ')).join('')).not.toMatch(/[가-힣]/);
  });

  it('renders Korean when locale = ko (or project.locale = ko) with every chapter', () => {
    const S = docStrings('ko');
    for (const ch of DOC_CHAPTERS) expect(ko, S.chapters[ch]).toContain(`## ${S.chapters[ch]}`);
    expect(ko).toContain('기류·열 시뮬레이션 결과');
    const viaProject = generateDesignDocument({ ...project, locale: 'ko' }, a);
    expect(viaProject).toContain('## 1. 개요·과제·목표');
    const viaOptOverride = generateDesignDocument({ ...project, locale: 'ko' }, a, { locale: 'en' });
    expect(viaOptOverride).toContain('## 1. Overview, challenges & goals');
  });

  it('keeps every v0.1 section: mermaid one-line, topology, gantt, BOM detail, notes, issues, sources', () => {
    for (const doc of [en, ko]) {
      expect(doc).toContain('flowchart TB');
      expect(doc).toContain('flowchart BT');
      expect(doc).toContain('gantt');
      expect(doc).toContain(project.notes[0].title);
      expect(doc).toContain(project.name);
      expect(doc).toContain(a.summary.readyForService);
      expect(doc).toContain(project.site.utility[0].name);
      for (const l of a.cost.bom.slice(0, 5)) expect(doc).toContain(l.description);
      for (const w of project.workloads) expect(doc).toContain(w.name);
      for (const m of a.schedule.milestones) expect(doc).toContain(m.name);
    }
    const noBom = generateDesignDocument(project, a, { includeBom: false });
    expect(noBom).not.toContain('### 9.2 BOM detail');
    expect(en).toContain('### 9.2 BOM detail');
  });

  it('formats numbers per locale and explains oversubscription with the 1:1 / 3:1 examples', () => {
    expect(en).toContain('6,912');
    expect(ko).toContain('6,912');
    expect(en).toContain('32 server / 32 spine ports is 1:1');
    expect(ko).toContain('1:3 blocking');
    expect(en).toContain(`scale-out ${project.network.scaleOut.oversubscription}:1`);
  });

  it('is deterministic for the same inputs', () => {
    expect(generateDesignDocument(project, a)).toBe(generateDesignDocument(project, a));
    expect(generateDesignDocument(project, a, { locale: 'ko' })).toBe(generateDesignDocument(project, a, { locale: 'ko' }));
  });
});

describe('design document — what a table leaves out, and what a count counts', () => {
  it('says when the per-pod table lists only the first pods', () => {
    const wide = createNvidiaReferenceProject({ pods: 48 }).project;
    const analysis = analyzeProject(wide);
    expect(analysis.cooling.perPod?.length ?? 0).toBeGreaterThan(30);
    // the document used to list the first 30 pods and say nothing about the other 18
    // … as a paragraph of its own: a line right under the last row would be read as one more row of the table
    expect(generateDesignDocument(wide, analysis)).toMatch(/\| pod-30 \|[^\n]*\n\nThe table lists the first 30 of 48 pods\./);
    expect(generateDesignDocument(wide, analysis, { locale: 'ko' })).toMatch(/\n\n표에는 전체 48개 포드 중 처음 30개가 나열됩니다\./);
    // … while a project whose pods all fit gets no such line
    const small = createNvidiaReferenceProject({ pods: 1 }).project;
    expect(generateDesignDocument(small, analyzeProject(small))).not.toContain('The table lists the first');
    expect(generateDesignDocument(small, analyzeProject(small), { locale: 'ko' })).not.toContain('처음 30개');
  });

  it('counts management racks and OOB network racks separately', () => {
    const p = createNvidiaReferenceProject({ pods: 1 }).project;
    const category = (catalogId: string) => findCatalogItem(catalogId)?.category;
    const management = p.equipment.filter((e) => category(e.catalogId) === 'mgmt-rack').length;
    const oobNetwork = p.equipment.filter((e) => e.networkRole === 'oob' && category(e.catalogId) !== 'mgmt-rack').length;
    expect(management).toBe(2);
    expect(oobNetwork).toBe(1);
    const analysis = analyzeProject(p);
    // "Management racks placed: 3" contradicted the equipment table of the same document (2 management racks, 1 network rack)
    const en = generateDesignDocument(p, analysis);
    expect(en).toContain(`Management racks placed: ${management}.`);
    expect(en).toContain(`OOB network racks: ${oobNetwork}.`);
    expect(en).not.toContain(`Management racks placed: ${management + oobNetwork}.`);
    const ko = generateDesignDocument(p, analysis, { locale: 'ko' });
    expect(ko).toContain(`배치된 관리 랙: ${management}.`);
    expect(ko).toContain(`OOB 네트워크 랙: ${oobNetwork}대.`);
    expect(ko).not.toContain(`배치된 관리 랙: ${management + oobNetwork}.`);
  });
});
