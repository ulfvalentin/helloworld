import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'

/** Kennung dieses Builds (Vercel: Commit; lokal: Zeitstempel) – die App vergleicht sie mit /version.json. */
const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA ?? `local-${Date.now()}`).slice(0, 12)

/** Schreibt /version.json (Build-Kennung + „Was ist neu“) – daran erkennt eine geöffnete App ein Update. */
function versionFile(): Plugin {
  return {
    name: 'version-file',
    generateBundle() {
      const notes = JSON.parse(readFileSync(new URL('./release-notes.json', import.meta.url), 'utf8'))
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID, notes: notes.slice(0, 3) }) })
    },
  }
}

/** Stellt die Vercel-Funktionen aus api/ auch im lokalen Entwicklungsserver bereit. */
function localApi(): Plugin {
  return {
    name: 'local-api',
    configureServer(server) {
      server.middlewares.use('/api/product-info', async (req, res) => {
        const mod = await server.ssrLoadModule('/api/product-info.ts')
        const response: Response = await mod.default.fetch(new Request(new URL(req.originalUrl ?? '/', 'http://localhost')))
        res.statusCode = response.status
        response.headers.forEach((value, key) => res.setHeader(key, value))
        res.end(Buffer.from(await response.arrayBuffer()))
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), localApi(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  server: { host: true, allowedHosts: true },
  preview: { host: true, allowedHosts: true },
})
