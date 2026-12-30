import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')

// Renovate and repocheck's freshness rule read only the version in ci.yml, so
// a bump can leave package.json behind.
test('check:repo runs the repocheck version CI pins', async () => {
  const workflow = await read('.github/workflows/ci.yml')
  const pinned = workflow.match(
    /uses: \.\/\.github\/actions\/repocheck\s+with:\s+version: (\S+)/,
  )?.[1]
  const { scripts } = JSON.parse(await read('package.json'))
  const local = scripts['check:repo'].match(/\/repocheck@(\S+)/)?.[1]

  assert.ok(pinned, 'ci.yml pins a repocheck version')
  assert.equal(local, pinned, 'set the same repocheck version in package.json and ci.yml')
})
