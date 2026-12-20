#!/usr/bin/env node
/**
 * 穷举模型的全部可达快照，输出 Graphviz 状态图与 JSON 报告。
 * 模型文件的导出格式见 references/model-template.mjs。
 * 省略 --out 时写到模型文件所在目录。本机有 dot 命令时同时输出 PNG。
 * 模型导出 done 时还检查绕圈：一直有动作可做，但怎么走都到不了 done。
 * stdout 是 JSON 报告；存在违规、卡死、绕圈或超出上限时退出码为 1。
 */

import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import { basename, dirname, extname, join, resolve } from "node:path"
import { pathToFileURL } from "node:url"

const FULL_GRAPH_LIMIT = 40
const USAGE = "用法：node explore.mjs <模型文件.mjs> [--out <目录>] [--max <快照上限>] [--font <字体>]"

function parseArgs(argv) {
  const args = { out: null, max: 5000, font: "PingFang SC", model: null }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === "--out") args.out = argv[++i]
    else if (flag === "--max") args.max = Number(argv[++i])
    else if (flag === "--font") args.font = argv[++i]
    else args.model = flag
  }
  if (!args.model) {
    console.error(USAGE)
    process.exit(2)
  }
  return args
}

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(",")}}`
  }
  return JSON.stringify(value)
}

function explore(model, max) {
  const nodes = new Map()
  const edges = []
  const queue = []
  const add = (state, depth, parent, via) => {
    const key = canonical(state)
    if (!nodes.has(key)) {
      nodes.set(key, { id: `s${nodes.size}`, key, state, depth, parent, via, violation: model.check(state) })
      queue.push(key)
    }
    return key
  }
  add(model.init, 0, null, null)
  let truncated = false
  while (queue.length) {
    const node = nodes.get(queue.shift())
    if (node.violation) continue
    const next = model.actions(node.state)
    node.deadlock = next.length === 0 && !(model.done?.(node.state) ?? false)
    for (const [label, state] of next) {
      if (nodes.size >= max && !nodes.has(canonical(state))) {
        truncated = true
        continue
      }
      edges.push({ from: node.key, to: add(state, node.depth + 1, node.key, label), label })
    }
  }
  return { nodes, edges, truncated }
}

function findLoop({ nodes, edges }, done) {
  const canFinish = new Set([...nodes.values()].filter((n) => done(n.state)).map((n) => n.key))
  const preds = new Map()
  for (const e of edges) (preds.get(e.to) ?? preds.set(e.to, []).get(e.to)).push(e.from)
  const queue = [...canFinish]
  while (queue.length) {
    for (const p of preds.get(queue.shift()) ?? []) {
      if (!canFinish.has(p)) canFinish.add(p) && queue.push(p)
    }
  }
  const out = new Map()
  for (const e of edges) {
    if (!canFinish.has(e.from) && !canFinish.has(e.to)) (out.get(e.from) ?? out.set(e.from, []).get(e.from)).push(e)
  }

  const index = new Map()
  const low = new Map()
  const stack = []
  const onStack = new Set()
  const onCycle = new Set()
  const visit = (v) => {
    index.set(v, index.size)
    low.set(v, index.get(v))
    stack.push(v)
    onStack.add(v)
    for (const { to } of out.get(v) ?? []) {
      if (!index.has(to)) {
        visit(to)
        low.set(v, Math.min(low.get(v), low.get(to)))
      } else if (onStack.has(to)) low.set(v, Math.min(low.get(v), index.get(to)))
    }
    if (low.get(v) !== index.get(v)) return
    const scc = []
    let w
    do {
      w = stack.pop()
      onStack.delete(w)
      scc.push(w)
    } while (w !== v)
    if (scc.length > 1 || out.get(v)?.some((e) => e.to === v)) scc.forEach((k) => onCycle.add(k))
  }
  for (const k of out.keys()) if (!index.has(k)) visit(k)

  const entry = [...nodes.keys()].find((k) => onCycle.has(k))
  if (!entry) return { onCycle, entry: null, loop: [] }
  const via = new Map()
  const frontier = [entry]
  let closing = null
  search: while (frontier.length) {
    for (const e of out.get(frontier.shift()) ?? []) {
      if (!onCycle.has(e.to)) continue
      if (e.to === entry) {
        closing = e
        break search
      }
      if (!via.has(e.to)) via.set(e.to, e) && frontier.push(e.to)
    }
  }
  const loop = [closing]
  while (loop[0].from !== entry) loop.unshift(via.get(loop[0].from))
  return { onCycle, entry, loop }
}

function pathTo(nodes, key) {
  const path = []
  for (let node = nodes.get(key); node; node = nodes.get(node.parent)) path.unshift(node)
  return path
}

const quote = (text) => JSON.stringify(String(text))

function nodeLabel(node, describe) {
  if (node.violation) return `${describe(node.state)}\n✗ ${node.violation}`
  if (node.deadlock) return `${describe(node.state)}\n⚠ 卡死，谁也动不了`
  if (node.looping) return `${describe(node.state)}\n↻ 绕圈，怎么走都到不了终点`
  return describe(node.state)
}

function toDot({ nodes, edges }, describe, trace, font, traceOnly) {
  const pathEdges = trace.edges
  const shown = traceOnly ? trace.keys : new Set(nodes.keys())
  const lines = [
    "digraph G {",
    `  graph [fontname=${quote(font)}, rankdir=TB, nodesep=0.5, ranksep=0.6, pad=0.3];`,
    `  node [fontname=${quote(font)}, shape=box, style="rounded,filled", fillcolor="#F5F5F4", color="#A8A29E", fontsize=13, margin="0.2,0.12"];`,
    `  edge [fontname=${quote(font)}, fontsize=11, color="#78716C", fontcolor="#57534E"];`,
  ]
  for (const node of nodes.values()) {
    if (!shown.has(node.key)) continue
    const attrs = [`label=${quote(nodeLabel(node, describe))}`]
    if (node.violation) attrs.push('fillcolor="#FEE2E2"', 'color="#DC2626"', 'fontcolor="#991B1B"', "penwidth=2")
    else if (node.deadlock) attrs.push('fillcolor="#FEF3C7"', 'color="#D97706"', "penwidth=2")
    else if (node.looping) attrs.push('fillcolor="#EDE9FE"', 'color="#7C3AED"', 'fontcolor="#5B21B6"', "penwidth=2")
    else if (node.depth === 0) attrs.push('fillcolor="#E7E5E4"', "penwidth=2")
    lines.push(`  ${node.id} [${attrs.join(", ")}];`)
  }
  let hasBackEdge = false
  for (const edge of edges) {
    if (!shown.has(edge.from) || !shown.has(edge.to)) continue
    const from = nodes.get(edge.from)
    const to = nodes.get(edge.to)
    if (traceOnly && !pathEdges.has(`${edge.from}->${edge.to}`)) continue
    const attrs = [`label=${quote(edge.label)}`]
    if (pathEdges.has(`${edge.from}->${edge.to}`)) attrs.push('color="#DC2626"', 'fontcolor="#DC2626"', "penwidth=2")
    else if (to.depth <= from.depth) {
      attrs.push("style=dashed")
      hasBackEdge = true
    }
    lines.push(`  ${from.id} -> ${to.id} [${attrs.join(", ")}];`)
  }
  const legend = [pathEdges.size && "红线：最短出错路径", hasBackEdge && "虚线：回到离起点同样近或更近的快照"].filter(Boolean)
  if (legend.length) lines.push(`  graph [label=${quote(legend.join("　"))}, labelloc=b, fontsize=11, fontcolor="#57534E"];`)
  lines.push("}")
  return lines.join("\n")
}

const args = parseArgs(process.argv.slice(2))
const modelPath = resolve(args.model)
const model = await import(pathToFileURL(modelPath).href)
const graph = explore(model, args.max)
const all = [...graph.nodes.values()]
const violations = all.filter((n) => n.violation)
const deadlocks = all.filter((n) => n.deadlock)
const loops = model.done && !graph.truncated ? findLoop(graph, model.done) : { onCycle: new Set(), entry: null, loop: [] }
for (const key of loops.onCycle) graph.nodes.get(key).looping = true
const firstBad = violations[0] ?? deadlocks[0] ?? graph.nodes.get(loops.entry)
const path = firstBad ? pathTo(graph.nodes, firstBad.key) : []
const loopEdges = firstBad && firstBad.key === loops.entry ? loops.loop : []
const trace = {
  keys: new Set([...path.map((n) => n.key), ...loopEdges.map((e) => e.to)]),
  edges: new Set([...path.slice(1).map((n) => `${n.parent}->${n.key}`), ...loopEdges.map((e) => `${e.from}->${e.to}`)]),
}
const traceOnly = all.length > FULL_GRAPH_LIMIT && path.length > 0

const outDir = resolve(args.out ?? dirname(modelPath))
mkdirSync(outDir, { recursive: true })
const name = basename(modelPath, extname(modelPath))
const dotPath = join(outDir, `${name}.dot`)
writeFileSync(dotPath, toDot(graph, model.describe, trace, args.font, traceOnly))
let pngPath = join(outDir, `${name}.png`)
try {
  execFileSync("dot", ["-Tpng", "-Gdpi=130", dotPath, "-o", pngPath], { stdio: "ignore" })
} catch {
  pngPath = null
}

const report = {
  snapshots: all.length,
  transitions: graph.edges.length,
  truncated: graph.truncated,
  drawn: all.length > FULL_GRAPH_LIMIT ? (traceOnly ? "trace-only" : "full-but-large") : "full",
  violations: violations.length,
  deadlocks: deadlocks.length,
  loops: loops.onCycle.size,
  firstFailure: firstBad
    ? {
        kind: firstBad.violation ? "violation" : firstBad.deadlock ? "deadlock" : "loop",
        rule:
          firstBad.violation ??
          (firstBad.deadlock ? "没有任何动作可做，也不是合法终点" : "一直有动作可做，但怎么走都到不了终点"),
        steps: path.map((n) => ({ action: n.via ?? "起点", snapshot: model.describe(n.state) })),
        ...(loopEdges.length && {
          loop: loopEdges.map((e) => ({ action: e.label, snapshot: model.describe(graph.nodes.get(e.to).state) })),
        }),
      }
    : null,
  dot: dotPath,
  png: pngPath,
}
console.log(JSON.stringify(report, null, 2))
process.exit(violations.length || deadlocks.length || loops.onCycle.size || graph.truncated ? 1 : 0)
