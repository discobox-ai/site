# discobox.ai

The [Discobox](https://github.com/discobox-ai/discobox) marketing site: an
[Astro](https://astro.build) static site.

## Commands

```bash
pnpm install
pnpm dev         # dev server on http://localhost:4321
pnpm build       # static build into dist/
pnpm check       # oxlint, formatting, TypeScript and Astro diagnostics
pnpm test:docs-header # after a build: the docs header at phone widths, in Chromium
pnpm sync:assets # re-sync the brand art and screenshots from the discobox repository
```

## The install scripts

`curl -sSfL https://discobox.ai | sh` and `irm https://discobox.ai/install.ps1 |
iex` are served by the one piece of code here, [`worker/index.ts`](worker/index.ts):
a Worker in front of the static assets that `wrangler.jsonc` runs for `/`,
`/install.sh`, and `/install.ps1` only. On `discobox.ai/` it answers curl, wget,
and PowerShell with a script and everyone else with the site. `edge.discobox.ai`
and `main.discobox.ai` answer the same three paths for their own channel, and
their `/` is the script to anything but PowerShell, browsers included.

The scripts are not in this repository. Each discobox release uploads its own,
stamped with the release it installs, and the Worker fetches them through the
asset mirror at `assets.discobox.ai`, or from GitHub alone for main builds,
which the mirror does not carry yet:

| Host               | Serves                                                                                                                  |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `discobox.ai`      | the newest stable release's installer (the mirror's `latest` alias)                                                     |
| `edge.discobox.ai` | the newest release's installer, prereleases included: the newer of the mirror's `latest` and `prerelease` aliases       |
| `main.discobox.ai` | the newest main build's installer: GitHub's latest release in `discobox-ai/discobox-main`, which holds only main builds |

Why it is shaped this way — and why the rules for `edge` must match the scripts'
own — is discobox's ADR 0109.

## Design language

The site follows discobox's design language, `assets/brand/LANGUAGE.md` in the
discobox repository: its colour roles, JetBrains Mono as the voice with IBM
Plex Sans for prose, the frame and band, and both themes. The tokens arrive as
`src/styles/tokens.css` with the brand art below, and `global.css` imports
them. Change a colour upstream in `tokens.json`, never here. Pictures of a
terminal carry `.theme-dark` and stay dark in the light theme.

## Brand assets and screenshots

The brand art and the screenshots are committed here so the site builds and
deploys on its own, but they are **copied, not authored**: the source of truth
is the [discobox](https://github.com/discobox-ai/discobox) repository, where the
mark and wordmark came out of Illustrator and the screenshots are captured from
a real run. Do not hand-edit these files — change them upstream and re-sync.

`pnpm sync:assets` does the sync. It needs a discobox checkout: set
`DISCOBOX_REPO`, or keep one beside this repository.

```
discobox: assets/brand/logo-purple.svg       -> src/assets/logo.svg
discobox: assets/brand/wordmark-gradient.svg -> src/assets/wordmark-gradient.svg
discobox: assets/brand/wordmark-white.svg    -> src/assets/wordmark-white.svg
discobox: assets/brand/wordmark-black.svg    -> src/assets/wordmark-black.svg
discobox: assets/brand/favicon.svg           -> public/favicon.svg
discobox: assets/brand/tokens.css           -> src/styles/tokens.css
discobox: cli/internal/tui/logo.json         -> src/data/logo.json
discobox: assets/screens/launcher.png        -> src/assets/screens/launcher.png
discobox: assets/screens/claude-code.png     -> src/assets/screens/claude-code.png
```

Only the shots the site places are copied; `assets/screens` upstream holds more
(the welcome screen, Codex, the tools menu, the review tool), and its README
there documents how a shot is retaken — it has to be a terminal that draws block
characters itself, or the mark comes out seamed.

> **Pending — both screenshots are to be retaken upstream.** Two reasons, and
> the retake should fix both at once:
>
> - They were captured from a checkout at `~/src/disco2`, so they publish that
>   path and a developer's shell prompt — a name that appears nowhere else here.
>   Capture from a checkout named `discobox`.
> - `⏵⏵` renders as two tofu boxes in both: before `(default)` in the launcher
>   shot, and before `bypass permissions on` in the Claude Code one. The capture
>   font has no U+23F5, and unlike the block characters the mark is drawn from,
>   that one is not something kitty draws itself — it needs a font that covers
>   it, or a `symbol_map U+23F5` in `kitty.conf` pointing at one that does.
>
> `pnpm sync:assets` picks the replacements up with no change on this side.

The two screenshots are the one thing here that is **not** copied byte for byte:
each is trimmed of the flat background the capture script frames it in, because
the site draws its own frame and would otherwise draw a second one around the
first. The amount is measured from the file on every sync rather than written
down here, so a retaken shot with different padding needs no change on this
side.

`sharp` is a dev dependency for those two: the sync trims with it, and Astro's
image pipeline needs it to emit the WebP the pages actually load. Astro declares
it as an _optional_ dependency of its own, which is the failure worth knowing
about — an optional dependency that does not install is skipped silently, and
the first sign of it is `MissingSharp` from `astro build`, or a 500 from the dev
server's `/_image` route with the pages showing alt text. Declaring it directly
turns that into an install-time failure. It needs no entry in
`pnpm-workspace.yaml`'s `allowBuilds`: neither `sharp` nor its `@img/*` platform
packages run an install script.

If the terminal mark itself changed, run `go tool task logo:cells` in discobox
first — that regenerates `logo.json` from the capture.

Two things about the cell data, and one about the wordmarks:

- **The terminal mark is cell data, not a capture.**
  `cli/internal/tui/logo.chars` is a terminal capture of the mark and is kept
  only as provenance: it paints with 16-color indices, which every terminal
  theme redefines, and builds its solid areas from inverse-video runs, which
  paint the glyph in whatever background the terminal happens to have.
  discobox's `scripts/logo-cells.mjs` resolves both into `logo.json` — runs of
  text carrying explicit RGB. The CLI renders that through lipgloss, which
  downsamples per terminal; `TerminalMark.astro` draws the same data as SVG
  rectangles, because the block characters are absent from most monospace fonts
  and per-glyph fallback drifts the columns. Neither side interprets ANSI.
- **`logo.json` lives in `src/data`, not `src/assets`**, because `src/assets`
  is Astro's image pipeline and cell data is not an image.
- **The wordmarks are loaded as `<img>`, never inlined.** They fill their type
  from an embedded `url(#linear-gradient)`, and that reference does not survive
  being parsed as HTML — the word comes out flat white. They also carry a
  `viewBox` and no `width`/`height`, so `Wordmark.astro` restates the viewBox
  ratio as an `aspect-ratio`; without it the image paints once and collapses.

> **Note:** the wordmark art currently reads _discobot_ — it was copied from
> that repository. Replace the two files upstream in discobox and run
> `pnpm sync:assets`; no code changes are needed. If the replacement has a
> different aspect ratio, update the `aspect-ratio` in `Wordmark.astro`.

## Deployment

The site is a **Cloudflare Worker serving static assets**. `wrangler.jsonc`
points `assets.directory` at `dist/`; `worker/index.ts` serves the install
scripts on the paths described above. Cloudflare Workers Builds watches the
repository through its git integration and builds and deploys pushes to
`main` and `prod`. GitHub Actions checks and builds pull requests through
`ci.yml`.

| Push   | Worker                | URL                                                |
| ------ | --------------------- | -------------------------------------------------- |
| `main` | `discobox-ai-preview` | [preview.discobox.ai](https://preview.discobox.ai) |
| `prod` | `discobox-ai`         | [discobox.ai](https://discobox.ai)                 |

The two targets are the top-level config and the `preview` environment in
`wrangler.jsonc`. Wrangler derives the preview Worker's name by appending the
environment, which is why it is `discobox-ai-preview` and not something set by
hand. Both set `workers_dev: false`, so neither is reachable at a
`*.workers.dev` URL — the custom domain is the only way in.

`public/_redirects` is part of the deploy too: Workers static assets reads it
from the build output and serves it as real redirects. The file in `public/`
holds one line, keeping `/security` — the URL the architecture page shipped
under first, and the one the upstream README still links — alive as a 301 to
`/architecture`. Nothing on this site links `/security` any more. The build
appends two more, sending `/docs` and `/docs/` to the current stable docs line
with a 302 (see [the docs design](docs/DESIGN.md)); the build check fails if
they disagree with the manifest.

Neither `pnpm dev` nor `pnpm preview` reads `_redirects`, so check it after a
build with Wrangler, which serves the built assets as the deploy does:
`pnpm exec wrangler dev --env preview --local`, then `curl -sI` the redirected
paths. The deployed check is preview.discobox.ai after a merge to `main`.

Any other branch deploys nowhere. Open a pull request into `main` and `ci.yml`
type-checks and builds it; it is served on preview.discobox.ai once merged.

### Deploying

`main` is the trunk: every PR targets it, and every merge deploys to
preview.discobox.ai. Production is `prod`, a branch used as a tag. Cloudflare
Workers Builds deploys on branch pushes, not tags, so the ref has to be a
branch, but nothing commits to it: it is only ever moved (force-updated) to a
commit already on `main`, never merged into and never the base of a PR.

To deploy, start a box that asks the owner for a credential that can move
`prod` and nothing else (plus reads). Once the owner grants it, the box moves
`prod` to the commit named, by default `main`'s head with green checks, and
stops: one move per box. Rolling back is the same move to an earlier commit
on `main`.

### Deployment configuration

Build settings and deployment credentials are managed in Cloudflare Workers
Builds, rather than GitHub repository secrets. Keep the Cloudflare build
settings aligned with `.node-version` and `packageManager` in `package.json`,
and use `SITE_PREVIEW=true` for preview builds so they stay out of search
indexes.

Fork pull requests get `ci.yml`; deployment happens when changes land on
`main` or `prod` is moved.

### The pnpm pin is not optional

`pnpm-workspace.yaml` uses `allowBuilds`, which is
[pnpm 11 syntax](https://pnpm.io/blog/releases/11.0) — it replaced
`onlyBuiltDependencies`. pnpm 10 does not recognise the key, so it silently
declines to run esbuild's install script and the build then fails somewhere
inside Astro looking for a binary that was never downloaded. In CI this is
handled by the managed pnpm action, which reads `packageManager` and
`devEngines.runtime` from `package.json`; keep `.node-version` aligned with
that runtime pin.

### History

The Worker was first created in the dashboard as **`discobot-ai`** — a typo,
made easier by `discobot.ai` being a real zone on the same account — and
`wrangler.jsonc` was then written to match it, so the site served from
`discobot-ai.acorn-io.workers.dev` with no custom domain attached. The rename
to `discobox-ai` created a new Worker; the old one is a separate script and has
to be deleted in the dashboard.

## Versioned product documentation

The public manual lives at `/docs/`, which redirects to the current stable
line (`currentStable` in `src/data/docs-versions.json`), today v0.20 under
`/docs/v0.20/`. `/docs/main/` is a snapshot of discobox's main branch: it is
labelled unreleased with its commit, never indexed, left out of the sitemap,
and searched only when the reader picks its scope.
The product repository owns the prose and generated CLI reference; edit links
on imported pages point to the pinned upstream source.

The `Docs import` workflow (`.github/workflows/docs-import.yml`) keeps the
snapshots current and commits them to `main` without a PR; they reach
production with the next move of `prod`:

- **Release lines**: hourly, and when discobox's release workflow sends a
  `discobox-release` `repository_dispatch`, it reads discobox's latest stable
  release. A newer patch of the current line updates that line. A new minor
  line copies the current line's page mapping, becomes `currentStable`, and
  leaves the previous line published with its label.
- **Main line**: daily, it imports discobox `main` when its public pages
  changed.

An import publishes nothing, and opens one issue saying why, when the
upstream page set differs from the line's mapping, a link is unmapped,
upstream `docs:check` fails, a stable line's pages read as prerelease
documentation, or the site's checks fail. The issue closes when a later run
succeeds. Run it by hand from the Actions tab (`workflow_dispatch`).

It needs, set up by the owner: a GitHub App with `contents: write` on this
repository only, the one bypass actor on `main`'s protection, with its id in
the `DOCS_IMPORT_APP_ID` variable and its private key in the
`DOCS_IMPORT_APP_PRIVATE_KEY` secret; and a credential in discobox that sends
the dispatch.

The same import runs in a terminal, from a clean discobox checkout with Go:

```bash
pnpm docs:plan release                                 # what the latest release would import
pnpm docs:update /path/to/discobox release v0.19.5     # checkout at that tag
pnpm docs:update /path/to/discobox main                # checkout at a main commit
```

What stays a reviewed PR into `main`: a page added, removed or renamed
upstream (map it in the line's `files`, with a title and slug, then
`pnpm import:docs /path/to/discobox LINE` at the line's pinned commit), a
backport to an older line, a line's support status, and the importer itself.
For the manual path, set the line's `version`, `tag` and `commit` in
`src/data/docs-versions.json`, run `pnpm import:docs /path/to/discobox LINE`
in a clean checkout at that commit, and open a PR. Normal site builds use only
committed inputs.

`pnpm check:docs` validates snapshot hashes and metadata, and that no stable
line's pages call themselves prerelease. `pnpm build` also
validates built manual links/anchors, canonical URLs, search metadata,
the main line's labels, noindex and sitemap omission, and index output.
`SITE_PREVIEW=true pnpm build` checks preview indexing rules.
`pnpm test:docs-header` drives the built docs in Chromium at 320, 360, 375 and 414 px
and checks the header stays one row; it needs a browser, so it runs in CI
after the build rather than inside it (`playwright-core install --only-shell
chromium` fetches one, or set `CHROMIUM` to a binary you have).
See [the docs design](docs/DESIGN.md) for release promotion and rollback.

## Blog

Blog posts live in `src/content/blog/*.md` and are reviewed through site PRs.
Required frontmatter: `title`, `description`, `author`, `slug`, `published`
(an ISO date) and `draft` (a boolean). `updated` is optional and cannot precede
`published`. Slugs use lowercase words separated by hyphens and must be
unique, including among drafts. Keep slugs stable after publication.

The listing is `/blog/`, posts use `/blog/<slug>/`, and the RSS feed is
`/blog/rss.xml`. Drafts and future-dated posts are omitted from every public
route and the feed, including preview builds. There is no private draft URL;
review drafts in the PR. A future date requires a new production build at or
after that date; it does not schedule a deploy. Production builds only when
`prod` moves, and moving it to the commit it already names pushes nothing, so
a post dated after the last deploy appears with the next `prod` move after its
date. Dates display in UTC.

To publish, verify the release and versioned docs links, finish the release
copy, set the publication date and `draft: false`, then open a PR. Preview
publishes after a human merges to `main`; moving `prod` to that commit
publishes to production through Cloudflare Workers Builds. The v0.19 post links
the line's first release and the tags page rather than naming a patch
release, and stays a draft until the owner publishes it.

## Repository checks

Run `pnpm run ci` and `pnpm run build` before opening a PR into `main`.
CI uses Depot runners for separate verify, check, test, build and repocheck
jobs. `pnpm run check:repo` runs the same pinned repository checker locally;
this separate command needs Go. Normal site builds need only Node and pnpm.

`pnpm run fmt` formats authored files. Imported manuals and generated snapshot
metadata retain their generator's formatting. `pnpm run verify` checks that
formatting and Astro type generation leave committed inputs unchanged.
