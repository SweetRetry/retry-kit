import { dirname } from "node:path"

import { isSource, repoFiles, report } from "./lib/files.js"

const MAX_FILES = 10
const FINDABLE_BY_NAME = new Set(["packages/ui/src/components"])
const APP_DIRECTORY = /^(?:apps\/[^/]+\/)?src\/([^/]+)\//
const APP_DIRECTORIES = new Set([
  "routes",
  "features",
  "components",
  "hooks",
  "lib",
  "effects",
  "server",
])

const sources = repoFiles().filter(isSource)

const crowded = [...Map.groupBy(sources, (file) => dirname(file))]
  .filter(([directory, files]) => files.length > MAX_FILES && !FINDABLE_BY_NAME.has(directory))
  .map(([directory, files]) => `${directory}: ${files.length} files (max ${MAX_FILES})`)

const misplaced = sources
  .filter((file) => {
    const directory = file.match(APP_DIRECTORY)?.[1]
    return directory && !APP_DIRECTORIES.has(directory)
  })
  .map((file) => `${file}: not in ${[...APP_DIRECTORIES].join(", ")}`)

report(
  [...crowded, ...misplaced],
  "source directories are organized",
  "Group files by job in sub-folders. Exempt a directory only when its files are parallel and found by name."
)
