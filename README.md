# SVGStudio

A browser-based SVG editor and generator built with HTML, CSS, and JavaScript.
Shapes can be put together from their settings, changed right in the drawing, or
edited as code.

### Features
- Add rectangles, circles, ellipses, lines, polygons, stars and text with several
  lines, and change them by their fields.
- Move, resize and turn one or several shapes with handles, by mouse, finger or
  keyboard, with snapping to a grid and to other shapes.
- Draw paths with corners and curves, and change the points of any path.
- Fill and outline shapes with colors or with linear and radial gradients.
- Align, distribute, mirror and group shapes, and work inside a group.
- Reorder, hide, lock, rename and duplicate shapes, with undo and redo.
- See the SVG code of the drawing while it changes, or edit it: the drawing
  follows, and a mistake is shown with its line.
- Export as SVG or as PNG in any size, or copy the code, also ready for CSS.
- Keep up to 2,000 named drawings in the browser, with search, and move them to
  another browser as one `.svgstudio` file. Two open tabs don't overwrite each other's work.
- Share a drawing in a link that holds everything itself.
- Keyboard shortcuts for most actions; press ? for the list.
- Install it as an app and use it offline. On computers, Chrome and Edge can then
  open `.svg` and `.svgstudio` files with it. A `.svgstudio` file is JSON with the
  app's own drawings; exports from before, with the extension `.json`, can still be
  imported.
- Import SVG files. Scripts and links to other sites are left out.
- The drawing is saved in the browser and is there again the next time.

### Privacy
Everything happens in your browser. No data is uploaded to a server, and the
page's security policy blocks it from sending requests.

A share link holds the drawing in the part after the `#`, which browsers don't
send to servers. Anyone who has the link can see the drawing, with its hidden
shapes and all names. Saved drawings are part of the browser's data for the site
and go when that is cleared, so export the ones you want to keep. For offline use,
the browser also keeps a copy of the app's own files, and nothing else.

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
| `node tools/sw-version.js` | Updates the version and file list for offline use, after changing any file the page loads |
| `node tools/make-icons.js` | Makes all icons from `assets/icons/icon.svg` |
| `node tools/csp-hash.js` | Updates the Content-Security-Policy after changing an inline script |

### License
PolyForm Noncommercial 1.0.0 — free for personal and noncommercial
use. Commercial use is not permitted. See LICENSE.
