import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { createInterface } from 'node:readline';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { requireDebuggable } from './link.mjs';
import { runtimeDir } from './runtime.mjs';

const APPROVAL_WAIT_MS = 100_000;
const SPAWN_WAIT_MS = 10_000;
const DAEMON = join(dirname(fileURLToPath(import.meta.url)), 'daemon.mjs');

const dial = (browser) => new Promise((ok, fail) => {
  const socket = connect(join(runtimeDir(browser), 'sock'));
  socket.once('connect', () => ok(socket)).once('error', fail);
});

async function dialOrStart(browser) {
  try { return await dial(browser); } catch {}
  if (browser !== 'isolated') await requireDebuggable(browser);
  spawn(process.execPath, [DAEMON, browser], { detached: true, stdio: 'ignore' }).unref();
  const deadline = Date.now() + SPAWN_WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 20));
    try { return await dial(browser); } catch {}
  }
  throw new Error('后台进程没有启动');
}

function speak(socket) {
  const waiting = new Map();
  let seq = 0;
  let approval;
  const failAll = (message) => {
    for (const { fail } of waiting.values()) fail(new Error(message));
    waiting.clear();
  };
  createInterface({ input: socket }).on('line', (line) => {
    const { id, phase, result, error } = JSON.parse(line);
    if (phase) {
      approval ??= setTimeout(() => {
        failAll('还在等用户在浏览器里点允许。连接请求仍然有效，用户点过之后重跑同一段脚本。');
        socket.destroy();
      }, APPROVAL_WAIT_MS);
      return;
    }
    clearTimeout(approval);
    const { ok, fail } = waiting.get(id);
    waiting.delete(id);
    if (error === undefined) ok(result);
    else fail(new Error(error));
  });
  socket.on('error', () => {}).once('close', () => {
    clearTimeout(approval);
    failAll('连接中断，浏览器可能已关闭。标签已失效，需要重新打开。');
  });
  return {
    request: (command, args = {}) => new Promise((ok, fail) => {
      if (socket.destroyed) return fail(new Error('连接已中断'));
      const id = ++seq;
      waiting.set(id, { ok, fail });
      socket.write(JSON.stringify({ id, command, args }) + '\n');
    }),
    hangUp: () => socket.end(),
  };
}

export const connectRunning = async (browser) => speak(await dial(browser).catch(() => { throw new Error(browser + ' 没有连接，之前的标签都已失效，需要重新打开。'); }));
export const connectOrStart = async (browser) => speak(await dialOrStart(browser));
