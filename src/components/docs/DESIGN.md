# Documentation UI

Starlight owns the reader layout. The components here add shared branding,
version selection and scoped Pagefind search; [the documentation design](../../../docs/DESIGN.md)
owns snapshot metadata, publication and routing rules.

Version selection preserves the current page when the target snapshot has it,
otherwise it falls back to the landing page. Periods are preserved in version
URLs. Search defaults to the selected release line; all-version filtering uses
Pagefind's explicit `any` expression over the released lines. Every result
shows its version.

The `main` line (`src/lib/docs.ts`) is unreleased: every page carries the
gold "unreleased — main @ <sha>" band and `noindex` on every host, the
sitemap filter in `astro.config.mjs` drops it, and the picker lists it but
never selects it off a main page. Search reaches it only through its own
scope; on a main page the default scope is still the default released line.
