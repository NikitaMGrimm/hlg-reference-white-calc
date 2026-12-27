import { defineConfig, devices } from '@playwright/test';

const sites = [
    { name: 'source', dir: '.', port: 4173 },
    { name: 'built', dir: 'dist', port: 4174 }
];

export default defineConfig({
    testDir: './e2e',
    forbidOnly: !!process.env.CI,
    use: { screenshot: 'only-on-failure' },
    webServer: sites.map(({ dir, port }) => ({
        command: `python3 -m http.server ${port} --bind 127.0.0.1 --directory ${dir}`,
        url: `http://127.0.0.1:${port}`,
        stderr: 'ignore'
    })),
    projects: sites.flatMap(({ name, port }) => {
        const baseURL = `http://127.0.0.1:${port}`;
        return [
            { name: name + '-chromium', use: { ...devices['Desktop Chrome'], baseURL } },
            { name: name + '-mobile-webkit', use: { ...devices['iPhone 15 Pro'], browserName: 'webkit', baseURL } }
        ];
    })
});
