import { randomBytes } from 'node:crypto';

const DEFAULT_SIZE = { width: 1280, height: 800 };
const MAX_NOTES = 10;
const QUIET_MS = 150;
const PARSE_LIMIT_MS = 20_000;
const BLOCKING_REQUESTS = new Set(['Document', 'Script', 'Stylesheet', 'XHR', 'Fetch']);
const TOUCHES_USER = [
  /^(Target|Browser|SystemInfo|Tracing)\./,
  /^Page\.(bringToFront|close|setWebLifecycleState)$/,
  /^Network\.clearBrowser/, /^Network\.deleteCookies$/, /^Storage\.(clear|delete)/,
];

const REPORT_POPUP = '__cdpBrowserPopup';
const HOLD_POPUPS = `(() => {
  const report = globalThis.${REPORT_POPUP};
  delete globalThis.${REPORT_POPUP};
  const staysHere = (target) => !target || ['_self', '_parent', '_top'].includes(target) || Boolean(document.getElementsByName(target).length);
  const open = window.open;
  window.open = function (url = '', target = '_blank', ...rest) {
    if (staysHere(target)) return open.call(this, url, target, ...rest);
    report(new URL(url, document.baseURI).href);
    return null;
  };
  const hold = (selector, urlOf) => (event) => {
    const el = event.composedPath().find((n) => n.matches?.(selector));
    if (!el || staysHere(el.target || document.querySelector('base[target]')?.target)) return;
    event.preventDefault();
    report(urlOf(el));
  };
  addEventListener('click', hold('a[href], area[href]', (a) => a.href), true);
  addEventListener('submit', hold('form', (f) => f.action), true);
})()`;
const NEXT_PAINT = 'new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sharedWithUser = ({ origin }) => origin === 'visible' || origin === 'adopted';

