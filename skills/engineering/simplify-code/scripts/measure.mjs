#!/usr/bin/env node
/**
 * 量出范围内代码的读数：行数、最深嵌套、分支数、改动次数、修复次数、同改文件对。
 * 修复次数按提交标题里的 fix、bug、修复、回滚 计数。
 * 行数不含空行与整行注释。嵌套数缩进层级，分支数关键字与逻辑运算符，两者是近似值。
 * 带 --base 时同时量那个版本并输出前后变化；行或分支净增时退出码为 1。
 */

import { execFileSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"

const USAGE = "用法：node measure.mjs [路径...] [--base <git ref>] [--since <git 日期>] [--top <条数>]"
const CODE = /\.(ts|tsx|js|jsx|mjs|cjs|vue|svelte|py|go|rs|java|kt|swift|rb|php|cs|c|h|cc|cpp|hpp|scala|dart|ex|exs|lua|sh|sql|css|scss)$/
const GENERATED = /(^|\/)(vendor|node_modules|dist|build)\/|\.min\.|\.generated\.|\.d\.ts$/
const TEST = /(^|\/)(tests?|__tests__|e2e|specs?)\/|[._-](test|spec)\.[^./]+$|(^|\/)test_[^/]+$/
const HASH_COMMENT = /\.(py|rb|sh|ex|exs)$/
const DASH_COMMENT = /\.(sql|lua)$/
const SYMBOL_BRANCH = /\b(if|elif|case|for|while|catch|except|when|unless)\b|&&|\|\||\?\?|\s\?\s/g
const WORD_BRANCH = /\b(if|elif|case|for|while|except|when|unless|and|or)\b/g
const FIX_SUBJECT = /\b(fix(es|ed)?|bug|hotfix|revert)\b|修复|回滚/i
const STRING_LITERAL = /(["'`])(?:\\.|(?!\1).)*\1/g
const TAB_AS_SPACES = "    "
const COCHANGE_MAX_COMMIT_FILES = 30
const COCHANGE_MIN_TIMES = 3
const COCHANGE_MIN_SHARE = 0.5

function parseArgs(argv) {
  const args = { paths: [], base: null, since: "6.months", top: 15 }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === "--base") args.base = argv[++i]
    else if (flag === "--since") args.since = argv[++i]
    else if (flag === "--top") args.top = Number(argv[++i])
    else if (flag.startsWith("--")) {
      console.error(USAGE)
      process.exit(2)
    } else args.paths.push(flag)
  }
  if (!args.paths.length) args.paths.push(".")
  return args
}

const git = (...args) =>
  execFileSync("git", ["-c", "core.quotepath=off", ...args], { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "inherit"] })
const nonEmptyLines = (text) => text.split("\n").filter(Boolean)
const isCode = (path) => CODE.test(path) && !GENERATED.test(path)
const sum = (rows, key) => rows.reduce((n, row) => n + row[key], 0)

function measure(path, text) {
  const wordy = HASH_COMMENT.test(path)
  const lineComment = wordy ? "#" : DASH_COMMENT.test(path) ? "--" : "//"
  const branchPattern = wordy ? WORD_BRANCH : SYMBOL_BRANCH
  const openIndents = [0]
  let loc = 0
  let branches = 0
  let depth = 0
  let inBlockComment = false
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    if (inBlockComment) {
      inBlockComment = !line.includes("*/")
      continue
    }
    if (!line || line.startsWith(lineComment)) continue
    if (line.startsWith("/*")) {
      inBlockComment = !line.includes("*/")
      continue
    }
    loc++
    branches += line.replace(STRING_LITERAL, "").match(branchPattern)?.length ?? 0
    const indent = raw.match(/^[\t ]*/)[0].replaceAll("\t", TAB_AS_SPACES).length
    while (openIndents.at(-1) > indent) openIndents.pop()
    if (openIndents.at(-1) < indent) openIndents.push(indent)
    depth = Math.max(depth, openIndents.length - 1)
  }
  return { path, loc, branches, depth, test: TEST.test(path) }
}

function totals(rows) {
  const prod = rows.filter((row) => !row.test)
  return {
    文件: prod.length,
    行: sum(prod, "loc"),
    测试行: sum(rows, "loc") - sum(prod, "loc"),
    分支: sum(prod, "branches"),
    最深: Math.max(0, ...prod.map((row) => row.depth)),
  }
}

