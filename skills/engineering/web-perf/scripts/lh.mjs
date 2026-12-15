#!/usr/bin/env node
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const USAGE = 'node lh.mjs <url...> [--runs 5] [--desktop] [--simulate] [--keep <dir>] [-- <lighthouse flags>]';

function parseArgs(argv) {
  const sep = argv.indexOf('--');
  const own = sep === -1 ? argv : argv.slice(0, sep);
  const opts = { urls: [], runs: 5, desktop: false, simulate: false, keep: null, extra: sep === -1 ? [] : argv.slice(sep + 1) };
  for (let i = 0; i < own.length; i++) {
    const a = own[i];
    if (a === '--runs') opts.runs = Number(own[++i]);
    else if (a === '--desktop') opts.desktop = true;
    else if (a === '--simulate') opts.simulate = true;
    else if (a === '--keep') opts.keep = own[++i];
    else if (a.startsWith('-')) throw new Error('unknown flag ' + a + '\n' + USAGE);
    else opts.urls.push(a);
  }
  if (!opts.urls.length || !(opts.runs >= 1)) throw new Error(USAGE);
  return opts;
}

function runLighthouse(url, outPath, opts) {
  const args = ['--yes', 'lighthouse@13', url, '--output=json', '--output-path=' + outPath,
    '--only-categories=performance', '--quiet', '--chrome-flags=--headless=new'];
  if (opts.desktop) args.push('--preset=desktop');
  if (!opts.simulate) args.push('--throttling-method=devtools');
  const r = spawnSync('npx', [...args, ...opts.extra], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.status !== 0) throw new Error('lighthouse failed for ' + url + '\n' + r.stderr.slice(-2000));
  return JSON.parse(readFileSync(outPath, 'utf8'));
}

const METRICS = [
  ['LCP', 'largestContentfulPaint', 'ms'],
  ['FCP', 'firstContentfulPaint', 'ms'],
  ['TBT', 'totalBlockingTime', 'ms'],
  ['CLS', 'cumulativeLayoutShift', ''],
  ['SI', 'speedIndex', 'ms'],
  ['TTFB', 'timeToFirstByte', 'ms'],
];

function readRun(report) {
  const m = report.audits.metrics?.details?.items?.[0] ?? {};
  const lcp = report.audits['lcp-breakdown-insight']?.details?.items ?? [];
  const phases = Object.fromEntries((lcp.find((x) => x.type === 'table')?.items ?? []).map((p) => [p.label, p.duration]));
  const node = lcp.find((x) => x.type === 'node');
  const perfIds = report.categories.performance.auditRefs.filter((r) => r.group !== 'metrics' && r.group !== 'hidden').map((r) => r.id);
  return {
    method: report.configSettings?.throttlingMethod,
    score: Math.round((report.categories.performance.score ?? 0) * 100),
    metrics: Object.fromEntries(METRICS.map(([k, key]) => [k, m[key]])),
    phases,
    lcpElement: node ? node.nodeLabel + '  ' + node.selector : null,
    requests: report.audits['network-requests']?.details?.items ?? [],
    failing: perfIds
      .map((id) => report.audits[id])
      .filter((a) => a && a.score !== null && a.score < 0.9)
      .map((a) => ({ id: a.id, title: a.title, value: a.displayValue ?? '' })),
  };
}

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); const h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const fmt = (v, unit) => v === undefined || Number.isNaN(v) ? '-' : unit === 'ms' ? Math.round(v) + 'ms' : unit === '' ? v.toFixed(3) : String(v);
const kb = (b) => (b / 1024).toFixed(1) + 'KB';

function summarize(url, runs) {
  const lines = ['## ' + url + '  (' + runs.length + ' runs, ' + runs[0].method + ' throttling, median [min-max])'];
  const scores = runs.map((r) => r.score);
  lines.push('score  ' + median(scores) + ' [' + Math.min(...scores) + '-' + Math.max(...scores) + ']');
  for (const [k, , unit] of METRICS) {
    const xs = runs.map((r) => r.metrics[k]).filter((x) => typeof x === 'number');
    if (!xs.length) { lines.push(k.padEnd(6) + ' -'); continue; }
    lines.push(k.padEnd(6) + ' ' + fmt(median(xs), unit) + ' [' + fmt(Math.min(...xs), unit) + '-' + fmt(Math.max(...xs), unit) + ']');
  }
  const lcpSorted = [...runs].sort((a, b) => (a.metrics.LCP ?? 0) - (b.metrics.LCP ?? 0));
  const mid = lcpSorted[lcpSorted.length >> 1];
  if (mid.lcpElement) lines.push('', 'LCP element  ' + mid.lcpElement);
  const phaseNames = Object.keys(mid.phases);
  if (phaseNames.length) {
    lines.push(mid.method === 'simulate' ? 'LCP phases (median, unthrottled trace: compare shares only, not against the simulated metrics above):' : 'LCP phases (median):');
    for (const p of phaseNames) lines.push('  ' + p.padEnd(26) + Math.round(median(runs.map((r) => r.phases[p] ?? 0))) + 'ms');
  }
  const byType = {};
  for (const q of mid.requests) {
    const t = (byType[q.resourceType ?? 'Other'] ??= { n: 0, bytes: 0 });
    t.n++; t.bytes += q.transferSize ?? 0;
  }
  lines.push('', 'Transfer by type (median-LCP run):');
  for (const [t, v] of Object.entries(byType).sort((a, b) => b[1].bytes - a[1].bytes)) lines.push('  ' + t.padEnd(12) + String(v.n).padStart(4) + ' req  ' + kb(v.bytes));
  const big = mid.requests.filter((q) => ['Script', 'Stylesheet', 'Font', 'Image'].includes(q.resourceType)).sort((a, b) => b.transferSize - a.transferSize).slice(0, 12);
  lines.push('', 'Largest script/css/font/image requests:');
  for (const q of big) lines.push('  ' + kb(q.transferSize).padStart(9) + '  ' + (q.priority ?? '').padEnd(8) + ' ' + q.url);
  const counts = new Map();
  for (const r of runs) for (const f of r.failing) { const c = counts.get(f.id) ?? { ...f, n: 0 }; c.n++; counts.set(f.id, c); }
  lines.push('', 'Failing insights/diagnostics (runs flagged / ' + runs.length + '):');
  for (const f of [...counts.values()].sort((a, b) => b.n - a.n)) lines.push('  ' + f.n + '  ' + f.id + '  ' + f.title + (f.value ? '  (' + f.value + ')' : ''));
  return lines.join('\n');
}

const opts = parseArgs(process.argv.slice(2));
const dir = opts.keep ?? mkdtempSync(join(tmpdir(), 'lh-'));
mkdirSync(dir, { recursive: true });
const out = [];
for (const [ui, url] of opts.urls.entries()) {
  const runs = [];
  for (let i = 0; i < opts.runs; i++) runs.push(readRun(runLighthouse(url, join(dir, 'u' + ui + '-r' + i + '.json'), opts)));
  out.push(summarize(url, runs));
}
console.log(out.join('\n\n'));
console.log('\nreports: ' + dir + '  (' + (opts.desktop ? 'desktop' : 'mobile') + ' preset)');
