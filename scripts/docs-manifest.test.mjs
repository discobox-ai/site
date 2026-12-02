import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  checkPageSet,
  checkPublishChange,
  compareTags,
  findPrereleaseWording,
  pinMain,
  pinRelease,
  planRelease,
  validateManifest,
} from './docs-manifest.mjs'

const entry = (line, extra = {}) => ({
  line,
  version: `${line}.1`,
  tag: `${line}.1`,
  commit: 'a'.repeat(40),
  status: 'stable',
  generator: { command: 'go tool task docs:generate' },
  files: [
    {
      source: 'docs/public/index.md',
      output: `src/content/docs/docs/${line}/index.md`,
      slug: '',
      title: `Discobox ${line} manual`,
      sourceHash: 's1',
      outputHash: 'o1',
    },
    {
      source: 'docs/public/cli.md',
      output: `src/content/docs/docs/${line}/cli.md`,
      slug: 'cli',
      title: 'CLI reference',
      sourceHash: 's2',
      outputHash: 'o2',
    },
  ],
  attribution: [
    { source: 'LICENSE', output: `public/docs-attribution/${line}/LICENSE`, outputHash: 'l' },
  ],
  ...extra,
})
const main = () => ({
  ...entry('main'),
  version: 'main',
  tag: null,
  branch: 'main',
  status: 'prerelease',
})
const manifest = () => ({
  currentStable: 'v0.19',
  defaultVersion: 'v0.19',
  versions: [entry('v0.19'), main()],
})
const changes = (line, ...extra) => [
  { path: 'src/data/docs-versions.json', mode: '100644' },
  { path: `src/content/docs/docs/${line}/cli.md`, mode: '100644' },
  ...extra,
]

test('the main line is an untagged prerelease of the main branch, never the default', () => {
  validateManifest(manifest())
  for (const change of [
    (m) => (m.versions[1].tag = 'v0.19.1'),
    (m) => (m.versions[1].status = 'stable'),
    (m) => (m.versions[1].branch = 'dev'),
    (m) => (m.defaultVersion = 'main'),
    (m) => (m.currentStable = 'main'),
  ]) {
    const m = manifest()
    change(m)
    assert.throws(() => validateManifest(m))
  }
})

test('releases order by version, and only plain vX.Y.Z tags are stable', () => {
  assert.ok(compareTags('v0.19.10', 'v0.19.9') > 0)
  assert.ok(compareTags('v0.20.0', 'v0.19.9') > 0)
  assert.equal(compareTags('v0.19.1', 'v0.19.1'), 0)
  assert.throws(() => compareTags('v0.20.0-rc.1', 'v0.19.1'))
})

test('a release plans a patch, a new line, or nothing', () => {
  assert.deepEqual(planRelease(manifest(), 'v0.19.5'), { action: 'patch', line: 'v0.19' })
  assert.deepEqual(planRelease(manifest(), 'v0.20.0'), { action: 'new-line', line: 'v0.20' })
  assert.equal(planRelease(manifest(), 'v0.19.1').action, 'none')
  // An older patch is a backport: left to a person.
  assert.equal(planRelease(manifest(), 'v0.19.0').action, 'none')
  assert.throws(() => planRelease(manifest(), 'v0.20.0-rc.1'))
  const behind = manifest()
  behind.versions.unshift(entry('v0.20', { status: 'prerelease' }))
  assert.throws(() => planRelease(behind, 'v0.20.2'), /not the current stable line/)
})

test('a patch pins the current line and keeps its status and mapping', () => {
  const { manifest: next, line } = pinRelease(manifest(), 'v0.19.5', 'b'.repeat(40))
  assert.equal(line, 'v0.19')
  const v = next.versions[0]
  assert.deepEqual(
    [v.version, v.tag, v.commit, v.status],
    ['v0.19.5', 'v0.19.5', 'b'.repeat(40), 'stable'],
  )
  assert.deepEqual(v.files, manifest().versions[0].files)
  assert.equal(manifest().versions[0].tag, 'v0.19.1', 'the input is not changed')
})

test('a new minor line copies the mapping, comes first and becomes stable and default', () => {
  const { manifest: next, line } = pinRelease(manifest(), 'v0.20.0', 'c'.repeat(40))
  assert.equal(line, 'v0.20')
  validateManifest(next)
  assert.deepEqual(
    next.versions.map((v) => [v.line, v.status]),
    [
      ['v0.20', 'stable'],
      ['v0.19', 'stable'],
      ['main', 'prerelease'],
    ],
  )
  assert.equal(next.currentStable, 'v0.20')
  assert.equal(next.defaultVersion, 'v0.20')
  const [landing, cli] = next.versions[0].files
  assert.equal(landing.output, 'src/content/docs/docs/v0.20/index.md')
  assert.equal(landing.title, 'Discobox v0.20 manual')
  assert.equal(cli.slug, 'cli')
  assert.equal(next.versions[0].attribution[0].output, 'public/docs-attribution/v0.20/LICENSE')
  assert.deepEqual(next.versions[1], manifest().versions[0], 'the previous line is unchanged')
})

