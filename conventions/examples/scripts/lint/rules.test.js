import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { ROOT } from "../lib/files.js"

const STRICT = JSON.stringify({ compilerOptions: { strict: true, target: "es2024" } })

function lint(source) {
  const directory = mkdtempSync(join(tmpdir(), "lint-sample-"))
  try {
    const file = join(directory, "sample.ts")
    writeFileSync(file, source)
    writeFileSync(join(directory, "tsconfig.json"), STRICT)
    const { status, stdout, stderr } = spawnSync("pnpm", ["exec", "vp", "lint", file], {
      cwd: ROOT,
      encoding: "utf8",
    })
    return { status, output: stdout + stderr }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

const REJECTED = {
  "consistent-type-assertions": `export const port = JSON.parse("1") as number`,
  "no-non-null-assertion": `export const size = (name: string | null) => name!.length`,
  "switch-exhaustiveness-check": `export function label(kind: "a" | "b") {
  switch (kind) {
    case "a":
      return 1
  }
  return 0
}`,
  "no-unnecessary-condition": `export const read = (name: string) => (name === null ? "" : name)`,
  "no-floating-promises": `export function start() {
  Promise.resolve(1)
}`,
  "no-comments": `// adds one
export const next = (count: number) => count + 1`,
  "no-silent-catch": `export function load(read: () => void) {
  try {
    read()
  } catch {}
}`,
}

for (const [rule, source] of Object.entries(REJECTED)) {
  await test(`rejects ${rule}`, () => {
    const { status, output } = lint(source)
    assert.equal(status, 1, output)
    assert.ok(output.includes(rule), output)
  })
}

await test("rejects an empty promise catch", () => {
  const { status, output } = lint(
    `export const run = (task: Promise<void>) => task.catch(() => {})`
  )
  assert.equal(status, 1, output)
  assert.match(output, /no-silent-catch/)
})

await test("allows as const, a reported error, a fallback, a reasoned exemption and @deprecated", () => {
  const { status, output } = lint(`export const KINDS = ["a", "b"] as const

export function load(read: () => string, log: (error: unknown) => void) {
  try {
    return read()
  } catch (error) {
    log(error)
  }
  return ""
}

export function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** @deprecated use size */
export const oldSize = 1

// oxlint-disable-next-line typescript/no-non-null-assertion -- the caller checked it
export const size = (name: string | null) => name!.length
`)
  assert.equal(status, 0, output)
})

await test("warns about complexity without failing", () => {
  const branches = Array.from({ length: 11 }, (_, n) => `  if (n === ${n}) return ${n + 1}`).join(
    "\n"
  )
  const { status, output } = lint(`export function pick(n: number) {\n${branches}\n  return 0\n}\n`)
  assert.equal(status, 0, output)
  assert.match(output, /complexity/)
})
