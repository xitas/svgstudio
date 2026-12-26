# SVGStudio

A browser-based SVG editor and generator built with HTML, CSS, and JavaScript.
It is at an early stage: the page is set up, and the features below are planned.

### Planned features
- Draw and edit shapes, paths and text.
- Generate SVG graphics from settings.
- Import SVG files and pasted SVG code.
- Export drawings as SVG or PNG.
- Share a drawing in a link that holds everything itself.

### Privacy
Everything happens in your browser. No data is uploaded to a server, and the
page's security policy blocks it from sending requests.

### Usage
Clone the repository and open `index.html` in your browser.

### Development
The page has no build step and no runtime dependencies. The tools and tests need
Node.js 22 or later:

```sh
npm ci
npx playwright install chromium firefox
```

| Command | What it does |
| --- | --- |
| `npm run serve` | Serves the page at http://127.0.0.1:8517/svgstudio/ |
| `npm test` | Unit tests |
| `npm run test:slow` | Slower checks: random drawings, damaged files and the real server |
| `npm run test:browser` | Browser tests in Chromium and Firefox |
| `npm run test:browser:chromium` | Browser tests in Chromium only |
| `npm run test:browser:firefox` | Browser tests in Firefox only |
| `npm run screenshots` | Saves screenshots of both themes to `screenshots/` |
| `node tools/csp-hash.js` | Updates the Content-Security-Policy after changing an inline script |

### License
PolyForm Noncommercial 1.0.0 — free for personal and noncommercial
use. Commercial use is not permitted. See LICENSE.
