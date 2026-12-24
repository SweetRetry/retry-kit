import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SUPPORT = join(homedir(), 'Library/Application Support');

export const BROWSERS = {
  chrome: { label: 'Google Chrome', bundleId: 'com.google.chrome', data: 'Google/Chrome', bin: 'Google Chrome.app/Contents/MacOS/Google Chrome' },
  edge: { label: 'Microsoft Edge', bundleId: 'com.microsoft.edgemac', data: 'Microsoft Edge', bin: 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
  brave: { label: 'Brave', bundleId: 'com.brave.browser', data: 'BraveSoftware/Brave-Browser', bin: 'Brave Browser.app/Contents/MacOS/Brave Browser' },
  chromium: { label: 'Chromium', bundleId: 'org.chromium.chromium', data: 'Chromium', bin: 'Chromium.app/Contents/MacOS/Chromium' },
};

const executable = ({ bin }) => ['/Applications', join(homedir(), 'Applications')].map((d) => join(d, bin)).find(existsSync);

export function anyExecutable() {
  const found = Object.values(BROWSERS).map(executable).find(Boolean);
  if (!found) throw new Error('没有找到 Chromium 内核的浏览器，需要安装 Chrome、Edge、Brave 或 Chromium 之一。');
  return found;
}

export function defaultBundleId() {
  const plist = join(homedir(), 'Library/Preferences/com.apple.LaunchServices/com.apple.launchservices.secure.plist');
  try {
    const handlers = JSON.parse(execFileSync('plutil', ['-extract', 'LSHandlers', 'json', '-o', '-', plist], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }));
    return handlers.find((h) => h.LSHandlerURLScheme === 'https')?.LSHandlerRoleAll?.toLowerCase() ?? 'com.apple.safari';
  } catch {
    return 'com.apple.safari';
  }
}

export function dailyBrowser() {
  const bundleId = defaultBundleId();
  const name = Object.keys(BROWSERS).find((k) => BROWSERS[k].bundleId === bundleId);
  if (name) return name;
  const installed = Object.keys(BROWSERS).filter((k) => executable(BROWSERS[k]));
  throw new Error('用户的默认浏览器是 ' + bundleId + '，不支持 CDP。问用户目标网站在哪个浏览器登录过，再用 browser("名称") 指定。已安装的可选项：' + (installed.join('、') || '无'));
}

export function debugEndpoint(name) {
  const file = join(SUPPORT, BROWSERS[name].data, 'DevToolsActivePort');
  if (!existsSync(file)) return null;
  const [port, path] = readFileSync(file, 'utf8').trim().split('\n');
  return { port: Number(port), url: 'ws://127.0.0.1:' + port + path };
}
