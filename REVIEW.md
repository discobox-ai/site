# Review notes

- Every command on the homepage is copied from the real CLI: the hero's
  `discobox run` line, the cards in `HowRunsWork.astro`, and the terminals in
  `Factory.astro` and `PersistentAgents.astro`. When a flag or verb changes in
  discobox, check it against `discobox --help` here too. The hero restates How
  it works in one line, so it goes stale without ever showing up in that
  section's diff.
- The supported harnesses are listed in four places: the hero's note
  (`Hero.astro`), the harness card in `HowRunsWork.astro`, the Harness entry on
  `architecture.astro`, and the homepage's meta description in `index.astro`.
  Each names all of them in discobox's order and spelling (Claude Code, Codex,
  OpenCode, GitHub Copilot, pi, omp) and ends on any terminal agent in an
  image. When discobox adds or renames one, change all four:
  `rg -i "claude code" src --glob '!src/content/docs/**'` finds them. The meta
  description is easy to miss because it is in no component's diff.
- Colours, faces, radii and strokes come from `src/styles/tokens.css`, which is
  synced from discobox's `assets/brand` and follows its `LANGUAGE.md`, and reach
  the site, the docs and the blog through `src/styles/brand.css`. A literal hex
  value in a component, or a new colour the tokens do not name, is a change to
  make upstream first. Gold is only the one title band per view and in-between
  states; a page's one decision gets the focused `.frame`. Check new pieces in
  both themes; a picture of a terminal carries `.theme-dark`.
- Give blog entries path-based IDs. Astro's default glob loader uses the
  frontmatter slug as the ID, so duplicate permalinks can overwrite content
  before validation and edit links can lose the source filename.
- Check blog links and anchors in the built output. The docs validator walks
  only imported manuals, so it cannot catch a broken release-post link.
- Check a draft post's links by building it once with `draft: false` and a
  date no later than today, confirm `dist/blog/<slug>/index.html` exists,
  and don't commit that. A draft or future-dated post produces no route, so
  the build's blog check skips it and passes, and a broken link only shows up
  when the post is published.
- Don't name a patch release as the current one in a blog post. Link the
  line's first release (`v0.19.0`) and the tags page, and let the manual
  pages name the exact version. The v0.19 draft named v0.19.1 and then v0.19.3
  as current, and each went stale before it was published.
- Link the GitHub repository and the Discord invite through
  `src/data/links.json`, never a literal URL. The header, footer, call to
  action and the docs' social icons (`astro.config.mjs`) all link them, and a
  copied URL drifts when one changes. Links to paths inside the repository
  (issues, `tree/`, `edit/`) are written out where they are built.
- Exercise shared navigation at 390px after adding a link. Keeping another
  link visible on mobile can push the wordmark and actions outside the viewport.
- Before marking a docs line `stable` (or moving `currentStable`), search its
  imported pages for prerelease or development wording. `pnpm check:docs`
  fails a stable line on the phrases in `scripts/docs-manifest.mjs`, but a new
  phrasing gets past it: add it there. The status label comes from the
  manifest, the prose from upstream at the pinned commit, and the hash check
  cannot see the two disagree. The fix is upstream and a new import, never an
  edit to the imported pages. v0.19.0 shipped with such wording
  (discobox-ai/discobox#856).

- In `.github/workflows/docs-import.yml`, only the `import` job runs discobox
  code, and it holds `contents: read`, no secrets and no persisted
  credential. The App token is minted in `publish`, after its own rebuild, and
  `publish` checks out nothing from discobox. A change that gives `import`
  more, runs upstream code in `publish`, or widens `checkPublishChange`'s
  paths lets product code write `main` (ADR 26-12-02-434).

- In `docs-import.yml`, the job that runs discobox code (`import`) writes no
  Actions cache, and the job that mints the App token (`publish`) restores
  none: both set `cache: false` on `pnpm/setup`. A pnpm store saved after
  `docs:update` ran would land in `main`'s cache scope and be installed by the
  next job that holds the write credential.

- Snapshot symlinks with lstat/readlink when checking generated-file drift.
  Repostd requires `.claude/skills` to link to a directory; dereferencing it
  made verify fail with EISDIR during #15. Include executable bits and names
  as well as file contents so tooling changes cannot pass unnoticed.

- Generate Astro's content types before standalone TypeScript checks. In #15,
  a warm local `.astro/` hid missing `astro:content` declarations in the fresh
  CI check job; verify/check jobs do not share generated files.

- Check a change to `_redirects` (`public/_redirects`, or the `/docs/` rules
  the build appends) under `pnpm exec wrangler dev --env preview --local`
  after a build, with `curl -sI` on each source path. `pnpm dev` and
  `pnpm preview` ignore the file, and the build check reads only the `/docs/`
  rules' text, so how a rule is actually served shows up nowhere else before
  it is deployed.

- Name `main` as every PR's base and `prod` as production, which is only
  moved to a commit on `main`. "preview" is now only the host, the Wrangler
  environment and `SITE_PREVIEW`, not a branch; text that sends a PR or a
  merge to `preview`, or merges into `prod`, describes a flow that no longer
  exists. Branch names also live in code, config comments and tests (the blog
  edit link, `wrangler.jsonc`, `ci.yml`), so grep for them, not only the prose.
- A new release line copies the previous line's page mapping, so a page
  upstream added since fails the import until a PR maps it. When a minor
  release adds a docs page, add the line to the manifest by hand with the page
  mapped (as `main` has it) and run `pnpm import:docs` at the release commit;
  patching the previous line's mapping would break its own imports.
