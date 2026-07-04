import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// In dev the Studio backend runs on 9700; the built frontend is served by the
// backend itself, so the proxy is only a dev convenience.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': { target: 'http://localhost:9700', ws: true },
      '/lightrag': { target: 'http://localhost:9700' }
    }
  }
})
