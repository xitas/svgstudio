'use strict';

const { defineConfig } = require('@playwright/test');
const { DEFAULT_PORT } = require('./tools/serve.js');

const port = DEFAULT_PORT + 1; // Leaves "npm run serve" free to keep running.
const url = `http://127.0.0.1:${port}/svgstudio/`;

// Chromium and Firefox run the full suite. WebKit runs the main paths, and the
// accessibility audit needs only one browser.
const SMOKE = /smoke\.spec\.js$/;
const A11Y = /a11y\.spec\.js$/;

module.exports = defineConfig({
  testDir: 'tests/browser',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  timeout: 30_000,
  reporter: 'list',
  use: { baseURL: url, trace: 'retain-on-failure', actionTimeout: 10_000 },
  projects: [
    { name: 'chromium', use: { browserName: 'chromium' }, testIgnore: [SMOKE, A11Y] },
    { name: 'firefox', use: { browserName: 'firefox' }, testIgnore: [SMOKE, A11Y] },
    { name: 'webkit', use: { browserName: 'webkit' }, testMatch: SMOKE },
    { name: 'a11y', use: { browserName: 'chromium' }, testMatch: A11Y },
  ],
  webServer: { command: `node tools/serve.js ${port}`, url, reuseExistingServer: false },
});
