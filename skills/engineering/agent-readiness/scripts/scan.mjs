#!/usr/bin/env node
/**
 * 盘点决定 Agent 能否可靠交付的痕迹：会被照抄的抑制与跳过、回滚与修复提交、
 * Agent 指令文件及其中可能失效的路径与命令引用、门禁与入口配置。
 * 只出读数，退出码恒为 0；参数错误时为 2。
 */

import { execFileSync, spawnSync } from "node:child_process"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join } from "node:path"

const USAGE = "用法：node scan.mjs [路径...] [--since <git 日期>] [--top <条数>]"
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|vue|svelte|astro|py|go|rs|java|kt|swift|rb|php|cs|c|h|cc|cpp|hpp|scala|dart|ex|exs|lua|sh)$/
const GENERATED = /(^|\/)(vendor|node_modules|dist|build|\.next|out)\/|\.min\.|\.(generated|gen)\.|\.d\.ts$/
const TEST = /(^|\/)(tests?|__tests__|e2e|specs?)\/|[._-](test|spec)\.[^./]+$|(^|\/)test_[^/]+$|(^|\/)(playwright|vitest|jest)\.config\.[cm]?[jt]s$/
const STRING_PATH = /["'`](\/?(?:\.{1,2}\/)*[\w.@-]+(?:\/[\w.@-]+)+\/?)["'`]/g
const TS_LIKE = /\.(ts|tsx|mts|cts|vue|svelte|astro)$/
const MAX_FILE_BYTES = 1 << 20
const EXAMPLE_LINES = 3
const STALE_SHOWN = 8

const SUPPRESSIONS = [
  { kind: "lint 豁免", pattern: /(eslint|oxlint)-disable|biome-ignore|deno-lint-ignore|ast-grep-ignore|\/\/\s*nolint|#\[allow\(|@SuppressWarnings|@Suppress\(|rubocop:disable|#\s*noqa/ },
  { kind: "类型忽略", pattern: /@ts-(ignore|nocheck|expect-error)|type:\s*ignore|pyright:\s*ignore/ },
  { kind: "any 与双重断言", pattern: /\bas any\b|:\s*any\b|<any>|as unknown as/, only: TS_LIKE },
  { kind: "覆盖率豁免", pattern: /(istanbul|c8|v8) ignore|pragma: no cover/ },
  { kind: "吞掉错误", pattern: /\.catch\(\(\w*\)\s*=>\s*(\{\s*\}|undefined|null|void 0)\)|catch\s*(\([^)]*\))?\s*\{\s*\}|^\s*let _ = |except[^:]*:\s*pass\b/ },
  { kind: "跳过的测试", pattern: /\b(it|test|describe)\.(skip|only|todo)\(\s*["'`]|\bx(it|describe)\(|@pytest\.mark\.skip|\bt\.Skip\(|#\[ignore\]/ },
  { kind: "权宜标记", pattern: /\b(TODO|FIXME|HACK|XXX)\b/ },
]

const REVERT = /^revert\b|^Revert "|回滚|撤销/i
const FIX = /\b(fix(es|ed)?|hotfix|bug)\b|修复/i
const CONVENTIONAL = /^(\w+)(\([^)]*\))?!?: /
const LINT_RULE = /(?:eslint|oxlint)-disable(?:-next-line|-line)?\s+([\w@\/-]+(?:\s*,\s*[\w@\/-]+)*)|biome-ignore\s+(\S+)|ast-grep-ignore:?\s*([\w-]+)|#\s*noqa:?\s*([A-Z]+\d+)|#\[allow\(([\w:]+)/
const FIXUP = /^(fixup|squash|amend)! /

const INSTRUCTION = /(^|\/)(AGENTS|CLAUDE|GEMINI)(\.local)?\.md$|(^|\/)\.cursor\/rules\/|(^|\/)\.(cursorrules|windsurfrules|clinerules)$|(^|\/)\.github\/(copilot-instructions\.md|instructions\/)|(^|\/)\.claude\/(commands|agents|rules)\/.*\.md$|(^|\/)SKILL\.md$|(^|\/)\.agents\/.*\.md$/
const PATH_TOKEN = /^[\w.-][\w.@\/-]*\/[\w.@\/-]*$/
const FILE_EXT = /\.(md|mdx|json|jsonc|ya?ml|toml|ts|tsx|mts|js|jsx|mjs|cjs|py|rs|go|sh|css|scss|html|sql|txt|vue|svelte|rb|java|kt|swift|cpp|hpp)$/i
const COMMAND = /\b(pnpm|npm run|yarn|bun run|bun)\s+([\w:.-]+)/g
const PM_BUILTINS = new Set("install i add remove rm dlx exec x why list ls update up outdated create init store link unlink publish pack audit rebuild prune import env setup config patch run version info view login logout whoami cache install-test ci".split(" "))

const GATES = [
  { group: "CI", pattern: /^\.github\/workflows\/|^\.gitlab-ci\.yml$|^\.circleci\/|^azure-pipelines\.yml$|^Jenkinsfile$|^\.buildkite\// },
  { group: "hook", pattern: /^lefthook\.ya?ml$|^\.husky\/|^\.githooks\/|^\.pre-commit-config\.yaml$|^\.lintstagedrc/ },
  { group: "lint 与类型", pattern: /(^|\/)(eslint\.config\.[cm]?[jt]s|\.eslintrc(\.\w+)?|\.?oxlintrc\.json|biome\.jsonc?|sgconfig\.ya?ml|ruff\.toml|\.golangci\.ya?ml|clippy\.toml|\.?rustfmt\.toml|mypy\.ini|pyrightconfig\.json|tsconfig\.json|knip\.jsonc?|\.markdownlint[\w.-]*)$/ },
  { group: "入口", pattern: /(^|\/)(Cargo\.toml|go\.mod|pyproject\.toml)$|^(Makefile|justfile|Taskfile\.ya?ml|docker-compose\.ya?ml|compose\.ya?ml|Procfile)$|(^|\/)playwright\.config\.[cm]?[jt]s$|(^|\/)vite(st)?\.config\.[cm]?[jt]s$/ },
]

function parseArgs(argv) {
  const args = { paths: [], since: "6.months", top: 15 }
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]
    if (flag === "--since") args.since = argv[++i]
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
const topDir = (path) => path.split("/").slice(0, -1).slice(0, 2).join("/") || "."
const byCountDesc = (a, b) => b[1] - a[1]

function readText(path) {
  try {
    if (statSync(path).size > MAX_FILE_BYTES) return null
    const text = readFileSync(path, "utf8")
    return text.includes("\0") ? null : text
  } catch {
    return null
  }
}

function scanSuppressions(files, top) {
  const hits = SUPPRESSIONS.map(() => new Map())
  const lintRules = new Map()
  for (const path of files) {
    if (!CODE.test(path) || GENERATED.test(path)) continue
    const text = readText(path)
    if (!text) continue
    text.split("\n").forEach((line, index) => {
      SUPPRESSIONS.forEach(({ pattern, only }, k) => {
        if (only && !only.test(path)) return
        if (!pattern.test(line)) return
        if (k === 0) {
          const m = line.match(LINT_RULE)
          for (const rule of (m?.slice(1).find(Boolean) ?? "（未写规则名）").split(/\s*,\s*/))
            lintRules.set(rule, (lintRules.get(rule) ?? 0) + 1)
        }
        const lines = hits[k].get(path) ?? []
        lines.push(index + 1)
        hits[k].set(path, lines)
      })
    })
  }
  const out = ["## 抑制与跳过", "", "种类\t处数\t文件\t目录"]
  const details = []
  SUPPRESSIONS.forEach(({ kind }, k) => {
    const entries = [...hits[k]]
    const total = entries.reduce((n, [, lines]) => n + lines.length, 0)
    out.push([kind, total, entries.length, new Set(entries.map(([p]) => topDir(p))).size].join("\t"))
    if (!total) return
    details.push("", kind + " 最多的文件：")
    for (const [path, lines] of entries.sort((a, b) => b[1].length - a[1].length).slice(0, top))
      details.push("  " + path + ":" + lines.slice(0, EXAMPLE_LINES).join(",") + "\t" + lines.length)
  })
  if (lintRules.size) {
    details.unshift("", "被豁免的 lint 规则：")
    details.splice(2, 0, ...[...lintRules].sort(byCountDesc).slice(0, top).map(([rule, n]) => "  " + rule + "\t" + n))
  }
  return [...out, ...details]
}

function ancestors(dir) {
  const dirs = [dir]
  while (dir !== ".") dirs.push((dir = dirname(dir)))
  return dirs
}

function scanIgnoredFixtures(files) {
  const refs = new Map()
  for (const path of files) {
    if (!TEST.test(path) || GENERATED.test(path)) continue
    const text = readText(path)
    if (!text) continue
    text.split("\n").forEach((line, index) => {
      for (const [, literal] of line.matchAll(STRING_PATH)) {
        const rel = literal.replace(/^\//, "").replace(/\/$/, "")
        const target = ancestors(dirname(path)).map((d) => join(d, rel)).find((c) => !c.startsWith("..") && existsSync(c))
        if (target && !GENERATED.test(target + "/") && !refs.has(target)) refs.set(target, path + ":" + (index + 1))
      }
    })
  }
  const out = ["## 测试依赖的被忽略路径", ""]
  if (!refs.size) return [...out, "无"]
  const ignored = spawnSync("git", ["check-ignore", "--stdin"], { input: [...refs.keys()].join("\n"), encoding: "utf8" }).stdout.split("\n").filter(Boolean)
  return [...out, ...(ignored.length ? ignored.map((t) => t + "\t引用于 " + refs.get(t)) : ["无"])]
}

function scanHistory(paths, since, top) {
  const log = git("log", "--since=" + since, "--no-merges", "--format=%x00%h%x09%s", "--name-only", "--", ...paths)
  const commits = log.split("\0").filter(Boolean).map((chunk) => {
    const [head, ...rest] = chunk.split("\n")
    const [hash, subject] = head.split("\t")
    return { hash, subject, files: rest.filter(Boolean) }
  })
  const type = (c) => c.subject.match(CONVENTIONAL)?.[1]?.toLowerCase()
  const reverts = commits.filter((c) => type(c) === "revert" || REVERT.test(c.subject))
  const isFix = (c) => (type(c) ? type(c) === "fix" || type(c) === "hotfix" : FIX.test(c.subject)) || FIXUP.test(c.subject)
  const fixes = commits.filter((c) => !reverts.includes(c) && isFix(c))
  const fixCounts = new Map()
  for (const c of fixes) for (const f of c.files) if (!GENERATED.test(f)) fixCounts.set(f, (fixCounts.get(f) ?? 0) + 1)
  const out = ["## 失误痕迹（" + since + "）", "", "非合并提交 " + commits.length + "，回滚 " + reverts.length + "，修复 " + fixes.length]
  if (reverts.length) {
    out.push("", "回滚：")
    for (const c of reverts.slice(0, top)) out.push("  " + c.hash + " " + c.subject + "\t" + c.files.slice(0, 4).join(" "))
  }
  if (fixes.length) {
    out.push("", "最近的修复：")
    for (const c of fixes.slice(0, top)) out.push("  " + c.hash + " " + c.subject)
    out.push("", "修复最多的文件：")
    for (const [f, n] of [...fixCounts].sort(byCountDesc).slice(0, top)) out.push("  " + f + "\t" + n)
  }
  return out
}

function readPackages(tracked) {
  const scripts = new Set()
  const deps = new Set()
  for (const path of tracked.filter((p) => /(^|\/)package\.json$/.test(p) && !GENERATED.test(p))) {
    try {
      const pkg = JSON.parse(readFileSync(path, "utf8"))
      Object.keys(pkg.scripts ?? {}).forEach((s) => scripts.add(s))
      for (const field of ["dependencies", "devDependencies", "peerDependencies"]) Object.keys(pkg[field] ?? {}).forEach((d) => deps.add(d))
    } catch {}
  }
  return { scripts, deps }
}

function claimsRepoPath(token, fileDir, deps) {
  if (!FILE_EXT.test(token) && !token.endsWith("/")) return false
  const first = token.replace(/^\.\//, "").split("/")[0]
  if (first === ".." || deps.has(first)) return false
  return existsSync(first) || existsSync(join(fileDir, first))
}

function staleReferences(path, text, tracked, { scripts, deps }) {
  const fileDir = dirname(path)
  const stale = new Set()
  const spans = [...text.matchAll(/`([^`\n]+)`/g)].map((m) => m[1].trim())
  const links = [...text.matchAll(/\]\(([^)\s#]+)(#[^)]*)?\)/g)].map((m) => m[1]).filter((l) => !/^[a-z]+:/i.test(l))
  for (const token of [...spans, ...links]) {
    if (!PATH_TOKEN.test(token) || !claimsRepoPath(token, fileDir, deps)) continue
    const clean = token.replace(/\/$/, "").replace(/^\.\//, "")
    if (!existsSync(clean) && !existsSync(join(fileDir, clean))) stale.add(token)
  }
  if (scripts.size)
    for (const span of spans)
      for (const [, runner, name] of span.matchAll(COMMAND)) {
        const direct = runner === "pnpm" || runner === "yarn" || runner === "bun"
        if (direct && PM_BUILTINS.has(name)) continue
        if (!scripts.has(name)) stale.add(runner + " " + name)
      }
  return [...stale]
}

function scanInstructions(files, tracked) {
  const skillDirs = files.filter((p) => /(^|\/)SKILL\.md$/.test(p)).map(dirname)
  const direct = files.filter((p) => INSTRUCTION.test(p) || (p.endsWith(".md") && skillDirs.some((d) => p.startsWith(d + "/"))))
  const linked = direct.flatMap((p) => {
    const text = readText(p) ?? ""
    return [...text.matchAll(/[`(]([\w.\/-]+\.md)[`)#]/g)].map((m) => m[1]).flatMap((ref) => [ref, join(dirname(p), ref)])
  })
  const docs = [...new Set([...direct, ...linked.filter((ref) => files.includes(ref))])]
  const packages = readPackages(tracked)
  const out = ["## Agent 指令文件", ""]
  if (!docs.length) return [...out, "无"]
  let totalLines = 0
  let totalBytes = 0
  for (const path of docs) {
    const text = readText(path) ?? ""
    const lines = text.split("\n").length
    const bytes = statSync(path).size
    totalLines += lines
    totalBytes += bytes
    const stale = staleReferences(path, text, tracked, packages)
    const shown = stale.slice(0, STALE_SHOWN).join(" ") + (stale.length > STALE_SHOWN ? " 等 " + stale.length + " 处" : "")
    out.push(path + "\t" + lines + " 行\t" + bytes + " 字节" + (stale.length ? "\t引用不存在：" + shown : ""))
  }
  return [...out, "", "合计 " + docs.length + " 个文件，" + totalLines + " 行，" + totalBytes + " 字节"]
}

function scanGates(tracked) {
  const out = ["## 门禁与入口", ""]
  for (const { group, pattern } of GATES) {
    const found = tracked.filter((p) => pattern.test(p) && !GENERATED.test(p))
    out.push(group + "：" + (found.length ? found.slice(0, 8).join(" ") + (found.length > 8 ? " 等 " + found.length + " 个" : "") : "无"))
  }
  let hooksPath = ""
  try {
    hooksPath = git("config", "--get", "core.hooksPath").trim()
  } catch {}
  if (hooksPath) out.push("core.hooksPath：" + hooksPath)
  if (existsSync("package.json")) {
    try {
      const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts ?? {}
      out.push("根 package.json scripts：" + (Object.keys(scripts).join(" ") || "无"))
    } catch {}
  }
  return out
}

const args = parseArgs(process.argv.slice(2))
const root = git("rev-parse", "--show-toplevel").trim()
process.chdir(root)
const tracked = git("ls-files", "-z").split("\0").filter(Boolean)
const files = git("ls-files", "-z", "--", ...args.paths).split("\0").filter(Boolean)

const sections = [
  scanSuppressions(files, args.top),
  scanIgnoredFixtures(files),
  scanHistory(args.paths, args.since, args.top),
  scanInstructions(files, tracked),
  scanGates(tracked),
]
console.log(sections.map((s) => s.join("\n")).join("\n\n"))
