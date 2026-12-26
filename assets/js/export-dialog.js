'use strict';

// The dialog that downloads the drawing as SVG or PNG, or copies its code.
const ExportDialog = (() => {
  const { $ } = Dom;
  const SCALES = { 1: '1×', 2: '2×', 4: '4×', custom: 'Custom' };

  // codeOptions() returns { decimals, pretty }. beforeOpen() is called first, and
  // onBusy() when isBusy() has changed.
  function create(editor, { codeOptions, beforeOpen, onBusy }) {
    const dialog = $('export-dialog');
    const checks = { 'export-hidden': false, 'export-background': true, 'png-background': true }; // As they are at first.
    const isOn = (id) => Settings.get(id, checks[id]) === true;
    const options = () => ({ ...codeOptions(), hidden: isOn('export-hidden'), background: isOn('export-background') });
    const say = (text) => ($('export-status').textContent = text);
    let isDrawing = false;

    const scale = () => (Object.hasOwn(SCALES, Settings.get('png-scale', 1)) ? String(Settings.get('png-scale', 1)) : '1');
    const width = Field.create('pictureWidth', {
      onInput(value) {
        Settings.set('png-width', value);
        render();
      },
      onEnd() {},
    });
    const scales = Field.segmented('Size', SCALES, (value) => {
      Settings.set('png-scale', value);
      render();
      if (value === 'custom') width.show(customWidth());
    });
    $('png-options').prepend(scales.node, width.node);

    function customWidth() {
      const saved = Settings.get('png-width');
      return Number.isFinite(saved) && saved >= 1 ? Math.round(saved) : Math.max(1, Math.round(editor.doc.width));
    }
    const pictureSize = () => SvgExport.pictureSize(editor.doc, scale() === 'custom' ? { width: customWidth() } : { scale: Number(scale()) });

    function render() {
      if (!dialog.open) return;
      for (const id of Object.keys(checks)) $(id).checked = isOn(id);
      const hasBackground = editor.doc.background !== 'none';
      for (const id of ['export-background', 'png-background']) {
        $(id).disabled = !hasBackground;
        $(id).parentNode.title = hasBackground ? '' : 'This drawing has no background';
      }
      $('svg-size').textContent = Dom.sizeText(Dom.bytesOf(SvgExport.toSvg(editor.doc, options())));
      scales.show(scale());
      width.node.hidden = scale() !== 'custom';
      const { width: w, height: h, problem } = pictureSize();
      $('png-size').textContent = problem || `${w} × ${h} pixels`;
      $('export-png').disabled = Boolean(problem) || isDrawing;
    }

    // Draws the SVG file on a canvas, as any page would show it.
    async function draw({ width: w, height: h }) {
      const svg = SvgExport.toPictureSvg(editor.doc, { width: w, height: h, background: isOn('png-background') });
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
      try {
        const image = new Image();
        await new Promise((resolve, reject) => {
          image.addEventListener('load', resolve);
          image.addEventListener('error', () => reject(new Error('The picture can’t be drawn')));
          image.src = url;
        });
        const canvas = document.createElement('canvas');
        [canvas.width, canvas.height] = [w, h];
        canvas.getContext('2d').drawImage(image, 0, 0, w, h);
        return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    async function downloadPicture() {
      if (width.hasProblem && scale() === 'custom') {
        width.input.focus();
        return;
      }
      const size = pictureSize();
      const name = SvgExport.fileName(editor.name, 'png');
      isDrawing = true;
      onBusy();
      render();
      say('Drawing the picture…');
      const blob = await draw(size).catch(() => null); // Null too when there is not enough memory.
      isDrawing = false;
      onBusy();
      render();
      if (!blob) {
        say('This browser couldn’t make the picture. A smaller one may work.');
        return;
      }
      Dom.download(name, blob, 'image/png');
      say(`${name} downloaded, ${Dom.sizeText(blob.size)}`);
    }

    function downloadCode(settings = options()) {
      const name = SvgExport.fileName(editor.name, 'svg');
      Dom.download(name, SvgExport.toSvg(editor.doc, settings), 'image/svg+xml');
      say(`${name} downloaded`);
      return name;
    }

    for (const id of Object.keys(checks)) {
      $(id).addEventListener('change', () => {
        Settings.set(id, $(id).checked);
        render();
      });
    }
    $('export-svg').addEventListener('click', () => downloadCode());
    $('export-png').addEventListener('click', downloadPicture);
    for (const [id, text] of [['export-copy', () => SvgExport.toSvg(editor.doc, options())], ['export-css', () => SvgExport.toDataUri(editor.doc, options())]]) {
      $(id).addEventListener('click', async ({ currentTarget }) => {
        const isCopied = await Dom.copy(text());
        say(isCopied ? `Copied, ${Dom.sizeText(Dom.bytesOf(text()))}` : 'Copying failed');
        Dom.flash(currentTarget, isCopied ? 'Copied' : 'Copying failed');
      });
    }

    return {
      open() {
        beforeOpen();
        say('');
        if (!dialog.open) dialog.showModal();
        width.show(customWidth());
        render();
      },
      render,
      downloadCode,
      isBusy: () => isDrawing,
    };
  }

  return { create };
})();
