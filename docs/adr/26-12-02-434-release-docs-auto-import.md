# 26-12-02-434 — A discobox release's docs are imported and committed to main automatically

- **Status**: Accepted
- **Date**: 2026-12-02
- Accepted by the owner by merging #57, 2026-12-02
- Scope: [site #44](https://github.com/discobox-ai/site/issues/44); the
  import path of [site #33](https://github.com/discobox-ai/site/issues/33)
- Supersedes in part: [0001](0001-docs-and-blog.md), the rule that future
  automation "still produce a reviewed PR, rather than push directly to site
  main", and the rule that the versions manifest is not inferred "from a live
  release API"
- Amends: [0002](0002-main-docs-line.md), its refresh-PR publication path

## Context

Each discobox release reaches discobox.ai by hand. Someone checks out
discobox at the tag, edits the line's `version`, `tag` and `commit` in
`src/data/docs-versions.json`, runs `pnpm import:docs CHECKOUT v0.19`, and
opens a PR (README, Versioned product documentation; `docs/DESIGN.md`).
v0.19.1 went through that (#39, #40). v0.19.2 and v0.19.3 have been tagged
since and the manifest still pins v0.19.1 (`3f47653`): nothing notices.

What the code does today, at `005f5df`:

- `scripts/import-docs.mjs` imports only a line already in the manifest
  (`manifest.versions.find(v => v.line === argv[3])`) and refuses a checkout
  whose `HEAD` isn't the manifest's `commit` or whose tag doesn't resolve to
  it. It runs upstream `go tool task docs:check` in the checkout, so it
  executes product code and needs Go. It copies the allowlisted
  `docs/public/*.md` pages and `LICENSE`/`NOTICE`, rewrites links, fails on an
  unmapped relative link, and rewrites the manifest's hashes.
- The validator in the same script requires `currentStable` to name a
  `stable` line, a stable line to carry an exact non-prerelease tag, and every
  manual page under `src/content/docs/docs/` to be in the manifest.
- `.github/workflows/ci.yml` runs on PRs and pushes to `main`, with
  `contents: read`. There is no other workflow, and none with Go except
  `repocheck`.
- `main` is the trunk and deploys preview.discobox.ai; production is `prod`,
  a branch only ever moved to a commit on `main` by a person (README,
  Deploying; root `DESIGN.md`). There is no `preview` branch.
- The root `REVIEW.md` requires a search for prerelease or development wording
  before a line is marked `stable` or `currentStable` moves: v0.19.0 shipped
  with such wording.

ADR 0001 made imports manual and required any later automation to open a
reviewed PR and never infer the manifest from a release API. ADR 0002
(Proposed) automates the `/docs/main` line but still through a refresh PR.
The owner wants a release's docs on the site with no approval step: review
is for real site changes (content, design), not mechanical docs imports.

Owner decisions on #44 (2026-12-01 and 2026-12-02): an import commits to
`main` with no PR, so it is live on preview; production moves only when a
person moves `prod`. One importer and workflow serves the release lines and
the main line. It is triggered both by a dispatch from discobox's release
workflow and by an hourly schedule here. A new minor line is imported
automatically too.

## Decision

### Trigger

One workflow in this repository, `docs-import`, runs on:

- `repository_dispatch` (type `discobox-release`), sent by discobox's release
  workflow after it marks a release latest;
- `schedule`, hourly, which catches a dispatch that was never sent or failed;
- `workflow_dispatch`, for a person to run it.

Every run decides what to do from public state alone. It reads
`GET repos/discobox-ai/discobox/releases/latest` (which excludes drafts and
prereleases) and ignores the dispatch payload: a dispatch only means "look
now". It acts only when the latest release's tag is a plain `vX.Y.Z` (no
prerelease suffix) newer than the version `currentStable` pins. An equal or
older tag does nothing, so the dispatch and the schedule racing each other
import once. A patch to a line other than the latest one (a backport) is not
imported automatically; it stays the manual process.

The dispatch credential lives in discobox. It belongs to an identity distinct
from the publishing App below and is not in `main`'s bypass list, so even
though `repository_dispatch` needs `contents: write`, it cannot change `main`.
Sending the dispatch is a change in discobox-ai/discobox, filed there by the
implementation; until it ships, the schedule alone meets the hourly bound.

### What an import changes

- **Patch release of the current line** (v0.19.1 → v0.19.3): set the line's
  `version`, `tag` and the tag's full `commit`, then run the importer.
- **New minor line** (v0.19 → v0.20.0): add a `v0.20` entry whose `files` and
  `attribution` copy the previous current line's mapping with the line
  rewritten in each `output`, `status: stable`, the new tag and commit, and
  the same `generator`. Run the importer for it, then move `currentStable`
  and `defaultVersion` to it. The previous line stays published at its URLs
  with its `status` unchanged; marking it `unsupported` is a reviewed PR.
- **Page set check**: before importing either kind, compare the checkout's
  `docs/public/*.md` with the line's mapping. Any page added, removed or
  renamed upstream fails the import: a new page needs a title, slug and place
  in the sidebar that only a person can give it, in a reviewed PR.

`scripts/import-docs.mjs` grows these as package.json scripts that run the
same way in a terminal: resolving a release into the manifest (new commit,
or new line from the previous mapping) and checking the page set. The
existing import step and validator stay as they are.

### Import job: no write access

The import job executes product code, so it holds no credential that can
write anything: `contents: read`, `persist-credentials: false`, no secrets.
It checks out site `main` and discobox at the tag, installs Go, and runs the
steps above. Then it fails on prerelease or development wording in the
imported pages (the `REVIEW.md` rule, now checked by a script rather than by
eye), runs `pnpm run check`, `pnpm run test` and
`SITE_PREVIEW=true pnpm run build`. Its only output is a patch artifact plus
the `main` commit it was made against. Partial output is never published.

### Publish job: one narrowly scoped credential

A separate job, run only when the import job succeeds, holds the publishing
credential: a GitHub App with `contents: write` on this repository only,
listed as the one bypass actor on `main`'s branch protection. It never checks
out or runs discobox. It:

1. checks out the `main` commit the patch was made against, with site's own
   code only;
2. refuses a patch touching anything other than `src/data/docs-versions.json`,
   `src/content/docs/docs/<line>/**` and `public/docs-attribution/<line>/**`
   for the imported line;
3. applies it and re-runs `pnpm run check:docs` and
   `SITE_PREVIEW=true pnpm run build`, because the import job's own results
   can't be trusted once it has run product code;
4. commits as the App, with the tag and commit in the message, and pushes as
   a fast-forward of that `main` commit. If `main` moved meanwhile, the push
   is refused and the next run imports again on the new head.

The push triggers `ci.yml` on `main` and Workers Builds deploys preview.
Production gets the import with the next `prod` move, like any other commit
on `main`. A revert of the import commit restores the previous snapshot, as
before.

### When it can't

A failed import or publish publishes nothing and opens one issue, titled for
the release, or comments on the open one for the same release. It says which
step failed and links the run: a changed page set, an unmapped link, upstream
`docs:check`, prerelease wording, a site check, or a patch outside the
allowed paths. Creating the issue is a third job with `issues: write` only,
which runs no import code. A later run that succeeds closes it.

### The main line (#33)

The `/docs/main` line uses the same workflow, importer and publish job, and so
commits to `main` without a refresh PR: this replaces 0002's "opens or
updates one refresh PR targeting preview". Its trigger is the schedule only;
it resolves discobox `main` to one SHA, keeps `tag: null` and `prerelease`,
and its allowed paths are its own line's. Everything else in 0002 (noindex,
search scope, labels) stands.

### What stays reviewed

Blog posts, layouts, navigation, the importer itself, a new page in a line's
mapping, a line's support status, and every other site change still go
through PRs into `main`. The App's credential is used by this workflow alone.

## Alternatives rejected

| Option                                                         | Reason to reject                                                                                                                         |
| -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Keep 0001's reviewed import PR, merged by a bot                | A PR nobody reads is a commit with extra steps, and needs a merge credential anyway. The owner wants no approval step.                   |
| Commit and move `prod` too, when checks pass                   | Owner decision: production waits for a person moving `prod`, as every other change does.                                                 |
| Schedule only, or dispatch only                                | Schedule alone lags up to an hour; dispatch alone misses a release whose dispatch failed. Both together cost one credential in discobox. |
| Trust the dispatch payload's tag                               | Whoever holds the credential could then pick what is imported. Re-reading `releases/latest` makes the payload irrelevant.                |
| Import a new minor line only by hand                           | The owner wants new lines automatic. The page-set check keeps the case that needs a person (a new or removed page) manual.               |
| Import and publish in one job                                  | That job would run upstream code with a credential that can write `main`.                                                                |
| Build a fresh manifest entry from `docs/public` for a new line | Titles, slugs and order aren't upstream data; copying the previous line's mapping is the only source that a person already reviewed.     |

## Consequences

The site's docs follow each release within about an hour on preview, with
no person involved, and reach production with the next `prod` move. A
release the importer can't take leaves one issue instead of a silent lag.

Required outside the code, by the owner: the GitHub App and its bypass of
`main`'s protection, and the dispatch credential in discobox. A
change to discobox's release workflow sends the dispatch.

`main` now carries commits no person reviewed, limited by path and by the
site's own checks run without product code. A reviewer of an importer or
workflow change checks that the publish job still runs no upstream code and
still refuses other paths.

On acceptance, 0001's status gains a note that these two rules are superseded
by this record, and 0002 is updated to point at this publication path before
it is accepted. `README.md`'s refresh instructions and `docs/DESIGN.md`
describe the automatic path, with the manual one kept for backports and for
lines whose page set changed.

Left to implementation: the exact wording list for the prerelease check, the
issue's title format, the main line's cadence (hourly would commit on every
upstream change), and whether discobox calls `workflow_dispatch` (needing
only `actions: write`) instead of `repository_dispatch`, if the owner prefers
the narrower credential.
