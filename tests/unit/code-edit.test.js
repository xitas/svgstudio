'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { CodeEdit, Editor, Example, SvgDoc, SvgRead, SvgWrite } = loadEditor('CodeEdit');

const OPTIONS = { decimals: 0 };

function start() {
  const editor = Editor.create({ doc: Example.create() });
  const [, ring, star] = editor.doc.children.map(({ id }) => id);
  editor.act('hide', ring);
  editor.act('lock', star);
  editor.setPage('background', '#ffeedd');
  const { doc } = editor;
  return { doc, code: CodeEdit.write(doc, OPTIONS) };
}
const names = ({ children }) => children.map(({ name }) => name);

test('code that says nothing new changes nothing', () => {
  const { doc, code } = start();
  assert.match(code, /display="none"/);
  assert.equal(CodeEdit.read(code, doc, OPTIONS).doc, doc);
  assert.equal(CodeEdit.read(code.replace(/\n */g, '\n\n').replace('<svg', '<!-- x -->\n<svg'), doc, OPTIONS).doc, doc);
});

test('a change keeps what the code does not say', () => {
  const { doc, code } = start();
  const { doc: next, error, summary } = CodeEdit.read(code.replace('SVG STUDIO', 'Hi').replace('#ffeedd', '#fff').replace('#fed', '#fff'), doc, OPTIONS);
  assert.deepEqual([error, summary], [null, '']);
  assert.deepEqual(names(next), ['Badge', 'Ring', 'Star', 'Ribbon', 'Title']);
  assert.deepEqual(next.children.map(({ visible, locked }) => [visible, locked]), doc.children.map(({ visible, locked }) => [visible, locked]));
  assert.deepEqual([next.children[4].content, next.background], ['Hi', '#ffffff']);
  // With all the decimals, though the code has none.
  assert.deepEqual(next.children[2].points, doc.children[2].points);
  assert.ok(next.children[2].points.flat().some((value) => !Number.isInteger(value)));
  assert.deepEqual(SvgWrite.fromProject(SvgWrite.toProject(next)), next);
});

test('shapes can be removed, added, moved and named', () => {
  const { doc, code } = start();
  const lines = code.split('\n');
  const text = lines.findIndex((line) => line.includes('<text'));
  const [title] = lines.splice(text, 1);
  const badge = lines.findIndex((line) => line.includes('r="150"'));
  lines.splice(badge, 1, title, '<rect id="Sun" width="5" height="5"/>');
  const { doc: next } = CodeEdit.read(lines.join('\n'), doc, OPTIONS);
  assert.deepEqual(names(next), ['Title', 'Sun', 'Ring', 'Star', 'Ribbon']);
  const { doc: named } = CodeEdit.read(code.replace('<text', '<text id="Words"'), doc, OPTIONS);
  assert.deepEqual(names(named).at(-1), 'Words');
});

test('a gradient that a line can’t show leaves no trace', () => {
  const { doc } = SvgRead.read('<svg xmlns="http://www.w3.org/2000/svg"><linearGradient id="a"><stop/></linearGradient><g fill="url(#a)"><line x2="5" stroke="red"/><rect width="3" height="3"/></g></svg>');
  const { doc: next } = CodeEdit.read(CodeEdit.write(doc, OPTIONS).replaceAll('url(#g1)', '#f00'), doc, OPTIONS);
  assert.deepEqual(next.gradients, []);
  assert.deepEqual(SvgDoc.validate(next), next);
});

test('groups and gradients stay as they are', () => {
  const { doc } = start();
  const made = SvgDoc.addGradient(doc, SvgDoc.createGradient('linear', { stops: [{ offset: 0, color: '#112233', opacity: 1 }, { offset: 1, color: '#ffffff', opacity: 1 }] }));
  const painted = SvgDoc.update(made.doc, [made.doc.children[3].id], { fill: { gradient: made.ids[0] } }).doc;
  const grouped = SvgDoc.group(painted, painted.children.slice(2).map(({ id }) => id));
  const before = SvgDoc.update(grouped.doc, grouped.ids, { name: 'All' }).doc;
  const code = CodeEdit.write(before, OPTIONS);
  assert.equal(CodeEdit.read(code, before, OPTIONS).doc, before);
  const { doc: next } = CodeEdit.read(code.replace('#123', '#456'), before, OPTIONS);
  assert.deepEqual([names(next).at(-1), names(next.children.at(-1))], ['All', ['Star', 'Ribbon', 'Title']]);
  assert.equal(next.gradients.find(({ id }) => id === next.children.at(-1).children[1].fill.gradient).stops[0].color, '#445566');
  assert.deepEqual(SvgWrite.fromProject(SvgWrite.toProject(next)), next);
});

test('a mistake gives its line and no drawing, and unsafe parts are left out', () => {
  const { doc, code } = start();
  const bad = CodeEdit.read(code.replace('<text', '<text x'), doc, OPTIONS);
  assert.equal(bad.doc, null);
  assert.match(bad.error, /^A bad attribute in <text> \(line \d+\)$/);
  assert.match(code.split('\n')[bad.line - 1], /<text/);
  assert.deepEqual(CodeEdit.read('<html/>', doc, OPTIONS), { doc: null, summary: '', error: 'This is not an SVG file', line: null });
  const { doc: next, summary } = CodeEdit.read(code.replace('</svg>', '<script>x</script><rect width="1" height="1" onclick="x"/></svg>'), doc, OPTIONS);
  assert.equal(summary, 'Skipped: 1 event attribute, 1 script');
  assert.equal(next.children.length, 6);
});
