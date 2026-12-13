// The Korean design document printed identifiers as they are stored: the equipment table said "gpu-rack", "network-rack", the
// keep-out table "column", "door", "egress", the resiliency table "block-redundant", the BOM its units "ea", "lot", "m2", and
// the issues table their domains "network", "cooling". They are the app's own enumerations, and the app has Korean names for
// all of them — the same names the web interface uses. Catalog item names, hall names, pod ids and template ids are data and
// stay as they are.
import { describe, expect, it } from 'vitest';
import { analyzeProject, createGpuExampleProject, createNvidiaReferenceProject, docStrings, generateDesignDocument, type Project } from '../src/index.ts';

type Strings = ReturnType<typeof docStrings>;

/**
 * The cells of the column `header` in the tables whose whole header row is `headers`: two tables can share a column name
 * ("Domain" is a column of the BOM summary and of the issues table).
 */
function column(markdown: string, headers: readonly string[], header: string): string[] {
  const out: string[] = [];
  let current: string[] | null = null;
  for (const line of markdown.split('\n')) {
    if (!line.startsWith('|')) { current = null; continue; }
    const cells = line.split('|').slice(1, -1).map((c) => c.trim());
    if (cells.every((c) => /^-{3,}$/.test(c))) continue;
    if (current === null) { current = JSON.stringify(cells) === JSON.stringify(headers) ? cells : []; continue; }
    if (current.length) out.push(cells[current.indexOf(header)] ?? '');
  }
  return out;
}

const tables = {
  equipment: (S: Strings, project: Project) => [S.layout.equipment, S.layout.category, ...project.halls.map((x) => x.name)],
  keepouts: (S: Strings) => [S.site.hall, S.site.keepout, S.site.kind, S.site.sizePos],
  resilience: (S: Strings) => [S.resiliency.system, S.resiliency.redundancy, S.resiliency.units, S.resiliency.unitCap, S.resiliency.installed, S.resiliency.required],
  bomLines: (S: Strings) => [S.bom.domain, S.bom.item, S.bom.qty, S.bom.unit, S.bom.unitPrice, S.bom.total, S.bom.leadTime, S.bom.source],
  issues: (S: Strings) => [S.deploy.severity, S.deploy.domain, S.deploy.message, S.deploy.suggestion],
} as const;

/** [table, column, the group of names its cells must come from] — the columns whose cells are all names */
function namedColumns(S: Strings, project: Project): [readonly string[], string, keyof Strings['labels']][] {
  return [
    [tables.equipment(S, project), S.layout.category, 'category'],
    [tables.keepouts(S), S.site.kind, 'keepoutKind'],
    [tables.issues(S), S.deploy.domain, 'domain'],
  ];
}

const projects: [string, Project][] = [
  ['reference', createNvidiaReferenceProject({ pods: 48 }).project],
  ['mi355x', createGpuExampleProject('mi355x', 2048)],
  ['helios', createGpuExampleProject('helios-mi455x', 6912)],
];

const stored = ['gpu-rack', 'network-rack', 'mgmt-rack', 'cpu-rack', 'storage-rack', 'block-redundant', 'column', 'egress', 'm2'];

/** the members of each enumeration, as the model declares them (types.ts: BomLine, the issue domain, Keepout, Redundancy; the catalog categories) */
const MEMBERS = {
  category: ['gpu-rack', 'cpu-rack', 'storage-rack', 'network-rack', 'mgmt-rack', 'switch', 'nic', 'cdu', 'crah', 'fan-wall', 'rpp', 'busway-tapoff', 'ups', 'battery', 'transformer', 'generator', 'switchgear', 'chiller', 'dry-cooler', 'cooling-tower', 'other'],
  keepoutKind: ['column', 'door', 'egress', 'ramp', 'shaft', 'other'],
  domain: ['space', 'power', 'cooling', 'network', 'thermal', 'schedule', 'cost', 'workload', 'layout'],
  unit: ['ea', 'm', 'lot', 'h', 'm2'],
  redundancy: ['N', 'N+1', 'N+2', '2N', '2N+1', 'DR', 'block-redundant'],
} as const satisfies Record<keyof ReturnType<typeof docStrings>['labels'], readonly string[]>;
/** the members that are words rather than symbols: in Korean they need a Korean name */
const WORD = new Set(['column', 'door', 'other', 'lot', 'space', 'power', 'cooling', 'network', 'thermal', 'schedule', 'cost', 'workload', 'layout', 'ea', 'h']);

