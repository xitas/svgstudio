# Changelog

All notable changes to SVGStudio. Versions follow [semantic versioning](https://semver.org/).

## 1.0.0 — 2026-12-27

A careful final pass: no new features.

- Safari's engine (WebKit) is now tested too, with a smoke suite of the main paths, as a third browser in CI. Fixed: Esc closes the ⋯ menu in Safari.
- Accessibility audit with axe on every screen, panel, dialog, menu and bar, on computers and phones, in both themes: no serious or critical problems. Fixed: the focus returns to the ⋯ button after a dialog opened from its menu; the color picker of a gradient stop has a clear name.
- Starts much sooner on slow connections: every script is fetched at once (on a throttled "Slow 4G" connection, usable after about 6 s instead of 24 on a local server, and after about 3 s over HTTP/2, as on GitHub Pages).
- Dragging in drawings with thousands of shapes is faster.
- Fixed: adding a gradient fill to a line in the code could make a saved drawing unreadable.
- Fixed: leaving the page while it was still starting caused an error.
- Fixed: typing a color such as `#ff8800` by hand could leave it partly transparent.
- Security: the Content-Security-Policy is narrower; a test forbids turning text into markup or code; fuzz runs for drawing files, share links and edited code; and a test records every request and finds none outside the app.
- The app shows its version in the list of keyboard shortcuts.

## 0.5.0 — 2026-12-26

Installable app and offline use.

- An app icon, a favicon and a web app manifest: install SVGStudio as an app; with Chrome and Edge on computers it opens `.svg` and `.svgstudio` files.
- A service worker saves the app for offline use. New versions wait for "Reload".
- Drawings are kept in the browser's database, with room for 2,000 of them. Those saved before are moved there.
- Drawings are exported as `.svgstudio` files. Older `.json` exports can still be imported.

## 0.4.0 — 2026-12-26

Export, saved drawings, sharing and code editing.

- Export as SVG or as PNG in any size, or copy the code, also ready for CSS.
- Named drawings kept in the browser, with search, and with export and import as a file. Two open tabs don't overwrite each other's work.
- Share links that hold everything inside the link (after the `#`), with a clear privacy note first.
- The code can be edited: the drawing follows, and a mistake is shown with its line.
- Files whose DOCTYPE names plain texts, as Illustrator writes them, can be imported.
- A list of keyboard shortcuts (?).

## 0.3.0 — 2026-12-26

Drawing by hand.

- Handles to move, resize and turn one or several shapes, with snapping to a grid and to other shapes.
- Paths with corners and curves, and moving the points of any path.
- Linear and radial gradients, with handles in the drawing.
- Aligning, distributing, mirroring and grouping, and working inside a group.
- Texts with several lines, letter spacing and line height.

## 0.2.0 — 2026-12-26

The generator.

- Rectangles, circles, ellipses, lines, polygons, stars and text, added and changed by their settings, with the drawing and its SVG code beside them.
- A row with all shapes to reorder, hide, lock, rename and duplicate them, with undo and redo.
- Import of SVG files, and an example to start from.
- Zooming and touch gestures, and a phone layout with tabs.
- The open drawing is there again the next time.

## 0.1.0 — 2026-12-25

The start.

- The project, its page, the System, Light and Dark themes, the Content-Security-Policy, and the tests and CI.
- The drawing model with undo, its geometry, and the writer of clean SVG files.
- Safe import: SVG files are read by a strict parser and rebuilt from a list of known elements, with simple style sheets.
- The page refuses to run inside another page.
