// The versions manifest's rules, and the decisions the docs-import workflow
// makes from it (ADR 26-12-02-434). Pure functions over the parsed manifest:
// import-docs.mjs applies them to a checkout, docs-workflow.mjs to GitHub.

export const manifestPath = 'src/data/docs-versions.json'
export const mainLine = 'main'

// A stable release tag: vX.Y.Z with no prerelease suffix.
const stableTag = /^v(\d+)\.(\d+)\.(\d+)$/

/** @param {string} tag */
export function parseStableTag(tag) {
  const match = stableTag.exec(tag)
  if (!match) return null
  const [major, minor, patch] = match.slice(1).map(Number)
  return { major, minor, patch, line: `v${major}.${minor}` }
}

/** Orders two stable tags; throws on anything else. */
export function compareTags(a, b) {
  const x = parseStableTag(a)
  const y = parseStableTag(b)
  if (!x || !y) throw Error(`Not a stable release tag: ${x ? b : a}`)
  return x.major - y.major || x.minor - y.minor || x.patch - y.patch
}

/** Throws on the first rule the manifest breaks. */
export function validateManifest(manifest) {
  const lines = new Set()
  const outputs = new Set()
  for (const version of manifest.versions) {
    const main = version.line === mainLine
    if ((!main && !/^v\d+\.\d+$/.test(version.line)) || lines.has(version.line))
      throw Error('Invalid or duplicate release line')
    lines.add(version.line)
    if (
      !/^[a-f0-9]{40}$/.test(version.commit) ||
      !['prerelease', 'stable', 'unsupported'].includes(version.status)
    )
      throw Error('Invalid version metadata')
    if (main) {
      // The main line is a snapshot of discobox's main branch: never tagged,
      // never stable, and labelled by its branch.
      if (
        version.tag !== null ||
        version.status !== 'prerelease' ||
        version.branch !== mainLine ||
        version.version !== mainLine
      )
        throw Error('The main line is an untagged prerelease snapshot of the main branch')
    } else if (version.tag) {
      if (version.version !== version.tag)
        throw Error('Displayed product version must match its release tag')
      const release = /^v(\d+\.\d+)\.\d+(-[0-9A-Za-z.-]+)?$/.exec(version.tag)
      if (!release || `v${release[1]}` !== version.line)
        throw Error('Release tag must match its minor line')
      if (version.status === 'stable' && release[2])
        throw Error('Stable documentation cannot use a prerelease tag')
    } else if (version.status === 'stable')
      throw Error('Stable documentation requires an exact release tag')
    if (!version.files.some((f) => f.slug === '')) throw Error('Version landing page missing')
    for (const file of version.files) {
      if (!/^docs\/public\/[a-z-]+\.md$/.test(file.source) || !/^[a-z-]*$/.test(file.slug))
        throw Error('Invalid public source mapping')
      const expected = `src/content/docs/docs/${version.line}/${file.slug || 'index'}.md`
      if (file.output !== expected || outputs.has(file.output))
        throw Error('Invalid or duplicate output mapping')
      outputs.add(file.output)
    }
    for (const file of version.attribution || []) {
      if (
        !['LICENSE', 'NOTICE'].includes(file.source) ||
        file.output !== `public/docs-attribution/${version.line}/${file.source}`
      )
        throw Error('Invalid attribution mapping')
    }
  }
  if (!lines.has(manifest.defaultVersion)) throw Error('Default version missing')
  if (manifest.defaultVersion === mainLine) throw Error('The main line cannot be the default')
  if (
    manifest.currentStable &&
    !manifest.versions.some((v) => v.line === manifest.currentStable && v.status === 'stable')
  )
    throw Error('Stable target is not stable')
  return outputs
}

/**
 * What a release import does with the latest discobox release: nothing, a
 * patch of the current stable line, or a new minor line. Anything else (a
 * backport, a line that exists but isn't current) is left to a person.
 * @param {any} manifest
 * @param {string} tag `tag_name` of discobox's releases/latest
 */
export function planRelease(manifest, tag) {
  const release = parseStableTag(tag)
  if (!release) throw Error(`The latest release ${tag} is not a plain vX.Y.Z tag`)
  const current = manifest.versions.find((v) => v.line === manifest.currentStable)
  if (!current) throw Error('No current stable line to compare the release with')
  const order = compareTags(tag, current.tag)
  if (order <= 0) return { action: 'none', reason: `${current.tag} is already imported` }
  if (release.line === current.line) return { action: 'patch', line: release.line }
  if (manifest.versions.some((v) => v.line === release.line))
    throw Error(`${release.line} is in the manifest but is not the current stable line`)
  if (compareTags(`${release.line}.0`, `${current.line}.0`) < 0)
    throw Error(`${tag} is older than the current stable line ${current.line}`)
  return { action: 'new-line', line: release.line }
}

/**
 * Pins a stable release tag in a copy of the manifest: a patch updates the
 * current line, a new minor line copies the current line's mapping, is added
 * first, and becomes the stable and default line. The previous line keeps its
 * status and URLs.
 */