describe('design document — the names of the app\'s own enumerations', () => {
  it('every member of each enumeration has a name in both languages', () => {
    for (const locale of ['en', 'ko'] as const) {
      const S = docStrings(locale);
      for (const group of Object.keys(MEMBERS) as (keyof typeof MEMBERS)[]) {
        for (const id of MEMBERS[group]) {
          expect(S.labels[group][id], `${locale} ${group}.${id}`).toBeTypeOf('string');
          // a name of its own wherever the identifier is not a word or a symbol: gpu-rack, block-redundant, m2
          if (/-/.test(id) || id === 'm2') expect(S.labels[group][id], `${locale} ${group}.${id}`).not.toBe(id);
          // … and in Korean a word is Korean: column, lot, workload are identifiers the tables used to print as they were stored
          if (locale === 'ko' && (/-/.test(id) || WORD.has(id))) expect(S.labels[group][id], `${locale} ${group}.${id}`).toMatch(/[\uac00-\ud7af]/);
        }
      }
    }
  });

  it('Korean: the category, keep-out kind, issue domain, unit and redundancy columns are in Korean', () => {
    const S = docStrings('ko');
    const symbols = new Set([...Object.values(S.labels.unit), ...Object.values(S.labels.redundancy), 'A/B']);
    for (const [name, project] of projects) {
      const ko = generateDesignDocument(project, analyzeProject(project), { locale: 'ko' });
      for (const [headers, header, group] of namedColumns(S, project)) {
        const names = new Set(Object.values(S.labels[group]));
        // (a project without keep-outs has no rows in that table; the reference design has — see the next test)
        for (const cell of column(ko, headers, header)) expect(names.has(cell), `${name} ${header}: "${cell}"`).toBe(true);
      }
      // units and redundancy keep their letters and symbols (m, N+1, 2N, A/B); what is a word is Korean
      for (const [headers, header] of [[tables.bomLines(S), S.bom.unit], [tables.resilience(S), S.resiliency.redundancy]] as const) {
        for (const cell of column(ko, headers, header)) expect(symbols.has(cell), `${name} ${header}: "${cell}"`).toBe(true);
      }
      // … and none of the stored identifiers is left in any of the five columns
      const checked: [readonly string[], string, keyof Strings['labels']][] = [...namedColumns(S, project), [tables.bomLines(S), S.bom.unit, 'unit'], [tables.resilience(S), S.resiliency.redundancy, 'redundancy']];
      for (const id of stored) for (const [headers, header] of checked) expect(column(ko, headers, header), `${name} ${id} under ${header}`).not.toContain(id);
    }
  });

  it('the reference design in Korean names them as the web interface does', () => {
    const [project] = [projects[0][1]];
    const S = docStrings('ko');
    const ko = generateDesignDocument(project, analyzeProject(project), { locale: 'ko' });
    expect(column(ko, tables.equipment(S, project), S.layout.category)).toEqual(expect.arrayContaining(['GPU 랙', '네트워크 랙', '관리 랙']));
    expect(column(ko, tables.keepouts(S), S.site.kind)).toEqual(expect.arrayContaining(['기둥', '문', '피난로']));
    expect(column(ko, tables.resilience(S), S.resiliency.redundancy)).toContain('블록 이중화');
    expect(column(ko, tables.issues(S), S.deploy.domain)).toContain('네트워크');
    for (const unit of ['개', '로트', 'm²', '시간']) expect(column(ko, tables.bomLines(S), S.bom.unit)).toContain(unit);
    // N, N+1 … are their own names in both languages; DR and block-redundant are not
    const dispersed: Project = { ...structuredClone(project), power: { ...project.power, generatorRedundancy: 'DR', transformerRedundancy: 'DR' } };
    const named = column(generateDesignDocument(dispersed, analyzeProject(dispersed), { locale: 'ko' }), tables.resilience(S), S.resiliency.redundancy);
    expect(named.filter((cell) => cell === 'DR (분산 이중화)')).toHaveLength(2);
    expect(named).not.toContain('DR');
  });

  it('English: the same columns read as names, not as identifiers', () => {
    const S = docStrings('en');
    for (const [, project] of projects) {
      const en = generateDesignDocument(project, analyzeProject(project));
      for (const [headers, header, group] of namedColumns(S, project)) {
        const names = new Set(Object.values(S.labels[group]));
        for (const cell of column(en, headers, header)) expect(names.has(cell), `${header}: "${cell}"`).toBe(true);
      }
      // … and none of the stored identifiers is left in those columns
      for (const id of stored) for (const [headers, header] of namedColumns(S, project)) expect(column(en, headers, header), `${id} under ${header}`).not.toContain(id);
      // m2 is an area; the units are the ones the table always meant
      const units = column(en, tables.bomLines(S), S.bom.unit);
      for (const unit of ['ea', 'lot', 'm²', 'h']) expect(units).toContain(unit);
      expect(units).not.toContain('m2');
      expect(column(en, tables.resilience(S), S.resiliency.redundancy)).toContain('Block-redundant');
    }
  });
});
