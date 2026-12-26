'use strict';

// Makes every icon from assets/icons/icon.svg: the favicon, which follows the
// theme, and the PNG files, drawn here so that they are the same on every run.
// Usage: node tools/make-icons.js
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const FOLDER = path.join(__dirname, '..', 'assets', 'icons');
// The mark as the header shows it in the dark theme. The PNG files always look
// like this: they can't follow the theme, and a light square stands out on dark
// and light home screens.
const DARK = { square: '#e8e8e8', lines: '#1c1c1c' };
const SAMPLES = 4; // Per pixel, in each direction.
const CURVE_STEPS = 32;

// Reads the square and the lines from the source.
function readSource(svg) {
  const [, square] = /<rect\b([^>]*)\/>/.exec(svg);
  const [, lines] = /<path\b([^>]*)\/>/.exec(svg);
  const attribute = (tag, name) => new RegExp(`\\s${name}="([^"]*)"`).exec(tag)[1];
  const d = attribute(lines, 'd');
  return {
    size: Number(attribute(square, 'width')),
    radius: Number(attribute(square, 'rx')),
    square: attribute(square, 'fill'),
    lines: attribute(lines, 'stroke'),
    width: Number(attribute(lines, 'stroke-width')),
    d,
    parts: readPath(d),
  };
}

// The lines of a path as { from, to }, with each curve as many short ones. Knows
// only the commands in the source.
function readPath(d) {
  const parts = [];
  let at = [0, 0];
  let start = at;
  const lineTo = (to) => {
    parts.push({ from: at, to });
    at = to;
  };
  for (const [, command, values] of d.matchAll(/([a-z])([^a-z]*)/gi)) {
    const n = (values.match(/-?(\d+\.?\d*|\.\d+)/g) ?? []).map(Number);
    if (n.length !== { M: 2, C: 6, h: 1, v: 1, H: 1, z: 0 }[command]) throw new Error(`Unknown path command: ${command}${values}`);
    if (command === 'M') start = at = n;
    else if (command === 'h') lineTo([at[0] + n[0], at[1]]);
    else if (command === 'H') lineTo([n[0], at[1]]);
    else if (command === 'v') lineTo([at[0], at[1] + n[0]]);
    else if (command === 'z') lineTo(start);
    else {
      const points = [at, n.slice(0, 2), n.slice(2, 4), n.slice(4)];
      for (let step = 1; step <= CURVE_STEPS; step++) {
        const [t, u] = [step / CURVE_STEPS, 1 - step / CURVE_STEPS];
        const weights = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
        lineTo([0, 1].map((axis) => weights.reduce((sum, weight, i) => sum + weight * points[i][axis], 0)));
      }
    }
  }
  return parts;
}

// Whether the point is on a line with round ends.
function isOn({ from, to }, x, y, half) {
  const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
  const length = dx * dx + dy * dy;
  const along = length ? Math.min(1, Math.max(0, ((x - from[0]) * dx + (y - from[1]) * dy) / length)) : 0;
  return (x - from[0] - along * dx) ** 2 + (y - from[1] - along * dy) ** 2 <= half * half;
}

const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

// Draws the mark as RGBA. With `full` the square fills the whole image; `scale`
// is the size of the mark in it.
function render(mark, size, { full = false, scale = 1 } = {}) {
  const unit = (size * scale) / mark.size;
  const margin = (size - size * scale) / 2;
  const square = rgb(mark.square);
  const lines = rgb(mark.lines);
  const middle = mark.size / 2;
  const inSquare = (x, y) => {
    const beyond = (value) => Math.max(Math.abs(value - middle) - (middle - mark.radius), 0);
    return beyond(x) ** 2 + beyond(y) ** 2 <= mark.radius ** 2;
  };
  const pixels = Buffer.alloc(size * size * 4);
  // Most pixels are far from most lines: only those that come near are compared.
  const reach = mark.width / 2 + 1 / unit;
  const near = (parts, axis, at) =>
    parts.filter(({ from, to }) => at > Math.min(from[axis], to[axis]) - reach && at < Math.max(from[axis], to[axis]) + reach);
  for (let row = 0; row < size; row++) {
    const inRow = near(mark.parts, 1, (row + 0.5 - margin) / unit);
    for (let column = 0; column < size; column++) {
      const parts = near(inRow, 0, (column + 0.5 - margin) / unit);
      let filled = 0;
      const sum = [0, 0, 0];
      for (let sample = 0; sample < SAMPLES ** 2; sample++) {
        const x = (column + ((sample % SAMPLES) + 0.5) / SAMPLES - margin) / unit;
        const y = (row + (Math.floor(sample / SAMPLES) + 0.5) / SAMPLES - margin) / unit;
        if (!full && !inSquare(x, y)) continue;
        const color = parts.some((part) => isOn(part, x, y, mark.width / 2)) ? lines : square;
        filled++;
        for (let i = 0; i < 3; i++) sum[i] += color[i];
      }
      if (!filled) continue;
      const at = (row * size + column) * 4;
      for (let i = 0; i < 3; i++) pixels[at + i] = Math.round(sum[i] / filled);
      pixels[at + 3] = Math.round((255 * filled) / SAMPLES ** 2);
    }
  }
  return pixels;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const check = Buffer.alloc(4);
  check.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([length, body, check]);
}

function png(pixels, size) {
  const stride = size * 4;
  const rows = Buffer.alloc((stride + 1) * size); // Each row starts with 0: no filter.
  for (let y = 0; y < size; y++) pixels.copy(rows, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6], 8); // 8 bits, RGBA.
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const favicon = (mark) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${mark.size} ${mark.size}">
<style>.s{fill:${mark.square}}.l{stroke:${mark.lines}}@media (prefers-color-scheme:dark){.s{fill:${DARK.square}}.l{stroke:${DARK.lines}}}</style>
<rect class="s" width="${mark.size}" height="${mark.size}" rx="${mark.radius}"/>
<path class="l" d="${mark.d}" fill="none" stroke-width="${mark.width}" stroke-linecap="round" stroke-linejoin="round"/>
</svg>
`;

// Returns the content of every icon by its file name.
function build() {
  const mark = readSource(fs.readFileSync(path.join(FOLDER, 'icon.svg'), 'utf8'));
  const draw = (size, options) => png(render({ ...mark, ...DARK }, size, options), size);
  return {
    'favicon.svg': Buffer.from(favicon(mark)),
    'favicon-32.png': draw(32),
    // iOS rounds the corners itself.
    'apple-touch-icon.png': draw(180, { full: true }),
    'icon-192.png': draw(192),
    'icon-512.png': draw(512),
    // The system crops this one, so the mark is smaller.
    'icon-maskable-512.png': draw(512, { full: true, scale: 0.8 }),
  };
}

module.exports = { build, DARK };

if (require.main === module) {
  for (const [name, bytes] of Object.entries(build())) {
    fs.writeFileSync(path.join(FOLDER, name), bytes);
    console.log(`${name}: ${bytes.length} bytes`);
  }
}
