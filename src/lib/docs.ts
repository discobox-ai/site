import manifest from '../data/docs-versions.json'

/**
 * The versioned manual's lines and how each is named. The main line is a
 * snapshot of discobox's main branch (ADR 0002): never the default, never in
 * the default search, never indexed, and always labelled unreleased with the
 * commit it was taken at.
 */
export type DocsLine = (typeof manifest.versions)[number]

export const mainLine = 'main'

export const isMain = (line: DocsLine) => line.line === mainLine

/** The line a docs content entry belongs to, from its id (`docs/v0.19/cli`). */
export function lineOf(id: string): DocsLine | undefined {
  return manifest.versions.find((v) => id === `docs/${v.line}` || id.startsWith(`docs/${v.line}/`))
}

/** `unreleased — main @ <sha>`, the main line's banner and search label. */
export const unreleasedLabel = (line: DocsLine) => `unreleased — main @ ${line.commit.slice(0, 12)}`

/** The line as the picker and search results name it. */
export const lineLabel = (line: DocsLine) =>
  isMain(line) ? 'main · unreleased' : `${line.line} · ${line.status}`

/** The released lines: those default and all-versions search cover. */
export const releasedLines = manifest.versions.filter((v) => !isMain(v))