export function pinRelease(manifest, tag, commit) {
  const plan = planRelease(manifest, tag)
  if (plan.action === 'none') throw Error(`Nothing to import: ${plan.reason}`)
  const next = structuredClone(manifest)
  const current = next.versions.find((v) => v.line === next.currentStable)
  if (plan.action === 'patch') {
    Object.assign(current, { version: tag, tag, commit })
    return { manifest: next, line: current.line }
  }
  const line = plan.line
  const retarget = (output) => output.replace(`/${current.line}/`, `/${line}/`)
  const entry = {
    line,
    version: tag,
    tag,
    commit,
    status: 'stable',
    generator: structuredClone(current.generator),
    files: current.files.map((f) => ({
      source: f.source,
      output: retarget(f.output),
      slug: f.slug,
      title: f.title.replaceAll(current.line, line),
    })),
    attribution: (current.attribution || []).map((f) => ({
      source: f.source,
      output: retarget(f.output),
    })),
  }
  next.versions.splice(next.versions.indexOf(current), 0, entry)
  next.currentStable = line
  next.defaultVersion = line
  return { manifest: next, line }
}

/** Pins the main line to a commit of discobox's main branch. */
export function pinMain(manifest, commit) {
  const next = structuredClone(manifest)
  const main = next.versions.find((v) => v.line === mainLine)
  if (!main) throw Error('The manifest has no main line to refresh')
  main.commit = commit
  return { manifest: next, line: mainLine }
}

/**
 * The upstream public pages must be exactly the line's mapping: a page added,
 * removed or renamed upstream needs a title, slug and place in the sidebar
 * that only a person can give it.
 * @param {any} version the manifest entry
 * @param {string[]} sources the checkout's docs/public/*.md, as docs/public/name.md
 */
export function checkPageSet(version, sources) {
  const mapped = new Set(version.files.map((f) => f.source))
  const upstream = new Set(sources)
  const added = [...upstream].filter((s) => !mapped.has(s)).sort()
  const removed = [...mapped].filter((s) => !upstream.has(s)).sort()
  if (added.length || removed.length)
    throw Error(
      `The upstream page set differs from ${version.line}'s mapping` +
        (added.length ? `; not mapped: ${added.join(', ')}` : '') +
        (removed.length ? `; missing upstream: ${removed.join(', ')}` : '') +
        '. Map the pages in a reviewed PR.',
    )
}

// Wording that labels a manual as prerelease or development documentation.
// v0.19.0 was marked stable while its pages still called themselves "the v0.19
// prerelease manual" (discobox-ai/discobox#856). Mentions of release
// candidates, `-rc` tags or prerelease channels are ordinary product prose.
const prereleaseWording = [
  /\bv\d+\.\d+ (?:pre-?release|development)\b/i,
  /\bpre-?release (?:documentation|manual|docs|line|snapshot)\b/i,
  /\bdevelopment (?:documentation|manual|docs|revision|snapshot)\b/i,
  /\bunreleased\b/i,
  /\bnot (?:yet )?released\b/i,
]

/** Lines of a page that describe it as prerelease, as `line: text`. */
export function findPrereleaseWording(text) {
  return text
    .split('\n')
    .map((line, index) => [index + 1, line])
    .filter(([, line]) => prereleaseWording.some((pattern) => pattern.test(line)))
    .map(([number, line]) => `${number}: ${line.trim()}`)
}

const isEqual = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/**
 * What the publish job accepts from an import: one line's entry changed (or a
 * new release line added, made stable and default), and only that line's
 * pages, attribution and the manifest touched. Returns the line.
 * @param {any} base the manifest on the main commit the import was made against
 * @param {any} next the manifest after the patch
 * @param {{ path: string, mode: string }[]} changes every changed path, with its new mode ('' when deleted)
 */
export function checkPublishChange(base, next, changes) {
  validateManifest(next)
  const before = new Map(base.versions.map((v) => [v.line, v]))
  const after = new Map(next.versions.map((v) => [v.line, v]))
  const removed = [...before.keys()].filter((line) => !after.has(line))
  if (removed.length) throw Error(`An import cannot remove a line: ${removed.join(', ')}`)
  const changed = [...after.keys()].filter((line) => !isEqual(before.get(line), after.get(line)))
  if (changed.length !== 1)
    throw Error(`An import changes exactly one line; this one changes ${changed.length}`)
  const line = changed[0]
  const order = (m) => m.versions.map((v) => v.line).filter((l) => l !== line)
  if (!isEqual(order(base), order(next))) throw Error('An import cannot reorder other lines')
  const old = before.get(line)
  const entry = after.get(line)
  if (old) {
    for (const key of ['line', 'status', 'branch', 'generator'])
      if (!isEqual(old[key], entry[key])) throw Error(`An import cannot change ${line}'s ${key}`)
    const mapping = (v) =>
      v.files.map(({ source, output, slug, title }) => [source, output, slug, title])
    if (!isEqual(mapping(old), mapping(entry)))
      throw Error(`An import cannot change ${line}'s page mapping`)
    if (base.currentStable !== next.currentStable || base.defaultVersion !== next.defaultVersion)
      throw Error('A refresh of an existing line cannot move currentStable or defaultVersion')
  } else {
    if (line === mainLine || entry.status !== 'stable')
      throw Error('Only a stable release line can be added by an import')
    if (next.currentStable !== line || next.defaultVersion !== line)
      throw Error('A new release line becomes currentStable and defaultVersion')
  }
  // Only the files the manifest maps for this line: a page or attribution
  // file, written or (for a mapping the base had) deleted. Anything else in
  // the line's directories would be served unchecked.
  const outputs = (v) => (v ? [...v.files, ...(v.attribution || [])].map((f) => f.output) : [])
  const mapped = new Set([...outputs(entry), ...outputs(old)])
  for (const { path, mode } of changes) {
    if (path === manifestPath) continue
    if (!mapped.has(path)) throw Error(`An import of ${line} cannot change ${path}`)
    if (mode !== '' && mode !== '100644') throw Error(`${path} must be a regular file, not ${mode}`)
  }
  return line
}
