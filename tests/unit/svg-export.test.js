'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { SvgDoc, SvgExport, SvgRead } = loadEditor('SvgExport');

const page = SvgDoc.create({ width: 300, height: 200, background: '#ff0000' });
const { doc } = SvgDoc.add(page, [
  SvgDoc.createElement('rect', { width: 10.126, height: 5 }),
  SvgDoc.createElement('circle', { r: 7, visible: false }),
  SvgDoc.createElement('text', { content: `50% #1 "a" & 'b' <ü>😀;`, fontFamily: `'Open Sans', "Fira"` }),
]);

test('writes only what is chosen', () => {
  const all = SvgExport.toSvg(doc, { decimals: 1, hidden: true });
  assert.match(all, /<rect width="300" height="200" fill="#f00"\/>/);
  assert.match(all, /<circle r="7" display="none"\/>/);
  assert.match(all, /width="10\.1"/);
  const least = SvgExport.toSvg(doc, { decimals: 0, pretty: false, background: false });
  assert.doesNotMatch(least, /circle|f00|\n/);
  // Hidden shapes stay hidden when the file is read again.
  assert.deepEqual(SvgRead.read(all).doc.children.map(({ visible }) => visible), [true, true, false, true]);
});

test('hidden groups bring their gradients', () => {
  const { doc: withGradient, ids: [id] } = SvgDoc.addGradient(page, SvgDoc.createGradient('linear', { stops: [{ offset: 0, color: '#112233', opacity: 1 }] }));
  const { doc: next, ids } = SvgDoc.add(withGradient, SvgDoc.createElement('rect', { width: 1, height: 1, fill: { gradient: id } }));
  const grouped = SvgDoc.group(next, ids);
  const hidden = SvgDoc.update(grouped.doc, grouped.ids, { visible: false }).doc;
  assert.match(SvgExport.toSvg(hidden, { hidden: true }), /<linearGradient id="g1"[^]*<g display="none">[^]*url\(#g1\)/);
  assert.doesNotMatch(SvgExport.toSvg(hidden), /Gradient|<g/);
});

test('sizes of pictures keep the shape of the page', () => {
  assert.deepEqual(SvgExport.pictureSize(doc, { scale: 2 }), { width: 600, height: 400, problem: '' });
  assert.deepEqual(SvgExport.pictureSize(doc, { width: 100 }), { width: 100, height: 67, problem: '' });
  assert.deepEqual(SvgExport.pictureSize({ width: 5000, height: 1 }, { width: 10 }), { width: 10, height: 1, problem: '' });
  assert.match(SvgExport.pictureSize(doc, { width: 16_385 }).problem, /too large/);
  assert.match(SvgExport.pictureSize({ width: 1, height: 100 }, { width: 200 }).problem, /too large/);
  assert.match(SvgExport.pictureSize(doc, { width: 10_000 }).problem, /too large/);
  const svg = SvgExport.toPictureSvg(doc, { width: 100, height: 67, background: false });
  assert.match(svg, /^<svg xmlns="[^"]*" width="100" height="67" viewBox="0 0 300 200">/);
  assert.doesNotMatch(svg, /#f00/);
});

test('a data URI is safe inside of CSS and holds the same drawing', () => {
  const uri = SvgExport.toDataUri(doc, { decimals: 2 });
  const [, data] = uri.match(/^url\("data:image\/svg\+xml,([^"]*)"\)$/);
  // Nothing that ends the text or the address, or that browsers read otherwise.
  assert.doesNotMatch(data, /["#<>\\\n\r{}|^`]|[^\x20-\x7e]|%(?![\dA-F]{2})/);
  const { doc: back, error } = SvgRead.read(decodeURIComponent(data));
  assert.equal(error, null);
  assert.equal(back.children.at(-1).content, `50% #1 "a" & 'b' <ü>😀;`);
  assert.equal(back.children.at(-1).fontFamily, `'Open Sans', "Fira"`);
  assert.equal(SvgExport.toDataUri(doc, { pretty: true }), SvgExport.toDataUri(doc));
  const broken = { ...doc, children: [{ ...doc.children[2], fontFamily: 'a\ud800' }] };
  assert.match(SvgExport.toDataUri(broken), /a%EF%BF%BD/);
});

test('file names have only what files can have', () => {
  for (const [name, expected] of [['My: badge', 'My badge.svg'], ['..a/b\\c..', 'a b c.svg'], ['???', 'drawing.svg'], ['con', 'con_.svg'], ['Ünï 😀', 'Ünï 😀.svg']]) {
    assert.equal(SvgExport.fileName(name, 'svg'), expected);
  }
  assert.equal(SvgExport.fileName('a', 'png'), 'a.png');
});
