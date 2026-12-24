import { chmodSync, constants, mkdirSync, openSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { createTabs } from './tabs.mjs';
import { openLink } from './link.mjs';
import { runtimeDir } from './runtime.mjs';

const HEARTBEAT_MS = 20_000;
const MAX_MISSED_BEATS = 3;
const IDLE_MS = { user: 2 * 3600_000, isolated: 30 * 60_000 };
const DARWIN_O_EXLOCK = 0x20;

const browser = process.argv[2];
const dir = runtimeDir(browser);
const socketPath = join(dir, 'sock');
const profileDir = join(dir, 'profile');

mkdirSync(dir, { recursive: true });
chmodSync(dir, 0o700);
try {
  openSync(join(dir, 'lock'), constants.O_RDWR | constants.O_CREAT | constants.O_NONBLOCK | DARWIN_O_EXLOCK);
} catch {
  process.exit(0);
}
rmSync(socketPath, { force: true });
rmSync(profileDir, { recursive: true, force: true });

let link;
let phase = 'connecting';
let lastUsed = Date.now();
let missed = 0;
const startedAt = Date.now();

function shutdown(reason) {
  if (phase === 'closed') return;
  phase = 'closed';
  writeFileSync(join(dir, 'last-exit'), new Date().toISOString() + ' ' + reason + '\n');
  rmSync(socketPath, { force: true });
  link?.close();
  setTimeout(() => {
    rmSync(profileDir, { recursive: true, force: true, maxRetries: 5 });
    process.exit(0);
  }, 500);
}

const tabs = createTabs(browser, (...args) => link.send(...args));
const ready = openLink({ browser, profileDir, onEvent: tabs.onEvent, onClose: () => shutdown('浏览器断开了连接') })
  .then(async (opened) => {
    link = opened;
    await link.send('Target.setDiscoverTargets', { discover: true });
    phase = 'connected';
  });
ready.catch((e) => shutdown(e.message));

setInterval(async () => {
  if (phase !== 'connected') return;
  if (Date.now() - lastUsed > IDLE_MS[browser === 'isolated' ? 'isolated' : 'user']) return shutdown('长时间没有命令，已释放');
  try {
    await link.send('Browser.getVersion', {}, undefined, 10_000);
    missed = 0;
  } catch {
    if (++missed >= MAX_MISSED_BEATS) shutdown('连续 ' + missed + ' 次心跳没有回应');
  }
}, HEARTBEAT_MS);

const control = {
  status: () => ({ phase, pid: process.pid, upSeconds: Math.round((Date.now() - startedAt) / 1000), missedBeats: missed, tabs: tabs.managed() }),
  stop: () => { setTimeout(() => shutdown('收到 stop'), 50); return { stopped: browser }; },
};

createServer((socket) => {
  socket.on('error', () => {});
  const reply = (msg) => socket.writable && socket.write(JSON.stringify(msg) + '\n');
  createInterface({ input: socket }).on('line', async (line) => {
    const { id, command, args } = JSON.parse(line);
    try {
      if (control[command]) return reply({ id, result: control[command]() });
      if (phase === 'connecting') reply({ phase });
      await ready;
      if (socket.destroyed) return;
      if (!tabs.commands[command]) throw new Error('后台进程是旧版本。征得用户同意后运行 stop，再重新连接。');
      lastUsed = Date.now();
      reply({ id, result: await tabs.commands[command](args) });
    } catch (e) {
      reply({ id, error: e.message });
    }
  });
}).listen(socketPath);
process.on('SIGTERM', () => shutdown('SIGTERM')).on('SIGINT', () => shutdown('SIGINT'));
