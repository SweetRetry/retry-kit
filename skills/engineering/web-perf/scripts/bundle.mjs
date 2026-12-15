#!/usr/bin/env node
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';

const USAGE = 'node bundle.mjs [build dir] [--top 15] [--save <file.json>] [--base <file.json>]';
const TEXT = /\.(m?js|cjs|css|html|svg|json|wasm|txt|xml)$/;
const DEFAULT_DIRS = ['dist', 'build', '.next/static', '.output/public', 'out'];

function parseArgs(argv) {
  const o = { dir: null, top: 15, save: null, base: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--top') o.top = Number(argv[++i]);
    else if (a === '--save') o.save = argv[++i];
    else if (a === '--base') o.base = argv[++i];
    else if (a.startsWith('-')) throw new Error('unknown flag ' + a + '\n' + USAGE);
    else o.dir = a;
  }
  o.dir ??= DEFAULT_DIRS.find((d) => existsSync(d));
  if (!o.dir) throw new Error('no build dir found (' + DEFAULT_DIRS.join(', ') + ')\n' + USAGE);
  return o;
}

function* walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

const HASHES = [/[.-][a-f0-9]{16,32}(?=\.\w+$)/, /-[A-Za-z0-9_-]{8}(?=\.\w+$)/, /\.[a-f0-9]{8}(?=\.\w+$)/];
function stableName(rel) {
  for (const re of HASHES) if (re.test(rel)) return rel.replace(re, (m) => m[0] + '[hash]');
  return rel;
}

function sizes(buf) {
  return {
    raw: buf.length,
    gz: gzipSync(buf, { level: 9 }).length,
    br: brotliCompressSync(buf, { params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: buf.length } }).length,
  };
}

