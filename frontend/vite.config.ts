import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// In development the API runs on :8723 and is proxied under /api so the
// refresh-token cookie stays same-origin, exactly as in production where
// Vercel rewrites /api/* to the backend deployment.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5273,
    strictPort: true,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:8723',
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 4273,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:8723',
        changeOrigin: true,
      },
    },
  },
  build: {
    rollupOptions: {
      output: {
        // Only the framework is grouped by hand. Charting code is left to
        // automatic splitting so pages without charts never download it.
        manualChunks(id) {
          if (/node_modules[\\/](react|react-dom|react-router|react-router-dom|scheduler|@tanstack)[\\/]/.test(id)) {
            return 'vendor'
          }
        },
      },
    },
  },
})
