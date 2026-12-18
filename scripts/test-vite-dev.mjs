import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const root = fileURLToPath(new URL('../apps/web/', import.meta.url))
const cacheDir = await mkdtemp(join(tmpdir(), 'roark-vite-test-'))
const server = await createServer({
  root,
  cacheDir,
  optimizeDeps: { noDiscovery: true, include: [] },
  logLevel: 'silent',
  server: { host: '127.0.0.1', port: 0, hmr: false },
})
try {
  await server.listen()
  const base = server.resolvedUrls.local[0]
  const config = fileURLToPath(new URL('../vite.config.js', import.meta.url))
  const response = await fetch(new URL('/@fs' + config + '?raw', base))
  assert.equal(response.status, 403)
  assert.equal((await fetch(new URL('/src/main.jsx', base))).status, 200)
} finally {
  await server.close()
  await rm(cacheDir, { recursive: true, force: true })
}