test('a main refresh pins only the main line', () => {
  const { manifest: next } = pinMain(manifest(), 'd'.repeat(40))
  assert.equal(next.versions[1].commit, 'd'.repeat(40))
  assert.deepEqual(next.versions[0], manifest().versions[0])
})

test('an upstream page added or removed fails the page-set check', () => {
  const v = entry('v0.19')
  checkPageSet(v, ['docs/public/cli.md', 'docs/public/index.md'])
  assert.throws(
    () => checkPageSet(v, ['docs/public/cli.md', 'docs/public/index.md', 'docs/public/boxd.md']),
    /not mapped: docs\/public\/boxd.md/,
  )
  assert.throws(
    () => checkPageSet(v, ['docs/public/index.md']),
    /missing upstream: docs\/public\/cli.md/,
  )
})

test('prerelease wording is found; prose about release candidates is not', () => {
  // v0.19.0's pages, as imported (discobox-ai/discobox#856).
  for (const text of [
    'This is the **v0.19 prerelease** manual.',
    '**Prerelease documentation.** This manual describes the v0.19 development',
    'This page describes the unreleased console.',
    'These commands are not yet released.',
  ])
    assert.equal(findPrereleaseWording(text).length, 1, text)
  for (const text of [
    'The edge installer includes release candidates and other prereleases. To',
    'release channel; it does not select an `-rc` tag. Stable and development',
    'Releases published before attestations were added, `v0.20.0-rc.1` and earlier,',
    'development build runs. "discobox admin server stage" does the download half on',
  ])
    assert.deepEqual(findPrereleaseWording(text), [], text)
})

test('publish accepts one line refreshed, within its own paths', () => {
  const base = manifest()
  const patch = pinRelease(base, 'v0.19.5', 'b'.repeat(40)).manifest
  assert.equal(checkPublishChange(base, patch, changes('v0.19')), 'v0.19')
  const refresh = pinMain(base, 'd'.repeat(40)).manifest
  assert.equal(checkPublishChange(base, refresh, changes('main')), 'main')
  const added = pinRelease(base, 'v0.20.0', 'c'.repeat(40)).manifest
  assert.equal(
    checkPublishChange(base, added, [
      ...changes('v0.20'),
      { path: 'public/docs-attribution/v0.20/LICENSE', mode: '100644' },
    ]),
    'v0.20',
  )
})

test('publish refuses anything else', () => {
  const base = manifest()
  const patch = () => pinRelease(base, 'v0.19.5', 'b'.repeat(40)).manifest
  const refuse = (next, list = changes('v0.19')) =>
    assert.throws(() => checkPublishChange(base, next, list))
  // Paths outside the line.
  refuse(patch(), changes('v0.19', { path: 'src/pages/index.astro', mode: '100644' }))
  refuse(patch(), changes('v0.19', { path: '.github/workflows/ci.yml', mode: '100644' }))
  refuse(patch(), changes('v0.19', { path: 'src/content/docs/docs/main/cli.md', mode: '100644' }))
  // An unmapped file inside the line's own directories.
  refuse(patch(), changes('v0.19', { path: 'src/content/docs/docs/v0.19/x.md', mode: '100644' }))
  refuse(
    patch(),
    changes('v0.19', { path: 'public/docs-attribution/v0.19/x.html', mode: '100644' }),
  )
  // A symlink or an executable.
  refuse(patch(), changes('v0.19', { path: 'src/content/docs/docs/v0.19/cli.md', mode: '120000' }))
  // Two lines, a status, a mapping, a removed line, a moved stable target.
  const two = patch()
  two.versions[1].commit = 'e'.repeat(40)
  refuse(two)
  const status = patch()
  status.versions[0].status = 'unsupported'
  refuse(status)
  const mapping = patch()
  mapping.versions[0].files[1].title = 'Commands'
  refuse(mapping)
  const removed = patch()
  removed.versions.pop()
  refuse(removed)
  const moved = pinMain(base, 'd'.repeat(40)).manifest
  moved.currentStable = null
  refuse(moved, changes('main'))
})