const B64 = Object.fromEntries([...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'].map((c, i) => [c, i]));
function decodeSegment(s) {
  const out = [];
  let value = 0, shift = 0;
  for (const c of s) {
    const d = B64[c];
    value += (d & 31) << shift;
    if (d & 32) { shift += 5; continue; }
    out.push(value & 1 ? -(value >>> 1) : value >>> 1);
    value = 0; shift = 0;
  }
  return out;
}

function loadMap(jsPath, code) {
  const url = code.match(/[#@] sourceMappingURL=(\S+)\s*$/)?.[1];
  if (url?.startsWith('data:')) return { map: JSON.parse(Buffer.from(url.split(',')[1], 'base64').toString()), at: dirname(jsPath) };
  const p = url ? resolve(dirname(jsPath), url) : jsPath + '.map';
  return existsSync(p) ? { map: JSON.parse(readFileSync(p, 'utf8')), at: dirname(p) } : null;
}

function attribute(code, map) {
  const bytes = new Map();
  const add = (k, n) => bytes.set(k, (bytes.get(k) ?? 0) + n);
  const lines = code.split('\n');
  let src = 0;
  map.mappings.split(';').forEach((group, li) => {
    const lineLen = (lines[li] ?? '').length;
    let col = 0;
    const segs = [];
    for (const raw of group ? group.split(',') : []) {
      const f = decodeSegment(raw);
      col += f[0];
      if (f.length >= 4) src += f[1];
      segs.push({ col, src: f.length >= 4 ? src : -1 });
    }
    if (!segs.length) { add(-1, lineLen); return; }
    add(-1, segs[0].col);
    segs.forEach((s, i) => add(s.src, Math.max(0, (segs[i + 1]?.col ?? lineLen) - s.col)));
  });
  return bytes;
}

function owner(sourcePath) {
  const norm = sourcePath.split(sep).join('/');
  const i = norm.lastIndexOf('/node_modules/');
  if (i === -1) return { pkg: null, key: 'app: ' + relative(process.cwd(), sourcePath) };
  const rest = norm.slice(i + 14).split('/');
  const name = rest[0].startsWith('@') ? rest[0] + '/' + rest[1] : rest[0];
  const dir = norm.slice(0, i + 14) + name;
  let version = norm.match(new RegExp('/\\.pnpm/' + name.replace('/', '\\+') + '@([^/_]+)'))?.[1];
  if (!version && existsSync(dir + '/package.json')) version = JSON.parse(readFileSync(dir + '/package.json', 'utf8')).version;
  return { pkg: name, version: version ?? '?', dir, key: name };
}

const kb = (b) => (b / 1024).toFixed(1).padStart(8) + 'KB';
const pct = (a, b) => ((100 * a) / b).toFixed(0).padStart(3) + '%';

const o = parseArgs(process.argv.slice(2));
const files = {};
const packages = new Map();
const moduleChunks = new Map();
const chunkTops = [];
for (const p of walk(o.dir)) {
  if (!TEXT.test(p)) continue;
  const rel = relative(o.dir, p);
  let name = stableName(rel);
  for (let n = 2; files[name]; n++) name = stableName(rel) + '#' + n;
  const buf = readFileSync(p);
  files[name] = sizes(buf);
  if (!/\.(m?js|cjs)$/.test(p)) continue;
  const code = buf.toString('utf8');
  const loaded = loadMap(p, code);
  if (!loaded) continue;
  const { map, at } = loaded;
  const ratio = files[name].br / files[name].raw;
  const byKey = new Map();
  for (const [idx, n] of attribute(code, map)) {
    const who = idx === -1 ? { pkg: null, key: '[unmapped]' } : owner(resolve(at, map.sourceRoot ?? '', map.sources[idx]));
    byKey.set(who.key, (byKey.get(who.key) ?? 0) + n);
    if (idx !== -1) {
      const mod = resolve(at, map.sourceRoot ?? '', map.sources[idx]);
      const m = moduleChunks.get(mod) ?? { chunks: new Set(), raw: 0 };
      m.chunks.add(name); m.raw += n; moduleChunks.set(mod, m);
    }
    if (who.pkg) {
      const e = packages.get(who.pkg) ?? { raw: 0, br: 0, versions: new Map() };
      e.raw += n; e.br += n * ratio;
      e.versions.set(who.dir, who.version);
      packages.set(who.pkg, e);
    }
  }
  chunkTops.push({ name, raw: files[name].raw, top: [...byKey].sort((a, b) => b[1] - a[1]).slice(0, 8) });
}

const totals = {};
for (const [name, s] of Object.entries(files)) {
  const ext = name.replace(/#\d+$/, '').split('.').pop();
  const t = (totals[ext] ??= { n: 0, raw: 0, gz: 0, br: 0 });
  t.n++; t.raw += s.raw; t.gz += s.gz; t.br += s.br;
}
const all = Object.values(totals).reduce((a, t) => ({ raw: a.raw + t.raw, gz: a.gz + t.gz, br: a.br + t.br }), { raw: 0, gz: 0, br: 0 });

const out = ['# ' + o.dir + '  (raw / gzip-9 / brotli-11)'];
for (const [ext, t] of Object.entries(totals).sort((a, b) => b[1].br - a[1].br)) out.push(ext.padEnd(6) + String(t.n).padStart(4) + ' files' + kb(t.raw) + kb(t.gz) + kb(t.br));
out.push('total ' + kb(all.raw) + kb(all.gz) + kb(all.br), '', 'Largest files by brotli:');
for (const [n, s] of Object.entries(files).sort((a, b) => b[1].br - a[1].br).slice(0, o.top)) out.push(kb(s.br) + '  ' + n);

if (chunkTops.length) {
  out.push('', 'Packages by estimated brotli bytes (sourcemap attribution):');
  for (const [name, e] of [...packages].sort((a, b) => b[1].br - a[1].br).slice(0, o.top)) {
    const vs = [...new Set(e.versions.values())];
    out.push(kb(e.br) + '  ' + name + '@' + vs.join(',') + (e.versions.size > 1 ? '  DUPLICATE x' + e.versions.size : ''));
  }
  const dupMods = [...moduleChunks].filter(([, m]) => m.chunks.size > 1).sort((a, b) => b[1].raw - a[1].raw).slice(0, o.top);
  if (dupMods.length) {
    out.push('', 'Modules emitted into more than one chunk:');
    for (const [mod, m] of dupMods) out.push(kb(m.raw) + '  x' + m.chunks.size + '  ' + relative(process.cwd(), mod));
  }
  out.push('', 'Chunk composition (raw share):');
  for (const c of chunkTops.sort((a, b) => b.raw - a.raw).slice(0, o.top)) {
    out.push(kb(c.raw) + '  ' + c.name);
    for (const [k, n] of c.top) out.push('            ' + pct(n, c.raw) + '  ' + k);
  }
} else out.push('', 'No sourcemaps found: build with hidden sourcemaps to attribute bytes to packages.');

let exit = 0;
if (o.base) {
  const base = JSON.parse(readFileSync(o.base, 'utf8'));
  const d = all.br - base.total.br;
  out.push('', 'Against ' + o.base + ': brotli ' + (d >= 0 ? '+' : '') + (d / 1024).toFixed(1) + 'KB (' + kb(base.total.br).trim() + ' -> ' + kb(all.br).trim() + ')');
  const names = new Set([...Object.keys(files), ...Object.keys(base.files)]);
  const deltas = [...names].map((n) => [n, (files[n]?.br ?? 0) - (base.files[n]?.br ?? 0)]).filter(([, x]) => Math.abs(x) >= 512).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, o.top);
  for (const [n, x] of deltas) out.push('  ' + (x >= 0 ? '+' : '') + (x / 1024).toFixed(1) + 'KB  ' + n + (!base.files[n] ? '  (new)' : !files[n] ? '  (gone)' : ''));
  if (d > 0) exit = 1;
}
if (o.save) writeFileSync(o.save, JSON.stringify({ dir: o.dir, total: all, totals, files }, null, 1));
console.log(out.join('\n'));
process.exit(exit);
