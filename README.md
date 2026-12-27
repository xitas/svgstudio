<p align="center"><img src="assets/icons/icon-192.png" width="96" height="96" alt=""></p>

<h1 align="center">SVGStudio</h1>

<p align="center">Draw and edit SVG in your browser: change shapes in the drawing, by their settings or as code, and export clean files, without anything leaving your device.</p>

<p align="center">
  <a href="https://xitas.github.io/svgstudio/"><strong>Try it live</strong></a>
</p>

<p align="center">
  <a href="https://github.com/xitas/svgstudio/actions/workflows/test.yml"><img src="https://github.com/xitas/svgstudio/actions/workflows/test.yml/badge.svg" alt="Tests"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-PolyForm%20Noncommercial%201.0.0-555555" alt="License: PolyForm Noncommercial 1.0.0"></a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/hero-dark.png">
  <img src="media/hero-light.png" alt="A badge with a star and a ribbon being drawn: the settings of the selected star on the left, the drawing with the star's handles in the middle and its shapes below, and the SVG code on the right.">
</picture>

## See it in action

<p align="center"><img src="media/demo.gif" width="720" alt="Opening the example, adding a star, resizing, moving and turning it, giving it a gradient, changing the text of the ribbon in the code, and exporting the drawing as a PNG file."></p>

## Features

**Shapes.** Rectangles, circles, ellipses, lines, polygons, stars, and text with several lines. Set exact sizes, colors and strokes in fields, and see the drawing change as you type.

**Handles.** Move, resize and turn one or several shapes by mouse, finger or keyboard, with snapping to a grid and to other shapes.

**Paths.** Draw with corners and curves, and move, add or delete the points of any path.

**Gradients.** Linear and radial, for fills and strokes, with as many stops as you need and handles in the drawing.

**Arranging.** Align, distribute, mirror and group shapes, and work inside a group. Reorder, hide, lock, rename and duplicate them in the row of shapes. Undo goes back 200 steps.

**Code.** The SVG code next to the drawing, with the selected shape marked. Edit it and the drawing follows; a mistake is shown with its line.

**Import.** Open or drop SVG files from Illustrator, Inkscape, Figma and others. A line says what was left out.

**Export.** Clean SVG with the decimals you choose, PNG in any size, or code to copy, also ready for CSS.

**Saved drawings.** Keep up to 2,000 named drawings in your browser, search them, and move them to another one as a `.svgstudio` file. Two open tabs don't overwrite each other's work.

**Share links.** A link that holds the whole drawing, made only when you ask, after a note that anyone with the link can see it.

**Offline and install.** Works offline after the first visit and installs as an app. A new version waits until you reload.

**Themes and accessibility.** System, Light and Dark, in black, white and soft grays, so the only colors are those of your drawing. WCAG AA contrast, keyboard use, screen reader labels and a phone layout.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="media/gradient-dark.png">
  <img src="media/gradient-light.png" alt="A radial gradient on the badge: its stops on a bar with their color, position and opacity on the left, and the handles for its center and radius in the drawing.">
</picture>

<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="media/phone-dark.png">
    <img src="media/phone-light.png" width="300" alt="The example on a phone: the drawing with the handles of the selected star at the top, and below it tabs for Shape, Shapes and Code, with the settings of the star.">
  </picture>
</p>

## How it works

- **The drawing is data.** A drawing is a plain object that never changes; every command makes a new one that shares what stayed the same. Undo keeps the old ones. The drawing on the page, the fields and the code are all made from it.
- **Safe import.** An imported file never becomes part of the page. A strict parser of its own reads the text, and a new drawing is built from a list of known elements, attributes and values. Scripts, event attributes, embedded pages, links and outside references aren't on it. Edited code, share links and drawing files are checked the same way.
- **Clean export.** The code is written from the drawing, so an export has no leftovers of the program that made the file: no metadata, no unused ids, no needless attributes, and equal gradients are written once.
- **PNG in your browser.** The browser itself draws the exported code onto a canvas, at the size you choose.

## Privacy

Nothing leaves your device.

- The page's Content-Security-Policy forbids every network connection (`connect-src 'none'`) and any outside script, style, image or frame; it can only load its own files. A browser test records every request while drawing, exporting, saving, importing and sharing, and finds none outside the app's own files.
- The open drawing, saved drawings and settings are kept only in your browser, in its database and in `localStorage` (keys starting `svgstudio.`). They go when the browser's data for the site is cleared, so export the drawings you want to keep.
- A share link is made only when you ask, after a note that anyone with it can see the whole drawing, with its hidden shapes and all names. Everything is inside the link, after the `#`, which browsers never send to a server.
- Offline use saves only the app's own files, never your drawings.