export function createTabs(browser, send) {
  const isUser = browser !== 'isolated';
  const tabs = new Map();

  const find = (id) => {
    const tab = tabs.get(id);
    if (!tab) throw new Error('标签 ' + id + ' 不存在。它已关闭，或连接重建过，需要重新打开。');
    return tab;
  };
  const byTarget = (targetId) => [...tabs.values()].find((t) => t.targetId === targetId);
  const note = (tab, text) => tab.notes.push(text);

  async function manage(targetId, origin, extra = {}) {
    const known = byTarget(targetId);
    if (known) return known;
    const tab = { id: browser + '-' + randomBytes(3).toString('hex'), targetId, origin, notes: [], requests: new Set(), parsing: false, ...extra };
    tabs.set(tab.id, tab);
    tab.sessionId = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
    const setup = [['Emulation.setFocusEmulationEnabled', { enabled: true }], ['Network.enable']];
    if (!sharedWithUser(tab)) setup.push(['Page.enable'], ['Runtime.enable'], ['Page.setInterceptFileChooserDialog', { enabled: true }]);
    if (origin === 'opened') setup.push(['Emulation.setDeviceMetricsOverride', { ...DEFAULT_SIZE, ...extra.size, deviceScaleFactor: 1, mobile: false }]);
    if (isUser && origin === 'opened') setup.push(['Runtime.addBinding', { name: REPORT_POPUP }], ['Page.addScriptToEvaluateOnNewDocument', { source: HOLD_POPUPS }]);
    await Promise.all(setup.map(([m, p]) => send(m, p, tab.sessionId)));
    return tab;
  }

  async function release(tab) {
    tabs.delete(tab.id);
    if (tab.origin === 'adopted') return send('Target.detachFromTarget', { sessionId: tab.sessionId });
    const { contextId } = tab;
    if (contextId && ![...tabs.values()].some((t) => t.contextId === contextId)) return send('Target.disposeBrowserContext', { browserContextId: contextId });
    return send('Target.closeTarget', { targetId: tab.targetId });
  }

  async function until(condition, limitMs) {
    const end = Date.now() + limitMs;
    while (!condition() && Date.now() < end) await sleep(20);
  }

  async function requestsDone(tab, limitMs) {
    let quietSince = Date.now();
    await until(() => {
      if (tab.requests.size) quietSince = Date.now();
      return Date.now() - quietSince >= QUIET_MS;
    }, limitMs);
    await send('Runtime.evaluate', { expression: NEXT_PAINT, awaitPromise: true }, tab.sessionId, 1_000).catch(() => {});
    return { pending: tab.requests.size };
  }

  const markParsed = (tab) => Object.assign(tab, { parsing: false });
  const EVENTS = {
    'Network.requestWillBeSent': (tab, { requestId, loaderId, frameId, type }) => {
      if (requestId === loaderId && frameId === tab.targetId && !sharedWithUser(tab)) {
        tab.requests.clear();
        tab.parsing = true;
      }
      if (BLOCKING_REQUESTS.has(type)) tab.requests.add(requestId);
    },
    'Network.loadingFinished': (tab, { requestId }) => tab.requests.delete(requestId),
    'Network.loadingFailed': (tab, { requestId, type }) => {
      tab.requests.delete(requestId);
      if (type === 'Document') markParsed(tab);
    },
    'Page.domContentEventFired': markParsed,
    'Page.javascriptDialogOpening': (tab, { type, message }) => {
      const accept = type === 'alert' || type === 'beforeunload';
      note(tab, '页面弹出 ' + type + '「' + message + '」，已自动' + (accept ? '确认' : '取消'));
      send('Page.handleJavaScriptDialog', { accept }, tab.sessionId).catch(() => {});
    },
    'Runtime.bindingCalled': (tab, { name, payload }) => {
      if (name === REPORT_POPUP) note(tab, '页面要在新标签打开 ' + payload + '，已拦下。用 user.open 或 goto 打开它');
    },
    'Page.fileChooserOpened': (tab, { backendNodeId }) => note(tab, '页面要选文件，已拦下系统弹窗。用 upload("@' + backendNodeId + '", 路径) 传入'),
    'Runtime.exceptionThrown': (tab, { exceptionDetails: d }) => {
      if (!isUser) note(tab, '页面异常：' + (d.exception?.description ?? d.text).split('\n').slice(0, 2).join(' '));
    },
    'Runtime.consoleAPICalled': (tab, { type, args }) => {
      if (!isUser && type === 'error') note(tab, 'console.error：' + args.map((a) => a.value ?? a.description).join(' ').slice(0, 300));
    },
    'Inspector.targetCrashed': (tab) => note(tab, '页面崩溃'),
  };

  function onEvent({ method, params, sessionId }) {
    if (method === 'Target.targetCreated') {
      const opener = params.targetInfo.type === 'page' && byTarget(params.targetInfo.openerId);
      if (opener && !sharedWithUser(opener)) {
        manage(params.targetInfo.targetId, 'popup', { contextId: opener.contextId })
          .then((tab) => note(opener, '页面打开了新标签 ' + tab.id), () => {});
      }
    } else if (method === 'Target.targetDestroyed') {
      const tab = byTarget(params.targetId);
      if (tab) tabs.delete(tab.id);
    } else if (sessionId && EVENTS[method]) {
      const tab = [...tabs.values()].find((t) => t.sessionId === sessionId);
      if (tab) EVENTS[method](tab, params);
    }
  }

  const commands = {
    async open({ visible, size, beside, fresh }) {
      let contextId;
      if (beside) contextId = find(beside).contextId;
      else if (fresh) contextId = (await send('Target.createBrowserContext')).browserContextId;
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', background: true, hidden: isUser && !visible, browserContextId: contextId });
      return (await manage(targetId, isUser && visible ? 'visible' : 'opened', { contextId, size })).id;
    },
    async list() {
      const { targetInfos } = await send('Target.getTargets');
      return targetInfos.filter((t) => t.type === 'page' && !byTarget(t.targetId)).map(({ targetId, title, url }) => ({ targetId, title, url }));
    },
    adopt: async ({ targetId }) => (await manage(targetId, 'adopted')).id,
    parsed: async ({ tab: id }) => {
      const tab = find(id);
      await until(() => !tab.parsing, PARSE_LIMIT_MS);
      return null;
    },
    requestsDone: ({ tab, limitMs }) => requestsDone(find(tab), limitMs),
    remember({ tab: id, shown }) {
      const tab = find(id);
      const before = tab.shown;
      tab.shown = shown;
      return before ?? null;
    },
    notes: ({ tab }) => {
      const taken = tabs.get(tab)?.notes.splice(0) ?? [];
      const dropped = taken.length - MAX_NOTES;
      return dropped > 0 ? [...taken.slice(0, MAX_NOTES), '另有 ' + dropped + ' 条未显示'] : taken;
    },
    call({ tab, method, params }) {
      if (isUser && TOUCHES_USER.some((r) => r.test(method))) throw new Error(method + ' 会影响用户正在用的浏览器，已拦下。');
      return send(method, params, find(tab).sessionId, 60_000);
    },
    close: async ({ tab }) => { await release(find(tab)); return null; },
  };

  return { commands, onEvent, managed: () => [...tabs.values()].map(({ id, origin }) => ({ tab: id, origin })) };
}
