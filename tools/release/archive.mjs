/** Pure-Node archive writers for the release pipeline — no native tar/zip tools needed, so releases build
 * identically on any OS. tar: ustar headers with GNU long-name support, symlinks recorded as symlink entries,
 * `*.sh` forced to mode 0755 (Windows hosts cannot carry the exec bit). zip: deflate entries, symlinks inlined
 * as file content (the usual cross-tool behaviour for Windows archives).
 */
import { lstatSync, readFileSync, readdirSync, readlinkSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { deflateRawSync, gzipSync } from 'node:zlib';

/** All files under `dir` as POSIX-relative paths (directories, files and symlinks distinguished). */
function walk(dir) {
  const out = [];
  const rec = (d) => {
    for (const name of readdirSync(d)) {
      const full = join(d, name);
      const st = lstatSync(full);
      out.push({ rel: relative(dir, full).split(sep).join('/'), full, st });
      if (st.isDirectory()) rec(full);
    }
  };
  rec(dir);
  return out;
}

/** Archive entry names get the top-level folder prefix so extraction never spills into the working directory. */
const withPrefix = (prefix, rel) => (prefix ? `${prefix}/${rel}` : rel);

// ───────────────────────── tar.gz (ustar + GNU long names) ─────────────────────────

const oct = (n, len) => {
  const v = Math.max(0, Math.floor(Number.isFinite(n) ? n : 0));
  const s = v.toString(8);
  if (s.length > len - 1) throw new Error(`tar octal overflow: ${v} does not fit in ${len - 1} octal digits`);
  return s.padStart(len - 1, '0') + '\0';
};

/** Split a POSIX path into ustar (prefix <= 155 UTF-8 bytes, name <= 100 UTF-8 bytes), or null if GNU @LongLink is required. */
function splitUstarName(name) {
  if (Buffer.byteLength(name, 'utf8') <= 100) return { prefix: '', fn: name };
  let idx = name.lastIndexOf('/');
  while (idx > 0) {
    const prefix = name.slice(0, idx);
    const fn = name.slice(idx + 1);
    if (Buffer.byteLength(prefix, 'utf8') <= 155 && Buffer.byteLength(fn, 'utf8') <= 100) {
      return { prefix, fn };
    }
    idx = name.lastIndexOf('/', idx - 1);
  }
  return null;
}

function truncateUtf8(str, maxBytes) {
  const buf = Buffer.from(str, 'utf8');
  if (buf.length <= maxBytes) return buf;
  let end = maxBytes;
  while (end > 0 && (buf[end] & 0xc0) === 0x80) end--;
  return buf.subarray(0, end);
}

function tarHeader(name, mode, size, mtime, typeflag, linkname = '') {
  const split = splitUstarName(name);
  const prefix = split ? split.prefix : '';
  const fn = split ? split.fn : name;
  const h = Buffer.alloc(512);
  truncateUtf8(fn, 100).copy(h, 0);
  h.write(oct(mode, 8), 100, 8);
  h.write(oct(0, 8), 108, 8); // uid
  h.write(oct(0, 8), 116, 8); // gid
  h.write(oct(size, 12), 124, 12);
  h.write(oct(Math.floor(mtime / 1000), 12), 136, 12);
  h.write('        ', 148, 8); // chksum placeholder: spaces
  h.write(typeflag, 156, 1);
  truncateUtf8(linkname, 100).copy(h, 157);
  h.write('ustar\0', 257, 6);
  h.write('00', 263, 2);
  truncateUtf8(prefix, 155).copy(h, 345);
  const sum = h.reduce((a, b) => a + b, 0);
  h.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 8);
  return h;
}

const pad512 = (n) => Buffer.alloc((512 - (n % 512)) % 512);

export function makeTarGz(dir, outFile, prefix = '', isExec = () => false) {
  const chunks = [];
  const push = (...bs) => chunks.push(...bs);
  const entries = walk(dir);
  for (const e of entries) {
    const isDir = e.st.isDirectory();
    const isLink = e.st.isSymbolicLink();
    const name = withPrefix(prefix, e.rel);
    const hasExecBit = !isLink && (e.st.mode & 0o111) !== 0;
    const mode = isDir || hasExecBit || isExec(name) || e.rel.endsWith('.sh') ? 0o755 : 0o644;
    if (!splitUstarName(name)) {
      // GNU long name: '././@LongLink' entry carrying the real name before the header that references it
      const long = Buffer.from(name + '\0', 'utf8');
      push(tarHeader('././@LongLink', 0o644, long.length, e.st.mtimeMs, 'L'), long, pad512(long.length));
    }
    if (isLink) {
      const target = readlinkSync(e.full);
      if (Buffer.byteLength(target, 'utf8') > 100) {
        const longLink = Buffer.from(target + '\0', 'utf8');
        push(tarHeader('././@LongLink', 0o644, longLink.length, e.st.mtimeMs, 'K'), longLink, pad512(longLink.length));
      }
      push(tarHeader(name, mode, 0, e.st.mtimeMs, '2', target));
    } else if (isDir) {
      push(tarHeader(name, mode, 0, e.st.mtimeMs, '5'));
    } else {
      const data = readFileSync(e.full);
      push(tarHeader(name, mode, data.length, e.st.mtimeMs, '0'), data, pad512(data.length));
    }
  }
  push(Buffer.alloc(1024)); // two zero blocks terminate the archive
  const tar = Buffer.concat(chunks);
  writeFileSync(outFile, gzipSync(tar, { level: 9 }));
  return { files: entries.filter((e) => !e.st.isDirectory()).length, bytes: tar.length };
}

