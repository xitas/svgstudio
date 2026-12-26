'use strict';

// What leaves the page as a file or on the clipboard: the drawing as SVG code
// with the chosen options, as a picture of some size, or inside of CSS. No DOM.
const SvgExport = (() => {
  // Browsers can't make larger canvases, or run out of memory with them.
  const MAX_SIDE = 16_384;
  const MAX_PIXELS = 50_000_000;

  const withPage = (doc, { background = true }) => (background ? doc : { ...doc, background: 'none' });

  // Options: those of SvgWrite, and `background` for the color of the page.
  const toSvg = (doc, options = {}) => SvgWrite.toSvg(withPage(doc, options), options);

  // The size of a picture in pixels, with a width or a factor. Returns { width,
  // height, problem }, where the problem is an empty text or says why not.
  function pictureSize(doc, { width: wanted, scale = 1 }) {
    const width = Math.max(1, Math.round(wanted ?? doc.width * scale));
    const height = Math.max(1, Math.round((width * doc.height) / doc.width));
    const isTooLarge = width > MAX_SIDE || height > MAX_SIDE || width * height > MAX_PIXELS;
    return { width, height, problem: isTooLarge ? 'That is too large for a picture. Choose a smaller width.' : '' };
  }

  // The SVG that a picture is drawn from, already in its size.
  const toPictureSvg = (doc, { width, height, background }) => toSvg({ ...doc, width, height }, { decimals: 3, background });

  // For CSS, as in `background: url("data:…")`. The tags get single quotes, so
  // that fewer characters must be escaped.
  function toDataUri(doc, options = {}) {
    const code = toSvg(doc, { ...options, pretty: false }).replaceAll("'", '&#39;').replaceAll('"', "'").replace(/\p{Surrogate}/gu, '\ufffd');
    const plain = { '%20': ' ', '%3D': '=', '%3A': ':', '%2F': '/', '%2C': ',', '%3B': ';' };
    return `url("data:image/svg+xml,${encodeURIComponent(code).replace(/%(?:20|3D|3A|2F|2C|3B)/g, (escaped) => plain[escaped])}")`;
  }

  // A name without the characters that files can't have.
  function fileName(name, ending) {
    const clean = name.replace(/[\\/:*?"<>|\p{Cc}\p{Cf}\s]+/gu, ' ').trim().replace(/^\.+|\.+$/g, '');
    return `${/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(clean) ? `${clean}_` : clean || 'drawing'}.${ending}`;
  }

  return { MAX_SIDE, toSvg, pictureSize, toPictureSvg, toDataUri, fileName };
})();
