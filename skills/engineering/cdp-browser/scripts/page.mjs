import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { nameOf, renderFull, renderSnapshot, roleOf } from './snapshot.mjs';

const ACTION_WAIT_MS = 5_000;
const POLL_MS = 50;
const DOM_QUIET_MS = 500;
const SETTLE_LIMIT_MS = 3_000;
const FIRST_REQUESTS_LIMIT_MS = 2_000;
const FLAKY_NETWORK = /ERR_(TUNNEL_CONNECTION_FAILED|CONNECTION_RESET|CONNECTION_CLOSED|NETWORK_CHANGED|TIMED_OUT|EMPTY_RESPONSE)/;
const MODIFIERS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 };
const KEYS = {
  Enter: [13, '\r'], Tab: [9], Escape: [27], Backspace: [8], Delete: [46], Space: [32, ' ', ' '],
  ArrowLeft: [37], ArrowUp: [38], ArrowRight: [39], ArrowDown: [40], PageUp: [33], PageDown: [34], Home: [36], End: [35],
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const DOM_QUIET = (quietMs, limitMs) => new Promise((done) => {
  let timer;
  const finish = () => { observer.disconnect(); done(); };
  const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(finish, quietMs); });
  observer.observe(document, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'disabled', 'open', 'aria-busy'] });
  timer = setTimeout(finish, quietMs);
  setTimeout(finish, limitMs);
});

const FIND_BY_TEXT = (query) => {
  const found = [];
  const visit = (root) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (n.shadowRoot) visit(n.shadowRoot);
      if (n.nodeType === 3 && n.data.replace(/\s+/g, ' ').includes(query) && !/^(SCRIPT|STYLE|NOSCRIPT)$/.test(n.parentElement?.tagName)) found.push(n.parentElement);
    }
  };
  visit(document.body);
  return found;
};

const KEEP_VISIBLE = function () { return this.filter((el) => el.checkVisibility()); };

const AIM = async function () {
  const el = this.nodeType === 1 ? this : this.parentElement;
  if (!el?.isConnected) return { error: '元素已不在页面上' };
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const place = () => { const b = el.getBoundingClientRect(); return [b.x, b.y, b.width, b.height]; };
  const before = place();
  await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  const [x, y, width, height] = place();
  if (!width || !height) return { error: '元素没有可点击的面积' };
  if (before.some((v, i) => Math.abs(v - [x, y, width, height][i]) > 1)) return { error: '元素还在移动' };
  if (el.matches(':disabled, [aria-disabled="true"]')) return { error: '元素是禁用状态' };
  const center = { x: x + width / 2, y: y + height / 2 };
  const hit = el.getRootNode().elementFromPoint(center.x, center.y);
  if (hit && !el.contains(hit) && !hit.contains(el) && hit.closest('label')?.control !== el) return { error: '元素被遮住，上层是 ' + hit.outerHTML.slice(0, 120) };
  for (let w = window; w !== w.parent && w.frameElement; w = w.parent) {
    const frame = w.frameElement.getBoundingClientRect();
    center.x += frame.x + w.frameElement.clientLeft;
    center.y += frame.y + w.frameElement.clientTop;
  }
  return center;
};

const PREPARE_FILL = function (text) {
  if (this.matches(':disabled')) return 'disabled';
  if (this.tagName === 'SELECT') {
    const option = [...this.options].find((o) => o.label.trim() === text || o.value === text);
    if (!option) return 'no-option';
    this.value = option.value;
    this.dispatchEvent(new Event('input', { bubbles: true }));
    this.dispatchEvent(new Event('change', { bubbles: true }));
    return 'done';
  }
  this.scrollIntoView({ block: 'center', behavior: 'instant' });
  this.focus();
  if (this.select) this.select();
  else getSelection().selectAllChildren(this);
  return 'type';
};

export class Tab {
  #request;

  constructor(id, request) {
    this.id = id;
    this.#request = request;
  }

