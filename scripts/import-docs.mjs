// The versions manifest's checker and importer.
//
//   import-docs.mjs --check                        validate the manifest and every snapshot
//   import-docs.mjs CHECKOUT LINE                  import LINE at the commit the manifest pins
//   import-docs.mjs --update CHECKOUT release TAG  pin a stable release, check its pages, import it
//   import-docs.mjs --update CHECKOUT main         pin discobox main, check its pages, import it
//
// --update is the docs-import workflow's import step (ADR 26-12-02-434), and
// runs the same way in a terminal. The workflow passes its arguments as
// DOCS_CHECKOUT, DOCS_TARGET and DOCS_TAG.
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { resolve } from 'node:path'
import { createHash } from 'node:crypto'
import {
  checkPageSet,
  findPrereleaseWording,
  mainLine,
  manifestPath,
  pinMain,
  pinRelease,
  validateManifest,
} from './docs-manifest.mjs'
const hash = (s) => createHash('sha256').update(s).digest('hex')
const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
const outputs = validateManifest(manifest)
const usage =
  'Usage: pnpm import:docs CHECKOUT v0.19 | --update CHECKOUT release vX.Y.Z | --update CHECKOUT main'

/**
 * Imports one line from a checkout at its pinned commit. Writes the pages,
 * attribution and manifest, unless `onlyIfChanged` and no source changed.
 * @returns {boolean} whether anything was written
 */
function importLine(manifest, line, checkout, { onlyIfChanged = false } = {}) {
  const version = manifest.versions.find((v) => v.line === line)
  if (!version) throw Error(usage)
  const revision = git(checkout, 'rev-parse', 'HEAD')
  if (version.tag && git(checkout, 'rev-parse', `${version.tag}^{commit}`) !== revision)
    throw Error('Release tag does not match pinned revision')
  if (revision !== version.commit) throw Error(`Checkout must be at ${version.commit}`)
  if (git(checkout, 'status', '--porcelain')) throw Error('Upstream docs/CLI checkout is dirty')
  execFileSync('go', ['tool', 'task', 'docs:check'], { cwd: checkout, stdio: 'inherit' })
  // A source snapshot's pages carry its commit in their edit links, so a new
  // commit alone would rewrite every page. Its content is its sources.
  const sources = () =>
    JSON.stringify([
      version.files.map((f) => f.sourceHash),
      (version.attribution || []).map((f) => f.outputHash),
    ])
  const before = sources()
  const pending = []
  for (const file of version.files) {
    const source = readFileSync(resolve(checkout, file.source), 'utf8')
    let body = source.replace(/^# (.+)\n+/, '')
    body = body.replace(/\]\(([^)]+)\)/g, (match, target) => {
      if (/^(https?:|mailto:|#)/.test(target)) return match
      const [name, anchor = ''] = target.split('#')
      const mapped = version.files.find((f) => f.source === `docs/public/${name}`)
      if (!mapped) throw Error(`Unresolved link/asset ${target} in ${file.source}`)
      return `](/docs/${version.line}/${mapped.slug ? mapped.slug + '/' : ''}${anchor ? '#' + anchor : ''})`
    })
    const output = `---\ntitle: ${JSON.stringify(file.title)}\neditUrl: https://github.com/discobox-ai/discobox/edit/${version.commit}/${file.source}\n---\n\n${body}`
    pending.push([file.output, output])
    file.sourceHash = hash(source)
    file.outputHash = hash(output)
  }
  for (const file of version.attribution || []) {
    const source = readFileSync(resolve(checkout, file.source))
    pending.push([file.output, source])
    file.outputHash = hash(source)
  }
  if (onlyIfChanged && sources() === before) {
    console.log(`${line} at ${revision}: no source changed, nothing imported`)
    return false
  }
  for (const [outputPath, content] of pending) {
    mkdirSync(resolve(outputPath, '..'), { recursive: true })
    writeFileSync(outputPath, content)
  }
  writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n')
  console.log(`Imported ${version.line} at ${revision}`)
  return true
}

if (process.argv[2] === '--check') {
  for (const version of manifest.versions) {
    for (const file of [...version.files, ...(version.attribution || [])]) {
      if (hash(readFileSync(file.output)) !== file.outputHash)
        throw Error(`Snapshot changed: ${file.output}; reimport upstream`)
    }
    if (version.status !== 'stable') continue
    for (const file of version.files) {
      const found = findPrereleaseWording(readFileSync(file.output, 'utf8'))
      if (found.length)
        throw Error(
          `${file.output} is in stable line ${version.line} but reads as prerelease documentation; fix it upstream and import again:\n${found.join('\n')}`,
        )
    }
  }
  for (const file of readdirSync('src/content/docs/docs', { recursive: true })) {
    const path = `src/content/docs/docs/${file}`
    if (/\.mdx?$/.test(file) && !outputs.has(path)) throw Error(`Unmanifested manual page: ${path}`)
  }
  console.log('Documentation snapshot hashes, version metadata and stable wording verified')
} else if (process.argv[2] === '--update') {
  const env = process.env
  const [checkoutArg = env.DOCS_CHECKOUT, kind = env.DOCS_TARGET, tag = env.DOCS_TAG || undefined] =
    process.argv.slice(3)
  if (!checkoutArg || !['release', mainLine].includes(kind) || (kind === 'release') !== !!tag)
    throw Error(usage)
  const checkout = resolve(checkoutArg)
  const revision = git(checkout, 'rev-parse', 'HEAD')
  if (kind === 'release' && git(checkout, 'rev-parse', `${tag}^{commit}`) !== revision)
    throw Error(`The checkout is not at ${tag}`)
  const pinned =
    kind === mainLine ? pinMain(manifest, revision) : pinRelease(manifest, tag, revision)
  validateManifest(pinned.manifest)
  const version = pinned.manifest.versions.find((v) => v.line === pinned.line)
  const sources = readdirSync(resolve(checkout, 'docs/public'), { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
    .map((entry) => `docs/public/${entry.name}`)
  checkPageSet(version, sources)
  importLine(pinned.manifest, pinned.line, checkout, { onlyIfChanged: kind === mainLine })
} else {
  const checkout = resolve(process.argv[2] || process.env.DISCOBOX_REPO || '../discobox')
  importLine(manifest, process.argv[3], checkout)
}
