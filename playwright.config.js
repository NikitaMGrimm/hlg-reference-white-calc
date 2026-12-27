import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
    testDir: './e2e',
    forbidOnly: !!process.env.CI,
    use: {
        baseURL: 'http://127.0.0.1:4173',
        screenshot: 'only-on-failure'
    },
    webServer: {
        command: 'python3 -m http.server 4173 --bind 127.0.0.1',
        url: 'http://127.0.0.1:4173',
        stderr: 'ignore'
    },
    projects: [
        { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
        { name: 'mobile-webkit', use: { ...devices['iPhone 15 Pro'], browserName: 'webkit' } }
    ]
});
