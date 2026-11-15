import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './test', timeout: 30000, workers: 1,
  use: { baseURL: 'http://127.0.0.1:4173', browserName: 'chromium',
    launchOptions: process.platform === 'win32' ? { executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' } : {} },
  webServer: [
    { command: 'npm run dev -- --host 127.0.0.1 --port 4173', port: 4173, reuseExistingServer: true },
    { command: 'python -m http.server 19006 --bind 127.0.0.1 --directory ../mobile/dist-production', port: 19006, reuseExistingServer: true }
  ]
});
