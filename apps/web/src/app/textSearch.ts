/** Fold case, full-width text, Hangul composition and separators in model names and file paths. */
export function normalizeSearch(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[\s\-_\u00b7\u2013\u2014.,:;()[\]/\\|'"`]+/g, '');
}

export function createTextSearch(query: string) {
  const terms = query.normalize('NFKC').split(/[\s,;·]+/).map(normalizeSearch).filter(Boolean);

  return {
    active: terms.length > 0,
    matches(...fields: (string | undefined)[]): boolean {
      if (terms.length === 0) return true;
      const normalized = fields.map(field => normalizeSearch(field ?? ''));
      return terms.every(term => normalized.some(field => field.includes(term)));
    },
  };
}