## Limitations

- SVG files up to 5 MB, and drawings of up to 10,000 elements, nested up to 64 deep. Large drawings get slower; see [Performance](#performance).
- Images, filters, masks, clip paths, patterns, markers, reused elements (`<use>`) and animations are left out when importing.
- Style sheets are read when they are simple: rules for a class, an element name or an id. Others are left out.
- A file whose DOCTYPE has declarations other than short plain texts is refused. In Illustrator, save it again with "Preserve Illustrator Editing Capabilities" turned off.
- Texts are drawn with the fonts of the device. Another device, or a PNG made there, can look different.
- PNG files have at most 16,384 pixels on a side and 50 million in all.
- Share links hold at most 32,000 characters. Export a larger drawing as a file instead.
- Saved drawings can take 200 MB together, as far as the browser's storage allows.
- Safari can delete the data of sites you haven't used for 7 days. Adding the app to the Home Screen or the Dock avoids that.

## Keyboard shortcuts

| Action | Windows and Linux | Mac |
|---|---|---|
| Undo | Ctrl + Z | ⌘ + Z |
| Redo | Ctrl + Shift + Z or Ctrl + Y | ⌘ + ⇧ + Z |
| Save the drawing | Ctrl + S | ⌘ + S |
| Copy a share link | Alt + L | ⌥ + L |
| Select all shapes | Ctrl + A | ⌘ + A |
| Duplicate | Ctrl + D | ⌘ + D |
| Delete | Delete or Backspace | ⌫ |
| Group, ungroup | Ctrl + G, Ctrl + Shift + G | ⌘ + G, ⌘ + ⇧ + G |
| Forward or back | Ctrl + ] or [ | ⌘ + ] or [ |
| To the front or the back | Ctrl + Shift + ] or [ | ⌘ + ⇧ + ] or [ |
| Next or previous shape | Tab or Shift + Tab | Tab or ⇧ + Tab |
| Move by 1 or by 10 | Arrow keys or Shift + arrow keys | Arrow keys or ⇧ + arrow keys |
| Go into a group, or to the points of a path | Enter | Enter |
| Leave a group, deselect, or cancel a drag | Esc | Esc |
| Finish a path | Enter | Enter |
| Zoom | Ctrl + wheel | ⌘ + wheel |
| Keep proportions, or turn by 15° | Shift + drag | ⇧ + drag |
| Resize from the center | Alt + drag | ⌥ + drag |
| Drag without snapping | Ctrl or Alt + drag | Control or ⌥ + drag |
| The list of shortcuts | ? | ? |
| Close a dialog or menu | Esc | Esc |

Keys for shapes work while the drawing or the list of shapes is in use. On a Mac, ⌥ + L types a character while you are in a text box. In some languages Firefox uses Alt + L for a menu; use the ⋯ menu there.

## Browser support

Current versions of Chrome, Edge, Firefox and Safari, on computers and phones. The page needs CSS `:has()`, newer array methods and `deflate-raw` compression streams (for share links): Chrome and Edge 110+, Firefox 121+, Safari 16.4+. Every change is tested in Chromium and Firefox, and the main paths in WebKit, Safari's engine.

| | Chrome, Edge | Firefox | Safari |
| --- | --- | --- | --- |
| Drawing, import, export, saved drawings and share links | Yes | Yes | Yes |
| Offline use | 120+ | Yes | 17+ |
| Install app button | Yes | No | No; on iPhone and iPad, use Share, then Add to Home Screen |
| Open files with the installed app | Yes, on computers | No | No |

Opened from a file on disk, everything works except offline use and installing.

## Install and offline use

On GitHub Pages, SVGStudio can be installed as an app (from your browser, or **Install app** in the header or the ⋯ menu when the browser offers it) and works offline after the first visit:

- The app (about 500 KB) is saved when you first open it.
- When a new version is out, a quiet bar says **A new version is ready · Reload**. It never reloads by itself.
- On computers, the app installed with Chrome or Edge can open `.svg` and `.svgstudio` files. A `.svgstudio` file is JSON with the app's own drawings; exports from before, with the extension `.json`, can still be imported.
- Opened directly as a file, the page works as before, without installing or offline caching.

## Performance

In Chromium on a laptop:

| What | Result |
|---|---|
| First load, compressed | 163 KB |
| Usable | 0.14 s |
| Usable on "Slow 4G" with a 4 times slower processor | about 3.1 s over HTTP/2, as on GitHub Pages |
| Dragging a shape among 500 | 15 ms per move |
| Dragging a shape among 5,000 | 67 ms per move |

`npm run perf` measures these over a local HTTP/1.1 server, where the slow connection takes about 6.1 s. After the first visit the app opens from the offline copy.

## Development

No build step: open `index.html`, or serve the folder with `npm run serve` (http://127.0.0.1:8517/svgstudio/). The dev dependencies are for tests and pictures only: Playwright and axe-core. They need Node.js 22 or later.

```bash
npm ci
npx playwright install chromium firefox webkit
```

| Command | What it does |
| --- | --- |
| `npm test` | Unit tests in Node: the drawing and its geometry, import, export, saved drawings, share links, the service worker, the page's policy and this README |
| `npm run test:slow` | Random drawings, damaged and hostile files, links and code, and the real server |
| `npm run test:browser` | Page tests in Chromium and Firefox, over a local server and from `file://` |
| `npm run test:browser:chromium` | The page tests in one browser (also `test:browser:firefox`) |
| `npm run test:browser:webkit` | A smoke suite of the main paths in WebKit |
| `npm run test:a11y` | The accessibility audit in Chromium: axe on every screen in both themes, a keyboard-only walk, focus after dialogs, and 200% zoom |
| `npm run serve` | The local server: the site under `/svgstudio/`, wrong-case paths rejected like GitHub Pages |
| `npm run perf` | The numbers under Performance |
| `npm run screenshots` | Screenshots of every screen in both themes, into `screenshots/` (not committed) |
| `npm run readme-media` | Makes the README's pictures and demo GIF in `media/` |

**After changing any file the page loads, run `node tools/sw-version.js`.** It gives installed copies the new version; `npm test` fails until you do. The local server is saved for offline use too, so press **Reload** on the page to see the change.

**Time limits.** `npm test` stays under 15 seconds, each browser's suite on Windows under 2 minutes, `npm run test:slow` under 5 minutes, and each CI job under 5 minutes. Tests that would break a limit are made faster first.

Changes are listed in [CHANGELOG.md](CHANGELOG.md).

### Docker (Linux browsers)

CI runs the browser tests in the official Playwright image. To run them the same way locally, use the image tag that matches the installed `@playwright/test` version (1.66.1). The second `-v` keeps the container's `node_modules` separate from yours.

```bash
docker run --rm --ipc=host -v "$PWD:/work" -v /work/node_modules -w /work \
  mcr.microsoft.com/playwright:v1.66.1-noble \
  bash -c "npm ci && npx playwright test"
```

In Git Bash on Windows, put `MSYS_NO_PATHCONV=1` in front of `docker`. Otherwise Git Bash rewrites `/work` into a Windows path and Docker stops with "the working directory … is invalid".

In PowerShell, on one line:

```powershell
docker run --rm --ipc=host -v "${PWD}:/work" -v /work/node_modules -w /work mcr.microsoft.com/playwright:v1.66.1-noble bash -c "npm ci && npx playwright test"
```

### Continuous integration

[`.github/workflows/test.yml`](.github/workflows/test.yml) runs on every pull request and on master, as parallel jobs: the unit and slow tests, and the browser tests in Chromium, Firefox and WebKit, with the accessibility audit in the Chromium job. The browser jobs run in the Playwright Docker image. `npm test` checks that the workflow's image matches the installed version.

## Project structure

```
.
├── index.html               # Page markup, and the scripts below in order
├── manifest.webmanifest     # Installing: name, colors, icons and file handlers
├── sw.js                    # Service worker: keeps the app's files for offline use
├── playwright.config.js     # The browser test projects
├── CHANGELOG.md
├── assets/
│   ├── css/tokens.css       # Every color, light and dark (shared with Text Diff and RegexLab)
│   ├── css/style.css        # Styles
│   ├── icons/               # App icons, made by tools/make-icons.js
│   └── js/
│       ├── settings.js        # Saving and loading settings (global: Settings)
│       ├── theme.js           # The System, Light and Dark switch (global: Theme)
│       ├── svg-geom.js        # Matrices, path data, bounding boxes and hit tests (global: SvgGeom)
│       ├── svg-doc.js         # The drawing, its commands and its checks (global: SvgDoc)
│       ├── svg-write.js       # Writes SVG code and project files (global: SvgWrite)
│       ├── xml.js             # A small, strict XML parser (global: Xml)
│       ├── svg-css.js         # Reads simple style sheets (global: SvgCss)
│       ├── svg-read.js        # Safe import: builds a drawing from the safe list (global: SvgRead)
│       ├── moves.js           # Moving, zooming and reordering (global: Moves)
│       ├── resize.js          # Resizing, turning and mirroring (global: Resize)
│       ├── arrange.js         # Aligning, distributing and snapping (global: Arrange)
│       ├── path-edit.js       # Paths as points that can be moved (global: PathEdit)
│       ├── gradients.js       # Gradients and their stops (global: Gradients)
│       ├── shape-form.js      # The fields that a shape has (global: ShapeForm)
│       ├── editor.js          # The open drawing, its selection and undo (global: Editor)
│       ├── example.js         # The example (global: Example)
│       ├── svg-export.js      # Export as SVG, PNG or CSS (global: SvgExport)
│       ├── code-edit.js       # Reads edited code and keeps what code doesn't say (global: CodeEdit)
│       ├── store.js           # The browser's database (global: Store)
│       ├── work.js            # Remembers the open drawing (global: Work)
│       ├── library.js         # Saved drawings, export and import (global: Library)
│       ├── share.js           # Share links (global: Share)
│       ├── dom.js             # Page UI: small helpers (global: Dom)
│       ├── select-tool.js     # Page UI: selecting, moving, resizing and turning (global: SelectTool)
│       ├── path-tool.js       # Page UI: drawing paths and moving their points (global: PathTool)
│       ├── gradient-tool.js   # Page UI: the handles of a gradient (global: GradientTool)
│       ├── preview.js         # Page UI: the drawing and its zoom (global: Preview)
│       ├── field.js           # Page UI: one field with its problem (global: Field)
│       ├── gradient-editor.js # Page UI: the stops of a gradient (global: GradientEditor)
│       ├── arrange-bar.js     # Page UI: the buttons for several shapes (global: ArrangeBar)
│       ├── shape-panel.js     # Page UI: the settings of a shape (global: ShapePanel)
│       ├── shapes-row.js      # Page UI: the row of shapes (global: ShapesRow)
│       ├── code-panel.js      # Page UI: the code and editing it (global: CodePanel)
│       ├── export-dialog.js   # Page UI: the export dialog (global: ExportDialog)
│       ├── library-panel.js   # Page UI: the saved drawings (global: LibraryPanel)
│       ├── shortcuts.js       # Page UI: the list of shortcuts (global: Shortcuts)
│       ├── pwa.js             # Installing, updates and opened files (global: Pwa)
│       ├── sw-core.js         # What the service worker keeps and how it answers (global: SwCore)
│       └── app.js             # Page UI: connects everything (no global)
├── media/                   # README pictures and the social preview (not kept offline)
├── tests/
│   ├── unit/                # Node tests (npm test)
│   ├── slow/                # Random and slower tests (npm run test:slow)
│   ├── browser/             # Playwright tests (npm run test:browser, test:browser:webkit, test:a11y)
│   ├── fixtures/            # Files in the style of drawing programs, and a hostile one
│   └── random-drawings.js   # Random drawings for the slow and browser tests
├── tools/
│   ├── serve.js             # Local server that behaves like GitHub Pages
│   ├── sw-version.js        # Gives the service worker a new version from the app's files
│   ├── csp-hash.js          # Keeps the policy's script hashes in step with the page
│   ├── make-icons.js        # Makes the icons from assets/icons/icon.svg
│   ├── make-social.js       # Makes media/social-preview.png, the repository's social preview
│   ├── make-readme-media.js # Makes the README's pictures (with png.js and gif.js)
│   ├── png.js               # Reads and shrinks screenshots
│   ├── gif.js               # Writes the demo GIF
│   ├── perf.js              # Measures loading and dragging
│   └── screenshots.js       # Screenshots of every screen, for checking changes
├── .github/workflows/
│   └── test.yml             # CI
├── LICENSE
└── README.md
```

The scripts are plain (not modules) and load in order, so the page also works when opened from a file. Each defines a single global, except `app.js`, which needs none. The scripts not marked "Page UI" have no page elements of their own, and most of them are tested in Node.

## Credits

This is other people's work, under its own license.

| What | Used for | License |
| --- | --- | --- |
| [axe-core](https://github.com/dequelabs/axe-core) 4.14.1, by Deque | The accessibility audit, in the tests only; it never reaches the page | MPL-2.0 |
| [Playwright](https://github.com/microsoft/playwright) 1.66.1, by Microsoft | The browser tests and the pictures; it never reaches the page | Apache-2.0 |

## Contributing

Bug reports and ideas are welcome as issues. Pull requests aren't accepted at the moment.

## License

Free for personal and other non-commercial use. Commercial use needs permission: open a GitHub issue to ask. The full terms are in [LICENSE](LICENSE) (PolyForm Noncommercial License 1.0.0).
