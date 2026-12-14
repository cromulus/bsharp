import { defineConfig } from '@playwright/test';
process.env.BSHARP_SYNC_TEST = '1';
export default defineConfig({
    testDir: './ui', testMatch: /sync\.spec\.ts/, workers: 1,
    timeout: 60000, expect: { timeout: 20000 }, reporter: 'list',
    use: { baseURL: 'http://localhost:8080', serviceWorkers: 'block' },
    projects: [{ name: 'chromium' }, { name: 'webkit', use: { browserName: 'webkit' } }],
    webServer: { command: 'node ../scripts/serve-sync-test.mjs', url: 'http://localhost:8080/api/health', reuseExistingServer: false },
});
