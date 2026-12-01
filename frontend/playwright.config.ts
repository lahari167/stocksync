import { defineConfig, devices } from '@playwright/test'
import path from 'node:path'

/**
 * End-to-end tests run against the production build and a real Django server
 * backed by a dedicated PostgreSQL database (`stocksync_e2e`), so they never
 * touch development data.
 */
const API_PORT = 8724
const WEB_PORT = 4273
const python = path.resolve(
  '..',
  'backend',
  '.venv',
  process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python',
)
const PY = process.env.E2E_PYTHON ?? python

const backendEnv = {
  DJANGO_DEBUG: 'true',
  DJANGO_SECRET_KEY: 'e2e-only-secret-key-not-used-anywhere-else',
  DATABASE_URL: process.env.E2E_DATABASE_URL ?? 'postgres://stocksync:stocksync@localhost:5442/stocksync_e2e',
  AUTH_THROTTLE_RATE: '1000/min',
}

export default defineConfig({
  testDir: './e2e',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: [
    {
      command: `"${PY}" e2e_server.py ${API_PORT}`,
      cwd: '../backend',
      url: `http://localhost:${API_PORT}/api/health`,
      env: backendEnv,
      reuseExistingServer: false,
      timeout: 240_000,
    },
    {
      command: 'npm run build && npm run preview',
      url: `http://localhost:${WEB_PORT}`,
      env: { VITE_API_PROXY_TARGET: `http://localhost:${API_PORT}` },
      reuseExistingServer: false,
      timeout: 180_000,
    },
  ],
})
