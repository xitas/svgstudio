'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers.js');

const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'test.yml'), 'utf8');
const lock = JSON.parse(fs.readFileSync(path.join(ROOT, 'package-lock.json'), 'utf8'));

test('the browser jobs use the image of the installed Playwright version', () => {
  const { version } = lock.packages['node_modules/@playwright/test'];
  const images = [...workflow.matchAll(/^ *image: (.*)$/gm)].map(([, image]) => image);
  assert.deepEqual(images, [`mcr.microsoft.com/playwright:v${version}-noble`]);
  assert.doesNotMatch(workflow, /playwright install/);
});

// The rules for master on GitHub require checks with these names.
test('the jobs keep the names that merging requires', () => {
  assert.match(workflow, /^    name: unit$/m);
  assert.match(workflow, /^    name: browser-\$\{\{ matrix\.browser \}\}$/m);
  assert.match(workflow, /^        browser: \[chromium, firefox, webkit\]$/m);
  assert.match(workflow, /^ {8}run: npm run test:a11y$/m);
});