  call(method, params = {}) { return this.#request('call', { tab: this.id, method, params }); }
  async settle() {
    await this.#parsed();
    const end = Date.now() + SETTLE_LIMIT_MS;
    const left = () => Math.max(0, end - Date.now());
    await this.#requestsDone(left());
    await this.eval(DOM_QUIET, DOM_QUIET_MS, left()).catch(() => {});
    return this.#requestsDone(left());
  }
  #parsed() { return this.#request('parsed', { tab: this.id }); }
  #requestsDone(limitMs) { return this.#request('requestsDone', { tab: this.id, limitMs }); }
  remember(shown) { return this.#request('remember', { tab: this.id, shown }); }
  notes() { return this.#request('notes', { tab: this.id }); }
  close() { this.closed = true; return this.#request('close', { tab: this.id }); }

  async goto(url) {
    let { errorText } = await this.call('Page.navigate', { url });
    if (FLAKY_NETWORK.test(errorText)) ({ errorText } = await this.call('Page.navigate', { url }));
    if (errorText) throw new Error('打不开 ' + url + '：' + errorText);
    await this.#parsed();
    await this.#requestsDone(FIRST_REQUESTS_LIMIT_MS);
    return this;
  }

  async #evaluate(method, params) {
    const { result, exceptionDetails } = await this.call(method, { awaitPromise: true, userGesture: true, ...params });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result;
  }

  #apply(objectId, fn, args = [], returnByValue = true) {
    return this.#evaluate('Runtime.callFunctionOn', {
      objectId, functionDeclaration: fn.toString(), arguments: args.map((value) => ({ value })), returnByValue,
    });
  }

  async eval(code, ...args) {
    const expression = typeof code === 'function' ? '(' + code + ')(' + args.map((a) => JSON.stringify(a)).join(', ') + ')' : code;
    const result = await this.#evaluate('Runtime.evaluate', { expression, replMode: true });
    const settled = result.objectId ? await this.#apply(result.objectId, function () { return this; }) : result;
    return settled.value ?? settled.unserializableValue ?? null;
  }

  async text(selector = 'body') {
    await this.settle();
    return this.eval((s) => document.querySelector(s)?.innerText ?? null, selector);
  }

  async wait(condition, ...args) {
    let options = { seconds: 15 };
    if (args.at(-1)?.seconds) options = args.pop();
    const deadline = Date.now() + options.seconds * 1000;
    let failure = '';
    while (Date.now() < deadline) {
      try {
        failure = '';
        const value = await this.eval(condition, ...args);
        if (value) return value;
      } catch (e) {
        failure = '，最后一次报错：' + e.message;
      }
      await sleep(POLL_MS);
    }
    throw new Error(options.seconds + ' 秒内条件没有成立：' + condition + failure);
  }

  async #candidates(target) {
    if (/^@\d+$/.test(target)) {
      const { object } = await this.call('DOM.resolveNode', { backendNodeId: Number(target.slice(1)) }).catch(() => { throw new Error('编号已失效，重新 snap'); });
      return [object.objectId];
    }
    const [, role, name] = /^(\w+) "(.*)"$/s.exec(target) ?? [];
    if (role && role !== 'text') {
      const nodes = [...(await this.#frames()).values()].flat();
      const ids = nodes.filter((n) => !n.ignored && roleOf(n) === role && nameOf(n) === name).map((n) => n.backendDOMNodeId);
      return Promise.all(ids.map(async (backendNodeId) => (await this.call('DOM.resolveNode', { backendNodeId })).object.objectId));
    }
    const expression = role ? '(' + FIND_BY_TEXT + ')(' + JSON.stringify(name) + ')' : '[...document.querySelectorAll(' + JSON.stringify(target) + ')]';
    const all = await this.#evaluate('Runtime.evaluate', { expression });
    const visible = await this.#apply(all.objectId, KEEP_VISIBLE, [], false);
    const { result } = await this.call('Runtime.getProperties', { objectId: visible.objectId, ownProperties: true });
    return result.filter((p) => /^\d+$/.test(p.name)).map((p) => p.value.objectId);
  }

  async #only(target) {
    const found = await this.#candidates(target);
    if (found.length === 1) return found[0];
    if (!found.length) throw new Error('没有匹配的可见元素');
    const refs = await Promise.all(found.slice(0, 5).map(async (objectId) => {
      const { node } = await this.call('DOM.describeNode', { objectId });
      const { value } = await this.#apply(objectId, function () { return this.outerHTML.slice(0, 100); });
      return '\n  @' + node.backendNodeId + ' ' + value;
    }));
    throw new Error('匹配到 ' + found.length + ' 个元素，用编号指定一个：' + refs.join(''));
  }

