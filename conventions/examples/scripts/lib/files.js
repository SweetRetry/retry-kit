import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { resolve } from "node:path"

export const ROOT = resolve(import.meta.dirname, "../..")

const GENERATED = /\.(?:gen|d)\.ts$/

export const isSource = (file) => /\.(?:ts|tsx|js|jsx)$/.test(file) && !GENERATED.test(file)

export const repoFiles = () =>
  execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
    cwd: ROOT,
    encoding: "utf8",
  })
    .split("\0")
    .filter((file) => file && existsSync(resolve(ROOT, file)))

export function report(violations, success, hint) {
  if (violations.length === 0) {
    console.log(`✓ ${success}`)
    return
  }
  for (const violation of violations) console.error(`✗ ${violation}`)
  console.error(hint)
  process.exitCode = 1
}
