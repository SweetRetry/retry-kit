import { spawn } from 'node:child_process';
import { connect } from 'node:net';
import { anyExecutable, BROWSERS, debugEndpoint } from './browsers.mjs';

const portOpen = (port) => new Promise((resolve) => {
  const s = connect(port, '127.0.0.1');
  s.once('connect', () => { s.destroy(); resolve(true); });
  s.once('error', () => resolve(false));
});

export async function debuggable(name) {
  const endpoint = debugEndpoint(name);
  return endpoint && (await portOpen(endpoint.port)) ? endpoint : null;
}

export async function requireDebuggable(name) {
  const { label } = BROWSERS[name];
  const endpoint = await debuggable(name);
  if (endpoint) return endpoint;
  throw new Error(label + ' 没有开放调试。请用户打开 ' + label + '，访问 chrome://inspect/#remote-debugging 并勾选允许远程调试，完成后再运行。');
}

async function openUserBrowser(name, onMessage, onClose) {
  const { label } = BROWSERS[name];
  const endpoint = await requireDebuggable(name);
  const ws = new WebSocket(endpoint.url);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = ws.onclose = () => reject(new Error(label + ' 拒绝了调试连接，多半是用户点了拒绝。先问用户，得到同意再运行。'));
  });
  ws.onerror = null;
  ws.onmessage = (e) => onMessage(e.data);
  ws.onclose = onClose;
  return { write: (text) => ws.send(text), close: () => ws.close() };
}

function openIsolatedBrowser(profileDir, onMessage, onClose) {
  const child = spawn(anyExecutable(), [
    '--headless=new', '--remote-debugging-pipe', '--user-data-dir=' + profileDir, '--disk-cache-dir=' + profileDir + '-cache', '--disk-cache-size=500000000',
    '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--mute-audio',
  ], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  const [, , , input, output] = child.stdio;
  let pending = '';
  output.setEncoding('utf8').on('data', (chunk) => {
    const parts = (pending + chunk).split('\0');
    pending = parts.pop();
    parts.forEach(onMessage);
  });
  input.on('error', () => {});
  child.once('error', onClose).once('exit', onClose);
  return { write: (text) => input.write(text + '\0'), close: () => child.kill('SIGKILL') };
}

export async function openLink({ browser, profileDir, onEvent, onClose }) {
  const calls = new Map();
  let seq = 0;
  const onMessage = (text) => {
    const msg = JSON.parse(text);
    if (!msg.id) return onEvent(msg);
    const call = calls.get(msg.id);
    if (!call) return;
    calls.delete(msg.id);
    clearTimeout(call.timer);
    if (msg.error) call.reject(new Error(call.method + '：' + msg.error.message));
    else call.resolve(msg.result);
  };
  const transport = browser === 'isolated'
    ? openIsolatedBrowser(profileDir, onMessage, onClose)
    : await openUserBrowser(browser, onMessage, onClose);
  const send = (method, params = {}, sessionId, timeout = 30_000) => new Promise((resolve, reject) => {
    const id = ++seq;
    const timer = setTimeout(() => { calls.delete(id); reject(new Error(method + ' 超过 ' + timeout / 1000 + ' 秒没有返回')); }, timeout);
    calls.set(id, { resolve, reject, timer, method });
    transport.write(JSON.stringify({ id, method, params, sessionId }));
  });
  return { send, close: transport.close };
}
