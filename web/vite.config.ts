/// <reference types="vitest/config" />
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'

// The service worker is built with the page, at /sw.js, with this build's files written into it (what it keeps):
// the page's own code at once, and the parts it loads only when needed later, in the background (T894).
function serviceWorker(): Plugin {
  return {
    name: 'taska-sw',
    apply: 'build',
    generateBundle(_, bundle) {
      const sw = Object.values(bundle).find((c) => c.type === 'chunk' && c.name === 'sw')
      if (!sw || sw.type !== 'chunk') return
      const pub = readdirSync(fileURLToPath(new URL('./public', import.meta.url)))
      // the page's own code, not what it loads only when needed (Mermaid's diagrams: large, fetched the first time)
      const page = new Set<string>()
      const take = (f: string) => {
        const c = bundle[f]
        if (page.has(f) || !c || c.type !== 'chunk') return
        page.add(f)
        c.imports.forEach(take)
      }
      Object.values(bundle).forEach((c) => c.type === 'chunk' && c.isEntry && c !== sw && take(c.fileName))
      const files = [...Object.keys(bundle).filter((f) => f !== sw.fileName && (/\.js$/.test(f) ? page.has(f) : /\.(css|png|svg|woff2)$/.test(f))), ...pub.filter((f) => /\.(png|svg)$/.test(f))] // the page itself is kept apart (B793: there is no /index.html)
      const lazy = Object.keys(bundle).filter((f) => f !== sw.fileName && /\.js$/.test(f) && !page.has(f))
      sw.code = `const TASKA_SHELL=${JSON.stringify(files)};\nconst TASKA_LAZY=${JSON.stringify(lazy)};\n` + sw.code
    },
  }
}

// How the page holds Taska's data, as a short name: worked out from the code that says it, so it changes only when
// that code does (T899). A project's copy kept in this browser is drawn only by a page in the same format.
const COPY_FORMAT = createHash('sha1')
  .update(['src/model/types.ts', 'src/sync/cache.ts'].map((f) => readFileSync(fileURLToPath(new URL(f, import.meta.url)), 'utf8')).join('\n'))
  .digest('hex')
  .slice(0, 12)

// The Python server (server/) answers the API and agents; in development Vite serves the page and hands the rest
// to it. TASKA_API picks the server (default: the development server on 7341).
const api = process.env.TASKA_API || 'http://127.0.0.1:7341'
const backend = { target: api, changeOrigin: false }

export default defineConfig({
  plugins: [react(), tailwindcss(), serviceWorker()],
  define: { __TASKA_COPY_FORMAT__: JSON.stringify(COPY_FORMAT) },
  server: {
    port: Number(process.env.TASKA_WEB_PORT || 5341),
    strictPort: true,
    proxy: {
      '/api': backend,
      '/health': backend,
      '/skill': backend,
      '/manifest.webmanifest': backend,
      '/login': backend,
      '^/k/': backend,
      '^/p/[^/]+/(api|f|do|next|agent|rules|inbox|items|log|connect)(/|$|\\?)': backend,
    },
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    rollupOptions: {
      input: { index: fileURLToPath(new URL('./index.html', import.meta.url)), sw: fileURLToPath(new URL('./src/worker/sw.ts', import.meta.url)) },
      output: { entryFileNames: (c) => (c.name === 'sw' ? 'sw.js' : 'assets/[name]-[hash].js') },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
