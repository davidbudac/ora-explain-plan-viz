import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { Plugin } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { dropRemoteFonts } from './vite.offline'

function normalizeBasePath(value?: string): string {
  if (!value || value.trim() === '') {
    return '/'
  }

  const trimmed = value.trim()
  if (trimmed === '/') {
    return '/'
  }

  const withoutLeading = trimmed.startsWith('/') ? trimmed.slice(1) : trimmed
  const withoutTrailing = withoutLeading.endsWith('/') ? withoutLeading.slice(0, -1) : withoutLeading

  return `/${withoutTrailing}/`
}

// public/sw.js is copied verbatim; stamp its cache name with a hash of this
// build's output so each deploy gets a fresh cache (and the SW file changes,
// which is what makes browsers install the update).
function serviceWorkerBuildId(): Plugin {
  let outDir = 'dist'
  let id = ''
  return {
    name: 'stamp-service-worker',
    apply: 'build',
    generateBundle(options, bundle) {
      outDir = options.dir ?? outDir
      id = createHash('sha1').update(Object.keys(bundle).sort().join('\n')).digest('hex').slice(0, 10)
    },
    // closeBundle: public/ has been copied into the output by now.
    closeBundle() {
      const file = join(outDir, 'sw.js')
      try {
        writeFileSync(file, readFileSync(file, 'utf8').replace("'__BUILD_ID__'", `'${id}'`))
      } catch {
        // No sw.js in the output (e.g. publicDir disabled): nothing to stamp.
      }
    },
  }
}

// Honor a harness-assigned port (e.g. preview tooling) while keeping Vite's
// default when PORT is unset.
const port = process.env.PORT ? Number(process.env.PORT) : undefined

// `vite build --mode single`: one self-contained index.html for release
// downloads and apps that embed it. Drops what only makes sense on a hosted
// origin (service worker, manifest), inlines the icon and loads nothing from
// the network (no Google Fonts: see vite.offline.ts).
function singleFileHtml(): Plugin {
  const icon = readFileSync('public/icon.svg', 'utf8')
  return {
    name: 'single-file-html',
    apply: 'build',
    enforce: 'pre',
    transform: (code, id) => (/\.css(?:$|\?)/.test(id) ? dropRemoteFonts(code) : null),
    transformIndexHtml: (html) =>
      dropRemoteFonts(html)
        .replace(/\s*<link rel="(apple-touch-icon|manifest)"[^>]*>/g, '')
        .replace('href="/icon.svg"', `href="data:image/svg+xml,${encodeURIComponent(icon)}"`),
  }
}

// Page-view counting (GoatCounter) is injected only when APP_ANALYTICS=1, which
// only the GitHub Pages build sets (package.json `build:pages`). Self-hosted,
// Docker, dev-server and single-file builds never load a third-party script.
function pagesAnalytics(): Plugin {
  return {
    name: 'pages-analytics',
    apply: 'build',
    transformIndexHtml: () => [
      {
        tag: 'script',
        attrs: {
          'data-goatcounter': 'https://davidbudac.goatcounter.com/count',
          async: true,
          src: 'https://gc.zgo.at/count.js',
        },
        injectTo: 'body',
      },
    ],
  }
}

export default defineConfig(({ mode }) => {
  const single = mode === 'single'
  const analytics = !single && process.env.APP_ANALYTICS === '1'
  return {
    plugins: single
      ? [react(), tailwindcss(), singleFileHtml(), viteSingleFile()]
      : [react(), tailwindcss(), serviceWorkerBuildId(), ...(analytics ? [pagesAnalytics()] : [])],
    base: single ? './' : normalizeBasePath(process.env.APP_BASE_PATH),
    publicDir: single ? false : 'public',
    build: single ? { outDir: 'dist-single' } : undefined,
    server: { port },
    preview: { port },
  }
})
