# SVGStudio

A browser-based SVG editor and generator built with HTML, CSS, and JavaScript.
Shapes can be put together from their settings and changed right in the drawing.
More is planned.

### Features
- Add rectangles, circles, ellipses, lines, polygons, stars and text with several
  lines, and change them by their fields.
- Move, resize and turn one or several shapes with handles, by mouse, finger or
  keyboard, with snapping to a grid and to other shapes.
- Draw paths with corners and curves, and change the points of any path.
- Fill and outline shapes with colors or with linear and radial gradients.
- Align, distribute, mirror and group shapes, and work inside a group.
- Reorder, hide, lock, rename and duplicate shapes, with undo and redo.
- See the SVG code of the drawing while it changes, copy it or download it.
- Import SVG files. Scripts and links to other sites are left out.
- The drawing is saved in the browser and is there again the next time.

### Planned features
- Paste and edit SVG code.
- Export as PNG.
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
