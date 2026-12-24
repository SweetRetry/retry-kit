const INTERACTIVE = new Set(['button', 'textbox', 'searchbox', 'combobox', 'listbox', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton',
  'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'option', 'treeitem', 'DisclosureTriangle', 'Date', 'ColorWell', 'InputTime', 'DateTime']);
const CONTAINER = new Set(['dialog', 'alertdialog', 'navigation', 'main', 'form', 'search', 'complementary', 'banner', 'contentinfo', 'table', 'grid', 'alert', 'status']);
const INLINE = new Set(['strong', 'emphasis', 'mark', 'code', 'subscript', 'superscript', 'time', 'Abbr', 'LabelText']);
const STATES = ['disabled', 'checked', 'pressed', 'expanded', 'selected', 'focused', 'invalid'];
const MAX_CHARS = 8_000;
const OUTLINE_CHARS = 2_500;
const OUTLINE_LINE_CHARS = 160;
const RUN_HEAD = 2;
const MAX_OPTIONS = 20;
const MAX_VALUE_CHARS = 200;

export const roleOf = (node) => node.role?.value;
const oneLine = (text) => text.replace(/\s+/g, ' ').trim();
const clip = (text) => (text.length > MAX_VALUE_CHARS ? text.slice(0, MAX_VALUE_CHARS) + '…' : text);
export const nameOf = (node) => oneLine(node.name?.value ?? '');
const propsOf = (node) => Object.fromEntries((node.properties ?? []).map((p) => [p.name, p.value.value]));

function describeStates(props) {
  return STATES.filter((s) => props[s] !== undefined && props[s] !== false && props[s] !== 'false')
    .map((s) => (props[s] === true || props[s] === 'true' ? s : s + '=' + props[s]));
}

export function renderSnapshot({ frames, scope, links }) {
  const lines = [];
  let text = '';
  const flush = (depth) => {
    const line = text.replace(/\s+/g, ' ').trim();
    text = '';
    if (line) lines.push(' '.repeat(depth) + line);
  };
  const put = (depth, line) => { flush(depth); lines.push(' '.repeat(depth) + line); };

  function walk(node, byId, depth, muted) {
    const children = (d = depth, m = muted) => { for (const id of node.childIds ?? []) if (byId.has(id)) walk(byId.get(id), byId, d, m); };
    const role = roleOf(node);
    const name = nameOf(node);
    if (role === 'StaticText') { if (!muted) text += node.name?.value ?? ''; return; }
    if (role === 'InlineTextBox') return;
    if (node.ignored) return children();
    if (INLINE.has(role)) return children();
    if (role === 'Iframe') {
      const inner = frames.get(node.backendDOMNodeId);
      put(depth, 'iframe "' + name + '" @' + node.backendDOMNodeId + (inner ? '' : '（跨域，截图后按坐标点）'));
      if (inner) walkFrame(inner, depth + 1);
      return;
    }
    if (role === 'link') {
      if (name && !/[\p{L}\p{N}]/u.test(name)) text += name;
      else text += ' [' + (name || '无名链接') + ' @' + node.backendDOMNodeId + (links ? ' ' + propsOf(node).url : '') + '] ';
      return;
    }
    if (INTERACTIVE.has(role)) {
      const props = propsOf(node);
      const value = clip(oneLine(String(node.value?.value ?? '')));
      const options = role === 'combobox' || role === 'listbox' ? optionsOf(node, byId) : [];
      if (name && text.trimEnd().endsWith(name)) text = text.trimEnd().slice(0, -name.length);
      text += ' ' + [role + ' "' + name + '"', '@' + node.backendDOMNodeId, ...describeStates(props),
        value && value !== name && '= "' + value + '"',
        options.length && '[' + options.slice(0, MAX_OPTIONS).join(' | ') + (options.length > MAX_OPTIONS ? ' | …' : '') + ']'].filter(Boolean).join(' ') + ' ';
      if (!options.length) children(depth, true);
      return;
    }
    if (role === 'generic' && !muted && propsOf(node).editable) {
      const content = [];
      const read = (n) => { if (roleOf(n) === 'StaticText') content.push(n.name?.value ?? ''); else for (const id of n.childIds ?? []) if (byId.has(id)) read(byId.get(id)); };
      read(node);
      put(depth, 'editor "' + name + '" @' + node.backendDOMNodeId + (content.length ? ' = "' + clip(oneLine(content.join(' '))) + '"' : ''));
      return;
    }
    if (role === 'heading') {
      flush(depth);
      const start = lines.length;
      children(0, false);
      flush(0);
      const title = lines.splice(start).join(' ');
      if (title) lines.push(' '.repeat(depth) + '#'.repeat(propsOf(node).level ?? 2) + ' ' + title);
      return;
    }
    if (role === 'image') { if (name && !muted) text += '（图：' + name + '）'; return; }
    if (role === 'row') {
      flush(depth);
      const start = lines.length;
      children(0);
      flush(0);
      const cells = lines.splice(start);
      if (cells.length) lines.push(' '.repeat(depth) + cells.join(' | '));
      return;
    }
    if (CONTAINER.has(role)) {
      put(depth, role + (name ? ' "' + name + '"' : ''));
      const start = lines.length;
      children(depth + 1);
      flush(depth + 1);
      if (lines.length === start) lines.pop();
      return;
    }
    flush(depth);
    children();
    flush(depth);
  }

  function optionsOf(node, byId) {
    return (node.childIds ?? []).flatMap((id) => {
      const child = byId.get(id);
      if (!child) return [];
      return roleOf(child) === 'option' ? [nameOf(child)] : optionsOf(child, byId);
    });
  }

  function walkFrame(nodes, depth, root = nodes[0]) {
    if (root) walk(root, new Map(nodes.map((n) => [n.nodeId, n])), depth, false);
    flush(depth);
  }

  const main = frames.get('main');
  const root = scope ? main.find((n) => n.backendDOMNodeId === scope) : main[0];
  if (!root) throw new Error('这个元素不在无障碍树里，换一个外层元素。');
  walkFrame(main, 0, root);

  return lines.join('\n') || '（页面没有内容）';
}

function truncate(text, limit) {
  if (text.length <= limit) return text;
  const kept = text.slice(0, text.lastIndexOf('\n', limit));
  return kept + '\n（已截断，显示 ' + kept.split('\n').length + ' / ' + text.split('\n').length + ' 行。用 snap("选择器") 看局部，或用 eval 直接取数据）';
}

export const renderFull = (snapshot) => truncate(snapshot, MAX_CHARS);

const isLandmarkLine = (line) => /^ *(#+ |[a-z]+( ".*")?$)/.test(line);
const hasControl = (line) => /(^| )(textbox|searchbox|combobox|checkbox|radio|switch|slider|spinbutton|button|tab|editor|iframe) "/.test(line);

export function renderOutline(snapshot) {
  if (snapshot.length <= OUTLINE_CHARS) return snapshot;
  const out = [];
  let run = [];
  const collapse = () => {
    out.push(...run.slice(0, RUN_HEAD).map((l) => (l.length > OUTLINE_LINE_CHARS ? l.slice(0, OUTLINE_LINE_CHARS) + '…' : l)));
    if (run.length > RUN_HEAD) out.push('…省略 ' + (run.length - RUN_HEAD) + ' 行');
    run = [];
  };
  for (const line of snapshot.split('\n')) {
    if (isLandmarkLine(line) || (hasControl(line) && !line.includes(' | '))) { collapse(); out.push(line); } else run.push(line);
  }
  collapse();
  return truncate('（大页面，只列骨架）\n' + out.join('\n'), OUTLINE_CHARS);
}

export function renderChange(before, after) {
  if (before === after) return '（页面没有变化）';
  const outline = renderOutline(after);
  const old = new Set(before.split('\n').map((l) => l.trim()));
  const now = new Set(after.split('\n').map((l) => l.trim()));
  const removed = [...old].filter((l) => !now.has(l));
  const added = [...now].filter((l) => !old.has(l));
  const change = ['（与上次输出相比）', ...removed.map((l) => '- ' + l), ...added.map((l) => '+ ' + l)].join('\n');
  return change.length < outline.length / 2 ? change : outline;
}
