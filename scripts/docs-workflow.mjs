// The docs-import workflow's own steps (ADR 26-12-02-434). None of them runs
// discobox code; the import itself is import-docs.mjs --update. The workflow
// passes everything in the environment.
//
//   plan [release|main]      (DOCS_TARGET)
//     What to import: the latest stable discobox release if it is newer than
//     currentStable, or discobox main if it moved. Writes action, line, tag
//     and commit to $GITHUB_OUTPUT.
//   patch                    (DOCS_CHECKOUT, DOCS_PATCH)
//     After the import: stages it, writes it to DOCS_PATCH, sets `changed`,
//     and deletes the discobox checkout, so no later step can run it.
//   publish-check            (DOCS_PATCH, DOCS_BASE, DOCS_TARGET, DOCS_TAG, DOCS_COMMIT)
//     In a checkout at DOCS_BASE: applies the patch to the index, then checks
//     it pins what plan chose and changes one line's pages and entry only.
//   push                     (GH_TOKEN, APP_SLUG, DOCS_TARGET, DOCS_TAG, DOCS_COMMIT, RUN_URL)
//     Commits the index as the App and fast-forwards main to it, unless main
//     has moved past the commit the import was made against.
//   report                   (RESULT, STEP, DOCS_TARGET, DOCS_TAG, RUN_URL, GITHUB_TOKEN)
//     Opens or updates the one issue for a failed import, or closes it once a
//     run succeeds.
import { appendFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import {
  checkPublishChange,
  mainLine,
  manifestPath,
  parseStableTag,
  planRelease,
} from './docs-manifest.mjs'

const upstream = 'https://github.com/discobox-ai/discobox'
const api = process.env.GITHUB_API_URL ?? 'https://api.github.com'
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' })
const env = (name) => {
  const value = process.env[name]
  if (value === undefined) throw Error(`${name} is not set`)
  return value
}
const readManifest = () => JSON.parse(readFileSync(manifestPath, 'utf8'))

/** The commit a ref of discobox points at, peeling an annotated tag. */
function remoteCommit(ref) {
  const lines = git('ls-remote', upstream, ref, `${ref}^{}`).trim().split('\n').filter(Boolean)
  const refs = new Map(lines.map((line) => line.split('\t').reverse()))
  const commit = refs.get(`${ref}^{}`) ?? refs.get(ref)
  if (!commit) throw Error(`${upstream} has no ${ref}`)
  return commit
}

async function github(path, init = {}, token = process.env.GITHUB_TOKEN) {
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' }
  if (token) headers.authorization = `Bearer ${token}`
  const response = await fetch(`${api}${path}`, {
    ...init,
    headers: { ...headers, ...(init.body ? { 'content-type': 'application/json' } : {}) },
  })
  if (!response.ok)
    throw Error(`${init.method ?? 'GET'} ${path}: ${response.status} ${await response.text()}`)
  return response.status === 204 ? null : response.json()
}

function output(values) {
  for (const [key, value] of Object.entries(values)) {
    console.log(`${key}=${value}`)
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${key}=${value}\n`)
  }
}

async function plan(target = process.env.DOCS_TARGET) {
  const manifest = readManifest()
  if (target === 'release') {
    // releases/latest is the newest release that is neither a draft nor a
    // prerelease. A dispatch's payload is never read: it only means "look now".
    const latest = await github('/repos/discobox-ai/discobox/releases/latest')
    if (latest.draft || latest.prerelease) throw Error(`${latest.tag_name} is not a stable release`)
    const decision = planRelease(manifest, latest.tag_name)
    if (decision.action === 'none') {
      console.log(`Nothing to import: ${decision.reason}`)
      return output({ target, action: 'none', line: '', tag: latest.tag_name, commit: '' })
    }
    const commit = remoteCommit(`refs/tags/${latest.tag_name}`)
    return output({
      target,
      action: decision.action,
      line: decision.line,
      tag: latest.tag_name,
      commit,
    })
  }
  if (target === mainLine) {
    const main = manifest.versions.find((v) => v.line === mainLine)
    if (!main) throw Error('The manifest has no main line to refresh')
    const commit = remoteCommit('refs/heads/main')
    const action = commit === main.commit ? 'none' : 'refresh'
    if (action === 'none') console.log(`Nothing to import: main is still ${commit}`)
    return output({ target, action, line: mainLine, tag: '', commit })
  }
  throw Error('Usage: docs-workflow.mjs plan release|main')
}

const importPaths = [
  'src/data/docs-versions.json',
  'src/content/docs/docs',
  'public/docs-attribution',
]

function patch() {
  const checkout = env('DOCS_CHECKOUT')
  git('add', '-A', '--', ...importPaths)
  const changed = git('diff', '--cached', '--name-only').trim() !== ''
  if (changed) {
    writeFileSync(env('DOCS_PATCH'), git('diff', '--cached', '--binary'))
    console.log(git('diff', '--cached', '--stat'))
  } else console.log('The import changed nothing')
  rmSync(checkout, { recursive: true, force: true })
  output({ changed })
}

function publishCheck() {
  const base = env('DOCS_BASE')
  const target = env('DOCS_TARGET')
  const tag = env('DOCS_TAG')
  const commit = env('DOCS_COMMIT')
  if (!/^[a-f0-9]{40}$/.test(base) || !/^[a-f0-9]{40}$/.test(commit))
    throw Error('DOCS_BASE and DOCS_COMMIT must be full commit ids')
  if (git('rev-parse', 'HEAD').trim() !== base) throw Error(`The checkout is not at ${base}`)
  if (git('status', '--porcelain').trim()) throw Error('The checkout is not clean')
  git('apply', '--index', env('DOCS_PATCH'))
  const before = JSON.parse(git('show', `${base}:${manifestPath}`))
  const after = readManifest()
  // --raw -z: ":old-mode new-mode old-sha new-sha status\0path\0" per change.
  const fields = git('diff', '--cached', '--raw', '-z', '--no-renames', base).split('\0')
  const changes = []
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const [, mode] = fields[i].slice(1).split(' ')
    changes.push({ path: fields[i + 1], mode: mode === '000000' ? '' : mode })
  }
  if (!changes.length) throw Error('The patch changes nothing')
  const line = checkPublishChange(before, after, changes)
  const entry = after.versions.find((v) => v.line === line)
  if (entry.commit !== commit) throw Error(`The patch pins ${entry.commit}, not ${commit}`)
  if (target === mainLine) {
    if (line !== mainLine) throw Error(`A main refresh changed ${line}`)
  } else {
    const release = parseStableTag(tag)
    if (target !== 'release' || !release) throw Error(`Not a stable release: ${tag}`)
    if (line !== release.line || entry.tag !== tag || entry.version !== tag)
      throw Error(`The patch pins ${line} at ${entry.tag}, not ${tag}`)
    if (planRelease(before, tag).action === 'none') throw Error(`${tag} is not newer than main's`)
  }
  console.log(`The patch imports ${line} at ${commit}, and changes only its pages and entry`)
}

async function push() {
  const token = env('GH_TOKEN')
  const slug = env('APP_SLUG')
  const target = env('DOCS_TARGET')
  const tag = env('DOCS_TAG')
  const commit = env('DOCS_COMMIT')
  const base = git('rev-parse', 'HEAD').trim()
  const repository = env('GITHUB_REPOSITORY')
  const { id } = await github(`/users/${encodeURIComponent(`${slug}[bot]`)}`, {}, token)
  const subject =
    target === mainLine
      ? `docs: refresh the main manual to discobox ${commit.slice(0, 12)}`
      : `docs: import the discobox ${tag} manual`
  execFileSync(
    'git',
    [
      '-c',
      `user.name=${slug}[bot]`,
      '-c',
      `user.email=${id}+${slug}[bot]@users.noreply.github.com`,
      'commit',
      '-q',
      '-m',
      subject,
      '-m',
      `discobox ${tag || 'main'} at ${commit}, imported by ${env('RUN_URL')}`,
    ],
    { stdio: 'inherit' },
  )
  // The token goes to git in a header for this one command, never in a URL
  // or the repository's config.
  const auth = Buffer.from(`x-access-token:${token}`).toString('base64')
  const remote = `${process.env.GITHUB_SERVER_URL ?? 'https://github.com'}/${repository}.git`
  const withToken = (...args) =>
    execFileSync('git', ['-c', `http.extraHeader=Authorization: Basic ${auth}`, ...args], {
      encoding: 'utf8',
    })
  const head = withToken('ls-remote', remote, 'refs/heads/main').split('\t')[0]
  if (head !== base) {
    console.log(`main moved from ${base} to ${head}: nothing pushed, the next run imports again`)
    return
  }
  withToken('push', '-q', remote, 'HEAD:refs/heads/main')
  console.log(`Pushed ${git('rev-parse', 'HEAD').trim()} to main`)
}

// Why each step of the workflow fails, for the issue a failed run opens.
const steps = {
  plan: 'Choosing what to import failed: reading the latest release or discobox main, or a release the importer does not take on its own (a line already in the manifest that is not the current stable line).',
  update:
    'Importing failed: the upstream page set differs from the line’s mapping (a page added, removed or renamed needs mapping in a reviewed PR), a page links somewhere unmapped, or upstream `go tool task docs:check` failed.',
  patch: 'Writing the import as a patch failed, in this repository’s `docs:patch`.',
  import:
    'A step of the import job outside the import and the checks failed: checking out discobox, installing Go or the site’s dependencies, or uploading the patch.',
  publish:
    'A step of the publish job outside its checks and push failed: checking out the site, downloading the patch, or installing the site’s dependencies.',
  'check-docs':
    'The imported pages failed `pnpm run check:docs`: a stable line’s pages read as prerelease documentation (fix the wording upstream), or the snapshot is inconsistent.',
  check: 'The site’s `pnpm run check` failed with the imported pages.',
  test: 'The site’s `pnpm run test` failed with the imported pages.',
  build:
    '`SITE_PREVIEW=true pnpm run build` failed with the imported pages: a broken link or anchor, or another build check.',
  'publish-check':
    'The publish job refused the patch: it changes something an import may not, or pins something other than what was planned.',
  'publish-build':
    'The publish job’s own `check:docs` and build, run without upstream code, failed.',
  push: 'Pushing the import to `main` failed.',
}

async function report() {
  const { RESULT, STEP, DOCS_TARGET: TARGET, DOCS_TAG: TAG, RUN_URL } = process.env
  const repo = env('GITHUB_REPOSITORY')
  if (!['release', mainLine].includes(TARGET)) throw Error(`Unknown target ${TARGET}`)
  const marker = `<!-- docs-import:${TARGET} -->`
  // Asked of GitHub by creator, so other issues and PRs never push this
  // workflow's own off the page.
  const open = (
    await github(`/repos/${repo}/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100`)
  ).filter(
    // Only the issues this workflow opened, as GITHUB_TOKEN's bot.
    (issue) =>
      !issue.pull_request &&
      issue.user?.login === 'github-actions[bot]' &&
      issue.body?.includes(marker),
  )
  const close = async (issue, body) => {
    await github(`/repos/${repo}/issues/${issue.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body }),
    })
    await github(`/repos/${repo}/issues/${issue.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ state: 'closed', state_reason: 'completed' }),
    })
    console.log(`Closed #${issue.number}`)
  }
  if (RESULT === 'success') {
    for (const issue of open) await close(issue, `A later docs import succeeded: ${RUN_URL}`)
    return
  }
  const why =
    steps[STEP] ?? 'The run failed at a step this report does not name; the run says which.'
  const subject =
    TARGET === mainLine
      ? 'discobox main'
      : /^v\d+\.\d+\.\d+$/.test(TAG ?? '')
        ? TAG
        : 'the latest release'
  const title = `Docs import failed: ${subject}`
  const stepMarker = `<!-- step:${steps[STEP] ? STEP : 'none'} -->`
  const body = [
    `The automatic docs import of ${subject} published nothing.`,
    '',
    why,
    '',
    `Run: ${RUN_URL}`,
    '',
    'The workflow retries on its schedule and closes this issue once an import succeeds. See README, Versioned product documentation, for the manual import.',
    '',
    marker,
    stepMarker,
  ].join('\n')
  const same = open.find((issue) => issue.title === title)
  for (const issue of open.filter((i) => i !== same))
    await close(issue, `Superseded by a failed import of ${subject}: ${RUN_URL}`)
  if (!same) {
    const issue = await github(`/repos/${repo}/issues`, {
      method: 'POST',
      body: JSON.stringify({ title, body }),
    })
    console.log(`Opened #${issue.number}`)
  } else if (!same.body.includes(stepMarker)) {
    // Failing again at the same step says nothing new; a different step does.
    await github(`/repos/${repo}/issues/${same.number}`, {
      method: 'PATCH',
      body: JSON.stringify({ body }),
    })
    await github(`/repos/${repo}/issues/${same.number}/comments`, {
      method: 'POST',
      body: JSON.stringify({ body: `It now fails at another step. ${why}\n\nRun: ${RUN_URL}` }),
    })
    console.log(`Updated #${same.number}`)
  } else console.log(`#${same.number} already reports this failure`)
}

const [command, ...args] = process.argv.slice(2)
if (command === 'plan') await plan(args[0])
else if (command === 'patch') patch()
else if (command === 'publish-check') publishCheck()
else if (command === 'push') await push()
else if (command === 'report') await report()
else throw Error('Usage: docs-workflow.mjs plan|patch|publish-check|push|report')
