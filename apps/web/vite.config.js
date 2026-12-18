import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'node:path'
import { env } from 'node:process'

// https://vite.dev/config/
export default defineConfig({
  cacheDir: env.ROARK_VITE_CACHE_DIR,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'deny-raw-requests',
      configureServer(server) {
        // The app has no raw imports. Reject probes before Vite broadcasts an HMR error.
        server.middlewares.use((req, res, next) => {
          if (/[?&]raw(?:[=&]|$)/.test(req.url)) {
            res.writeHead(403).end()
            return
          }
          next()
        })
      },
    },
  ],
  server: {
    allowedHosts: ['dev.roark.uno', 'app.roark.uno'],
    fs: {
      allow: [import.meta.dirname, path.resolve(import.meta.dirname, '../../node_modules'), env.ROARK_VITE_CACHE_DIR].filter(Boolean),
      // Keep Vite's default exclusions and deny migration sources/backups.
      deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/private/**'],
    },
  },
  resolve: {
    alias: {
      '@': path.resolve(import.meta.dirname, './src'),
    },
  },
})
