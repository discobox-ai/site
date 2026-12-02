// @ts-check
import { defineConfig } from 'astro/config'
import starlight from '@astrojs/starlight'
import sitemap from '@astrojs/sitemap'
import versions from './src/data/docs-versions.json' with { type: 'json' }
import links from './src/data/links.json' with { type: 'json' }
import docsRedirect from './src/integrations/docs-redirect.mjs'
import { lineLabel, mainLine } from './src/lib/docs.ts'
export default defineConfig({
  site: 'https://discobox.ai',
  devToolbar: { enabled: false },
  integrations: [
    docsRedirect(versions),
    // Starlight's own sitemap, less the main line's unreleased pages (ADR
    // 0002). Starlight adds no sitemap of its own once this one is present.
    sitemap({ filter: (page) => !page.startsWith(`https://discobox.ai/docs/${mainLine}/`) }),
    starlight({
      title: 'Discobox docs',
      customCss: ['./src/styles/docs.css'],
      logo: { src: './public/favicon.svg', replacesTitle: false },
      components: {
        PageTitle: './src/components/docs/PageTitle.astro',
        Search: './src/components/docs/Search.astro',
        Head: './src/components/docs/Head.astro',
      },
      sidebar: versions.versions.map((v) => ({
        label: lineLabel(v),
        items: v.files.map((f) => ({
          label: f.title,
          link: `/docs/${v.line}/${f.slug ? f.slug + '/' : ''}`,
        })),
      })),
      social: [
        { icon: 'discord', label: 'Discord', href: links.discord },
        { icon: 'github', label: 'GitHub', href: links.github },
      ],
    }),
  ],
})
