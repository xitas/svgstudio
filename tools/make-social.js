'use strict';

// Makes media/social-preview.png, 1280 by 640: the picture that GitHub shows
// with links to the repository. It is uploaded in the repository's settings.
// Usage: node tools/make-social.js
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('@playwright/test');
const { loadEditor } = require('../tests/unit/helpers.js');

const ROOT = path.join(__dirname, '..');
const OUTPUT = path.join(ROOT, 'media', 'social-preview.png');

// The icon with the colors of the dark theme's header.
const icon = fs
  .readFileSync(path.join(ROOT, 'assets', 'icons', 'icon.svg'), 'utf8')
  .replace('#222222', '#e8e8e8')
  .replace('#f2f2f2', '#1c1c1c');

const { Example, SvgWrite } = loadEditor();
const drawing = SvgWrite.toSvg(Example.create());

const html = `<!DOCTYPE html><meta charset="utf-8"><style>
  body { margin: 0; width: 1280px; height: 640px; box-sizing: border-box; padding: 0 72px 0 96px; display: flex; align-items: center;
    justify-content: space-between; background: #1c1c1c; color: #e8e8e8; font-family: "Segoe UI", system-ui, sans-serif; }
  .brand { display: flex; align-items: center; gap: 24px; }
  .brand svg { width: 100px; height: 100px; }
  h1 { margin: 0; font-size: 76px; font-weight: 700; letter-spacing: -1px; }
  p { margin: 32px 0 0; font-size: 34px; line-height: 1.45; color: #ababab; }
  .drawing { padding: 28px; background: #272727; border-radius: 18px; }
  .drawing svg { display: block; width: 470px; height: auto; }
</style><body>
  <div><div class="brand">${icon}<h1>SVGStudio</h1></div>
  <p>Draw, edit and export SVG.<br>Nothing leaves your device.</p></div>
  <div class="drawing">${drawing}</div>
</body>`;

async function main() {
  fs.mkdirSync(path.dirname(OUTPUT), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 640 } });
  await page.setContent(html);
  await page.screenshot({ path: OUTPUT });
  await browser.close();
  console.log(`media/social-preview.png: ${Math.round(fs.statSync(OUTPUT).size / 1024)} KB`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