function history(since, inScope) {
  const commits = new Map()
  const fixes = new Map()
  const together = new Map()
  const bump = (map, key) => map.set(key, (map.get(key) ?? 0) + 1)
  for (const commit of git("log", "--since=" + since, "--name-only", "--format=%x00%s").split("\0").slice(1)) {
    const [subject, ...paths] = commit.split("\n")
    const changed = paths.filter(isCode)
    const isFix = FIX_SUBJECT.test(subject)
    for (const path of changed) {
      bump(commits, path)
      if (isFix) bump(fixes, path)
    }
    const prod = changed.filter((path) => !TEST.test(path))
    if (prod.length > COCHANGE_MAX_COMMIT_FILES) continue
    for (const a of prod) for (const b of prod) if (a < b && (inScope.has(a) || inScope.has(b))) bump(together, a + "\0" + b)
  }
  const pairs = [...together]
    .map(([key, times]) => {
      const [a, b] = key.split("\0")
      return { a, b, times, aCommits: commits.get(a), bCommits: commits.get(b) }
    })
    .filter((pair) => pair.times >= COCHANGE_MIN_TIMES && pair.times / Math.min(pair.aCommits, pair.bCommits) >= COCHANGE_MIN_SHARE)
    .sort((x, y) => y.times - x.times)
  return { commits, fixes, pairs }
}

const table = (header, rows) => [header, ...rows].map((row) => row.join("\t")).join("\n")
const signed = (n) => (n > 0 ? "+" + n : String(n))

const args = parseArgs(process.argv.slice(2))
const root = git("rev-parse", "--show-toplevel").trim()
const currentPaths = [...new Set(nonEmptyLines(git("ls-files", "-co", "--exclude-standard", "--full-name", "--", ...args.paths)))]
const current = currentPaths
  .filter((path) => isCode(path) && existsSync(join(root, path)))
  .map((path) => measure(path, readFileSync(join(root, path), "utf8")))
const { commits, fixes, pairs: allPairs } = history(args.since, new Set(current.map((row) => row.path)))
const pairs = allPairs.filter((pair) => existsSync(join(root, pair.a)) && existsSync(join(root, pair.b)))
const now = totals(current)

const hot = current
  .filter((row) => !row.test)
  .map((row) => ({ ...row, commits: commits.get(row.path) ?? 0, fixes: fixes.get(row.path) ?? 0 }))
  .sort((x, y) => y.loc * y.commits - x.loc * x.commits || y.loc - x.loc)
  .slice(0, args.top)

const out = [
  "范围 " + args.paths.join(" ") + "　改动次数自 " + args.since,
  Object.entries(now).map(([name, value]) => name + " " + value).join("　"),
  "",
  "热点：按 行 × 改动 排序，前 " + args.top + "；修复是标题含 fix、bug、修复、回滚 的改动",
  table(["行", "最深", "分支", "改动", "修复", "路径"], hot.map((row) => [row.loc, row.depth, row.branches, row.commits, row.fixes, row.path])),
  "",
  "同改：同一次提交里一起改动至少 " + COCHANGE_MIN_TIMES + " 次，且占改动较少一方的一半以上",
  pairs.length
    ? table(["同改", "各自改动", "文件对"], pairs.slice(0, args.top).map((pair) => [pair.times, pair.aCommits + "/" + pair.bCommits, pair.a + " ↔ " + pair.b]))
    : "（无）",
]

let grew = false
if (args.base) {
  const before = nonEmptyLines(git("ls-tree", "-r", "--name-only", "--full-name", args.base, "--", ...args.paths))
    .filter(isCode)
    .map((path) => measure(path, git("show", args.base + ":" + path)))
  const was = totals(before)
  grew = now.行 > was.行 || now.分支 > was.分支
  const beforeByPath = new Map(before.map((row) => [row.path, row]))
  const nowByPath = new Map(current.map((row) => [row.path, row]))
  const changed = [...new Set([...beforeByPath.keys(), ...nowByPath.keys()])]
    .map((path) => ({ path, old: beforeByPath.get(path), cur: nowByPath.get(path) }))
    .filter(({ old, cur }) => old?.loc !== cur?.loc || old?.branches !== cur?.branches)
    .sort((x, y) => Math.abs((y.cur?.loc ?? 0) - (y.old?.loc ?? 0)) - Math.abs((x.cur?.loc ?? 0) - (x.old?.loc ?? 0)))
  const span = (old, cur, key) => (old?.[key] ?? "无") + "→" + (cur?.[key] ?? "无")
  out.push(
    "",
    "对比 " + args.base + (grew ? "：行或分支净增" : ""),
    table(["", "之前", "现在", "变化"], Object.keys(now).map((name) => [name, was[name], now[name], signed(now[name] - was[name])])),
    "",
    "读数变了的文件 " + changed.length + " 个，按行数变化取前 " + args.top,
    changed.length ? table(["行", "分支", "路径"], changed.slice(0, args.top).map(({ path, old, cur }) => [span(old, cur, "loc"), span(old, cur, "branches"), path])) : "（无）",
  )
}

console.log(out.join("\n"))
process.exit(grew ? 1 : 0)
