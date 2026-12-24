#!/usr/bin/env node
import fs, { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { BROWSERS, dailyBrowser, defaultBundleId } from './browsers.mjs';
import { connectOrStart, connectRunning } from './client.mjs';
import { debuggable } from './link.mjs';
import { Tab } from './page.mjs';
import { runtimeDir } from './runtime.mjs';
import { renderChange, renderOutline } from './snapshot.mjs';

const USAGE = `用法：
  node cdp.mjs <<'EOF'       运行 stdin 里的脚本，API 见 SKILL.md
  node cdp.mjs status
  node cdp.mjs stop <isolated | ${Object.keys(BROWSERS).join(' | ')}>`;
const MAX_FINAL_SNAPSHOTS = 3;
const MAX_URL_CHARS = 150;
const MAX_OUTPUT_CHARS = 8_000;
const LOCAL_ADDRESS = /^(file:|https?:\/\/(localhost|[\w-]+\.localhost|127\.|0\.0\.0\.0|\[::1\]))/;

function createSession(output) {
  const connections = new Map();
  const tabs = new Map();
  const reach = (name, connectTo) => {
    if (!connections.has(name)) connections.set(name, connectTo(name));
    return connections.get(name);
  };
  const track = (id, request) => {
    if (!tabs.has(id)) tabs.set(id, new Tab(id, request));
    return tabs.get(id);
  };

  const browser = (name) => {
    const request = async (command, args) => (await reach(name(), connectOrStart)).request(command, args);
    return {
      async open(url, { visible, size, beside, fresh = LOCAL_ADDRESS.test(url) } = {}) {
        const isUser = name() !== 'isolated';
        if (visible && !isUser) throw new Error('visible 只用于用户的浏览器');
        const [width, height] = size?.split('x').map(Number) ?? [];
        const tab = track(await request('open', { visible, size: size && { width, height }, beside: beside?.id, fresh: fresh && !isUser }), request);
        return tab.goto(url).catch(async (e) => { await tab.close(); throw e; });
      },
      list: () => request('list'),
      adopt: async (targetId) => track(await request('adopt', { targetId }), request),
    };
  };

  return {
    globals: {
      fs,
      console: { ...console, log: output.show, info: output.show },
      isolated: browser(() => 'isolated'),
      user: browser(dailyBrowser),
      browser: (name) => {
        if (!BROWSERS[name]) throw new Error('支持的浏览器：' + Object.keys(BROWSERS).join('、'));
        return browser(() => name);
      },
      tab: (id) => track(id, async (command, args) => (await reach(id.split('-')[0], connectRunning)).request(command, args)),
    },
    tabs: () => [...tabs.values()],
    async hangUp() {
      for (const c of await Promise.allSettled(connections.values())) c.value?.hangUp();
    },
  };
}

const isFlat = (v) => v && typeof v === 'object' && !Array.isArray(v) && Object.values(v).every((x) => x === null || typeof x !== 'object');
const cell = (v) => (typeof v === 'string' && !/[\t\n]/.test(v) ? v : JSON.stringify(v) ?? '');

function compact(value) {
  if (typeof value === 'string') return value;
  if (value === undefined) return 'undefined';
  if (!Array.isArray(value) || value.length < 2 || !value.every(isFlat)) return JSON.stringify(value);
  const columns = [...new Set(value.flatMap(Object.keys))];
  return [columns, ...value.map((row) => columns.map((c) => cell(row[c])))].map((r) => r.join('\t')).join('\n');
}

function fit(text) {
  if (text.length <= MAX_OUTPUT_CHARS) return text;
  const file = join(mkdtempSync(join(tmpdir(), 'cdp-browser-')), 'output.txt');
  writeFileSync(file, text);
  const lineEnd = text.lastIndexOf('\n', MAX_OUTPUT_CHARS);
  const kept = text.slice(0, lineEnd > MAX_OUTPUT_CHARS / 2 ? lineEnd : MAX_OUTPUT_CHARS);
  return kept + '\n（已显示 ' + kept.length + ' / ' + text.length + ' 字，全文在 ' + file + '）';
}

const isMultiline = (v) => typeof v === 'string' && v.includes('\n');
function render(value) {
  if (value && typeof value === 'object' && Object.values(value).some(isMultiline)) {
    return Object.entries(value).map(([key, v]) => key + ':\n' + render(v)).join('\n');
  }
  return fit(compact(value));
}
const show = (...values) => console.log(values.map(render).join(' '));

async function describe(tab, withSnapshot) {
  const lines = [];
  try {
    const snapshot = withSnapshot && (await tab.snap());
    const { url, title } = await tab.eval(() => ({ url: location.href, title: document.title }));
    lines.push('[' + tab.id + '] ' + title + '  ' + (url.length > MAX_URL_CHARS ? url.slice(0, MAX_URL_CHARS) + '…' : url));
    if (withSnapshot) {
      const page = url.split('#')[0];
      const before = await tab.remember({ page, snapshot });
      lines.push(before?.page === page ? renderChange(before.snapshot, snapshot) : renderOutline(snapshot));
    }
  } catch {}
  const notes = await tab.notes().catch(() => []);
  return [...lines, ...notes.map((n) => '[页面 ' + tab.id + '] ' + n)].join('\n');
}

function locate(error) {
  const line = /\bscript:(\d+)/.exec(error.stack)?.[1];
  return (line ? '第 ' + line + ' 行，' : '') + error.message;
}

async function run(code) {
  const output = { used: false, show: (...values) => { output.used = true; show(...values); } };
  const session = createSession(output);
  const names = Object.keys(session.globals).join(', ');
  let failed = false;
  try {
    const script = new Script('(async (' + names + ') => {\n' + code + '\n})', { filename: 'script', lineOffset: -1 });
    const returned = await script.runInThisContext()(...Object.values(session.globals));
    if (returned !== undefined) output.show(returned);
  } catch (e) {
    failed = true;
    console.log('错误：' + locate(e));
    process.exitCode = 1;
  }
  const open = session.tabs().filter((t) => !t.closed);
  const reports = await Promise.all(open.map((tab, i) => describe(tab, (failed || !output.used) && i < MAX_FINAL_SNAPSHOTS)));
  for (const r of reports.filter(Boolean)) console.log(r);
  await session.hangUp();
}

async function status() {
  const report = { defaultBrowser: defaultBundleId() };
  for (const name of ['isolated', ...Object.keys(BROWSERS)]) {
    const link = await connectRunning(name).catch(() => null);
    const connection = link && (await link.request('status'));
    link?.hangUp();
    const exitFile = join(runtimeDir(name), 'last-exit');
    const debugging = name === 'isolated' ? undefined : Boolean(await debuggable(name));
    const lastExit = !connection && existsSync(exitFile) ? readFileSync(exitFile, 'utf8').trim() : undefined;
    if (connection || debugging || lastExit) report[name] = { debugging, connection, lastExit };
  }
  show(report);
}

async function stop(name) {
  const link = await connectRunning(name);
  await link.request('stop');
  link.hangUp();
}

const [command, argument] = process.argv.slice(2);
try {
  if (process.platform !== 'darwin') throw new Error('只支持 macOS');
  if (command === 'status') await status();
  else if (command === 'stop' && (argument === 'isolated' || BROWSERS[argument])) await stop(argument);
  else {
    const code = command || process.stdin.isTTY ? '' : readFileSync(0, 'utf8');
    if (code.trim()) await run(code);
    else { console.log(USAGE); process.exitCode = 2; }
  }
} catch (e) {
  console.log('错误：' + e.message);
  process.exitCode = 1;
}
