import { existsSync, readFileSync, statSync } from "node:fs"
import { relative, resolve } from "node:path"
import { countTokens } from "gpt-tokenizer"

import { isSource, repoFiles, report, ROOT } from "./lib/files.js"

const MAX_TOKENS = 5000
const SOFT_MAX_LINES = 500
const MAX_KILOBYTES = 500
const EXEMPT = new Set(["pnpm-lock.yaml"])

const staged = process.argv.slice(2).map((file) => relative(ROOT, resolve(file)))
const files = (staged.length ? staged : repoFiles()).filter(
  (file) => !EXEMPT.has(file) && existsSync(resolve(ROOT, file))
)

const violations = files.flatMap((file) => {
  const path = resolve(ROOT, file)
  const kilobytes = Math.ceil(statSync(path).size / 1024)
  if (kilobytes > MAX_KILOBYTES) return [`${file}: ${kilobytes} KB (max ${MAX_KILOBYTES})`]
  if (!isSource(file)) return []
  const text = readFileSync(path, "utf8")
  const lines = text.split("\n").length
  if (lines > SOFT_MAX_LINES) console.warn(`⚠ ${file}: ${lines} lines (soft max ${SOFT_MAX_LINES})`)
  const tokens = countTokens(text)
  return tokens > MAX_TOKENS ? [`${file}: ${tokens} tokens (max ${MAX_TOKENS})`] : []
})

report(
  violations,
  `${files.length} files are within the size limits`,
  "Split a source by job. Compress an asset or host it outside the repository."
)
