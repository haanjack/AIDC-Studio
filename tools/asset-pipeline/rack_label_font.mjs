#!/usr/bin/env node
// AIDC Studio — rack caption font subset.
//
// Converts an open-licensed TrueType font into the glyph-outline JSON the 3D viewer loads for rack captions
// (`apps/web/public/assets/fonts/rack-label.typeface.json`, read by three's FontLoader). Rack captions are Latin
// technical strings (`UP · 400G`, `MGMT`, `FAN 1`, `R01-01 · REFERENCE`), so the subset is printable ASCII plus the
// few punctuation marks those strings use. Outlines become geometry at run time, so captions stay sharp at any zoom
// and export with the model; nothing here is a font file the system would install.
//
// Usage, from the repository root (opentype.js is a one-off conversion tool, not a project dependency):
//   npm install --no-save opentype.js
//   node tools/asset-pipeline/rack_label_font.mjs <font.ttf> --license-file <OFL.txt> --source-page <upstream url>
//
// The licence text and the copyright notice the font carries in its name table travel inside the JSON, so every copy
// of the glyph data carries its licence.
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const OUTPUT = resolve(ROOT, 'apps/web/public/assets/fonts/rack-label.typeface.json');
const require = createRequire(import.meta.url);
const opentype = require('opentype.js');

const [source, ...rest] = process.argv.slice(2);
const argOf = (flag) => (rest.includes(flag) ? rest[rest.indexOf(flag) + 1] : undefined);
const licenseFile = argOf('--license-file'), sourcePage = argOf('--source-page');
if (!source || !licenseFile || !sourcePage) {
  console.error('usage: node tools/asset-pipeline/rack_label_font.mjs <font.ttf> --license-file <licence text> --source-page <upstream url>');
  process.exit(1);
}

// Printable ASCII, then middle dot, en dash, em dash, multiplication sign, degree sign, ellipsis.
const CHARACTERS = Array.from({ length: 95 }, (_, i) => String.fromCodePoint(0x20 + i)).concat(['·', '–', '—', '×', '°', '…']);

const bytes = readFileSync(source);
const font = opentype.parse(bytes);
// The font carries its own copyright and licence notice in the name table; record them as the publisher wrote them.
const names = font.names.windows ?? {};
const name = (key) => String(names[key]?.en ?? '').trim() || undefined;
const glyphs = {};
for (const character of CHARACTERS) {
  const glyph = font.charToGlyph(character);
  if (!glyph || glyph.index === 0) throw new Error(`"${character}" (U+${character.codePointAt(0).toString(16)}) is missing from ${source}`);
  // three reads `o` as `m x y`, `l x y`, `q endX endY ctrlX ctrlY`, `b endX endY c1x c1y c2x c2y`, in font units.
  const commands = [];
  for (const c of glyph.path.commands) {
    const n = (v) => String(Math.round(v));
    if (c.type === 'M') commands.push('m', n(c.x), n(c.y));
    else if (c.type === 'L') commands.push('l', n(c.x), n(c.y));
    else if (c.type === 'Q') commands.push('q', n(c.x), n(c.y), n(c.x1), n(c.y1));
    else if (c.type === 'C') commands.push('b', n(c.x), n(c.y), n(c.x1), n(c.y1), n(c.x2), n(c.y2));
  }
  const outline = { ha: glyph.advanceWidth, o: commands.join(' ') };
  if (Number.isFinite(glyph.xMin)) { outline.x_min = glyph.xMin; outline.x_max = glyph.xMax; }
  glyphs[character] = outline;
}

// three derives its line height from the font-wide box; TrueType keeps it in the `head` table.
const head = font.tables.head;
const box = { x1: head.xMin, y1: head.yMin, x2: head.xMax, y2: head.yMax };
const json = {
  familyName: 'AIDC rack caption glyphs',
  sourceFont: [name('fullName'), name('version')].filter(Boolean).join(' '),
  copyright: name('copyright'),
  licenceNotice: name('license'),
  sourcePage,
  license: 'SIL-OFL-1.1',
  licenseUrl: name('licenseURL') ?? 'https://openfontlicense.org/',
  sourceSha256: createHash('sha256').update(bytes).digest('hex'),
  licenseText: readFileSync(licenseFile, 'utf8').trim(),
  ascender: font.ascender,
  descender: font.descender,
  underlineThickness: font.tables.post?.underlineThickness ?? Math.round(font.unitsPerEm * .05),
  boundingBox: { yMin: box.y1, xMin: box.x1, yMax: box.y2, xMax: box.x2 },
  resolution: font.unitsPerEm,
  cssFontWeight: String(font.tables.os2?.usWeightClass ?? 'normal'),
  cssFontStyle: 'normal',
  glyphs,
};
mkdirSync(dirname(OUTPUT), { recursive: true });
writeFileSync(OUTPUT, JSON.stringify(json));
const out = readFileSync(OUTPUT);
console.log(`${Object.keys(glyphs).length} glyphs, ${font.unitsPerEm} units/em -> ${OUTPUT}`);
console.log(`bytes ${out.length}  sha256 ${createHash('sha256').update(out).digest('hex')}`);