  async #retry(label, attempt) {
    const deadline = Date.now() + ACTION_WAIT_MS;
    for (;;) {
      try {
        return await attempt();
      } catch (e) {
        if (Date.now() > deadline || /编号|匹配到|没有这个选项/.test(e.message)) throw new Error(label + '：' + e.message);
        await sleep(POLL_MS);
      }
    }
  }

  async click(target) {
    const at = typeof target === 'object' ? target : await this.#retry('click ' + target, async () => {
      const { value } = await this.#apply(await this.#only(target), AIM);
      if (value.error) throw new Error(value.error);
      return value;
    });
    await this.call('Input.dispatchMouseEvent', { type: 'mouseMoved', ...at });
    for (const type of ['mousePressed', 'mouseReleased']) await this.call('Input.dispatchMouseEvent', { type, ...at, button: 'left', clickCount: 1 });
  }

  async fill(target, text) {
    const outcome = await this.#retry('fill ' + target, async () => {
      const { value } = await this.#apply(await this.#only(target), PREPARE_FILL, [String(text)]);
      if (value === 'disabled') throw new Error('元素是禁用状态');
      if (value === 'no-option') throw new Error('没有这个选项「' + text + '」');
      return value;
    });
    if (outcome === 'done') return;
    if (String(text)) await this.call('Input.insertText', { text: String(text) });
    else await this.press('Backspace');
  }

  async press(combo) {
    const parts = combo.split('+');
    const key = parts.pop();
    const modifiers = parts.reduce((sum, m) => sum | MODIFIERS[m], 0);
    const letter = /^[a-z0-9]$/i.test(key);
    if (!letter && !KEYS[key]) throw new Error('支持字母、数字和这些按键：' + Object.keys(KEYS).join('、'));
    const [code, text, name = key] = letter ? [key.toUpperCase().charCodeAt(0), modifiers ? undefined : key] : KEYS[key];
    const event = { key: name, code: letter ? (/\d/.test(key) ? 'Digit' : 'Key') + key.toUpperCase() : key, windowsVirtualKeyCode: code, modifiers };
    await this.call('Input.dispatchKeyEvent', { type: text ? 'keyDown' : 'rawKeyDown', ...event, text });
    await this.call('Input.dispatchKeyEvent', { type: 'keyUp', ...event });
  }

  async upload(target, ...files) {
    await this.call('DOM.setFileInputFiles', { objectId: await this.#only(target), files: files.map((f) => resolve(f)) });
  }

  async shot(file, { full } = {}) {
    await this.settle();
    const { cssContentSize } = full ? await this.call('Page.getLayoutMetrics') : {};
    const { data } = await this.call('Page.captureScreenshot', {
      format: 'png', ...(full && { captureBeyondViewport: true, clip: { ...cssContentSize, scale: 1 } }),
    });
    mkdirSync(dirname(resolve(file)), { recursive: true });
    writeFileSync(file, Buffer.from(data, 'base64'));
    return resolve(file);
  }

  async #frames() {
    const { frameTree } = await this.call('Page.getFrameTree');
    const frames = new Map([['main', (await this.call('Accessibility.getFullAXTree')).nodes]]);
    const collect = async ({ childFrames = [] }) => {
      for (const child of childFrames) {
        const owner = await this.call('DOM.getFrameOwner', { frameId: child.frame.id }).catch(() => null);
        const tree = owner && (await this.call('Accessibility.getFullAXTree', { frameId: child.frame.id }).catch(() => null));
        if (tree) frames.set(owner.backendNodeId, tree.nodes);
        await collect(child);
      }
    };
    await collect(frameTree);
    return frames;
  }

  async snap(target, options) { return renderFull(await this.fullText(target, options)); }

  async fullText(target, { links } = {}) {
    const { pending } = await this.settle();
    const scope = target && (await this.call('DOM.describeNode', { objectId: await this.#only(target) })).node.backendNodeId;
    const frames = await this.#frames();
    return renderSnapshot({ frames, scope, links }) + (pending ? '\n（还有 ' + pending + ' 个请求没有返回，内容可能不全）' : '');
  }
}