// ───────────────────────── zip (deflate) ─────────────────────────

const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

const crc32 = (buf) => {
  let c = -1;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};

const dosDateTime = (d) => {
  const year = Math.max(1980, Math.min(2107, d.getFullYear()));
  const month = year === 1980 && d.getFullYear() < 1980 ? 1 : d.getMonth() + 1;
  const day = year === 1980 && d.getFullYear() < 1980 ? 1 : d.getDate();
  return {
    time: ((d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1)) & 0xffff,
    date: (((year - 1980) << 9) | (month << 5) | day) & 0xffff,
  };
};

const u16 = (v) => {
  if (!Number.isInteger(v) || v < 0 || v > 0xffff) throw new Error(`zip uint16 overflow: ${v}`);
  return Buffer.from([v & 0xff, (v >>> 8) & 0xff]);
};
const u32 = (v) => {
  if (!Number.isInteger(v) || v < 0 || v > 0xffffffff) throw new Error(`zip uint32 overflow: ${v}`);
  return Buffer.from([v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff]);
};

export function makeZip(dir, outFile, prefix = '') {
  const entries = [];
  const out = [];
  let offset = 0;
  const emit = (name, comp, data, mtime, mode, isDir = false) => {
    const { time, date } = dosDateTime(mtime);
    const crc = isDir ? 0 : crc32(data);
    const stored = isDir ? Buffer.alloc(0) : comp;
    const nameBuf = Buffer.from(name + (isDir ? '/' : ''), 'utf8');
    const local = Buffer.concat([
      u32(0x04034b50), u16(20), u16(0x0800), u16(isDir ? 0 : 8), u16(time), u16(date), u32(crc), u32(stored.length),
      u32(isDir ? 0 : data.length), u16(nameBuf.length), u16(0), nameBuf, stored,
    ]);
    out.push(local);
    // external attrs: POSIX file type + mode <<16 (+ MS-DOS directory bit), with UNIX versionMadeBy (0x0314)
    const posixMode = (isDir ? 0o040755 : (0o100000 | mode)) >>> 0;
    entries.push({ name: nameBuf, crc, comp: stored, raw: isDir ? 0 : data.length, method: isDir ? 0 : 8, time, date, offset,
      mode: ((posixMode << 16) | (isDir ? 0x10 : 0)) >>> 0 });
    offset += local.length;
  };
  // explicit directory entries: some readers (bsdtar) want them before the files inside
  const seenDirs = new Set();
  for (const e of walk(dir)) {
    if (e.st.isDirectory()) continue; // recorded below via parent walking
    let srcPath = e.full;
    let srcSt = e.st;
    if (e.st.isSymbolicLink()) {
      try {
        srcPath = realpathSync(e.full);
        srcSt = lstatSync(srcPath);
        if (srcSt.isDirectory()) continue;
      } catch {
        continue; // skip broken symlinks rather than crashing the build
      }
    }
    const name = withPrefix(prefix, e.rel);
    const parts = name.split('/');
    for (let i = 1; i < parts.length; i++) {
      const d = parts.slice(0, i).join('/');
      if (!seenDirs.has(d)) {
        seenDirs.add(d);
        emit(d, null, Buffer.alloc(0), srcSt.mtime, 0, true);
      }
    }
    const data = readFileSync(srcPath); // inline symlink targets
    const mode = name.endsWith('.sh') || (srcSt.mode & 0o111) !== 0 ? 0o755 : 0o644;
    emit(name, deflateRawSync(data, { level: 9 }), data, srcSt.mtime, mode);
  }
  const cd = [];
  for (const en of entries) {
    cd.push(Buffer.concat([
      u32(0x02014b50), u16(0x0314), u16(20), u16(0x0800), u16(en.method), u16(en.time), u16(en.date), u32(en.crc),
      u32(en.comp.length), u32(en.raw), u16(en.name.length), u16(0), u16(0), u16(0), u16(0), u32(en.mode), u32(en.offset), en.name,
    ]));
  }
  const cdBuf = Buffer.concat(cd);
  const eocd = Buffer.concat([
    u32(0x06054b50), u16(0), u16(0), u16(entries.length), u16(entries.length), u32(cdBuf.length), u32(offset), u16(0),
  ]);
  writeFileSync(outFile, Buffer.concat([...out, cdBuf, eocd]));
  return { files: entries.filter((e) => !e.name.toString().endsWith('/')).length };
}
