'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { Editor, Example, ShapeForm, SvgDoc, SvgWrite } = loadEditor();

function start(...types) {
  const editor = Editor.create();
  for (const type of types) assert.equal(editor.add(type, ShapeForm.defaults(type, editor.doc)), '');
  return editor;
}
const labels = ({ doc }) => doc.children.map(ShapeForm.labelOf);
const undoAll = (editor) => {
  let steps = 0;
  for (; editor.canUndo; steps++) editor.undo();
  return steps;
};

test('adding selects the new shape and names it', () => {
  const editor = start('rect', 'star', 'star');
  assert.deepEqual(labels(editor), ['Rectangle', 'Star', 'Star 2']);
  assert.equal(editor.element.name, 'Star 2');
  assert.equal(undoAll(editor), 3);
  assert.equal(editor.element, null);
});

test('another one is like the selected shape, 10 pixels further and on top', () => {
  const editor = start('star', 'rect');
  const [star] = editor.doc.children;
  editor.select(star.id);
  editor.change('rotate', 20);
  editor.renameShape(star.id, 'Sun');
  const before = ShapeForm.read(editor.element).values;
  assert.equal(editor.addAnother(), '');
  assert.deepEqual(labels(editor), ['Sun', 'Rectangle', 'Star']);
  const { cx, cy, ...after } = ShapeForm.read(editor.element).values;
  assert.deepEqual([cx - before.cx, cy - before.cy].map((by) => Math.round(by * 1e4) / 1e4), [10, 10]);
  for (const key of ['points', 'r', 'inner', 'rotate']) assert.ok(Math.abs(after[key] - before[key]) < 1e-4, key);
  editor.undo();
  assert.equal(editor.doc.children.length, 2);
  // 10 pixels of a page that shows its drawing twice as large are 5 of its units.
  const large = Editor.create({ doc: SvgDoc.create({ width: 200, height: 200, viewBox: { x: 0, y: 0, width: 100, height: 100 } }) });
  large.add('circle', ShapeForm.defaults('circle', large.doc));
  large.addAnother();
  assert.equal(large.element.cx, 55);
});

test('typing in a field is one undo step, and each field and visit its own', () => {
  const editor = start('rect');
  for (const width of [2, 20, 200]) editor.change('width', width);
  for (const height of [1, 10]) editor.change('height', height);
  editor.endStep();
  editor.change('height', 15);
  assert.deepEqual([editor.element.width, editor.element.height], [200, 15]);
  editor.undo();
  assert.equal(editor.element.height, 10);
  editor.undo();
  assert.deepEqual([editor.element.width, editor.element.height], [200, 100]);
  editor.undo();
  assert.equal(editor.element.width, 160);
  editor.redo();
  assert.equal(editor.element.width, 200);
});

test('a drag is one step, and none when it ends where it began or is canceled', () => {
  const editor = start('rect');
  const { x, y } = editor.element;
  const drag = editor.drag();
  for (const by of [1, 5, 20]) drag.to(by, -by);
  drag.end();
  assert.deepEqual([editor.element.x, editor.element.y], [x + 20, y - 20]);
  for (const finish of ['end', 'cancel']) {
    const other = editor.drag();
    other.to(9, 9);
    if (finish === 'end') other.to(0, 0);
    other[finish]();
    assert.equal(editor.element.x, x + 20);
  }
  editor.undo();
  assert.equal(editor.element.x, x);
  assert.equal(undoAll(editor), 1);
});

test('nudges in a row are one step', () => {
  const editor = start('circle');
  editor.nudge(1, 0);
  editor.nudge(10, 0);
  assert.equal(editor.element.cx, 251);
  assert.equal(undoAll(editor), 2);
});

test('the actions of the menu', () => {
  const editor = start('rect', 'circle', 'line');
  const [rect, circle] = editor.doc.children.map(({ id }) => id);
  const act = (action, id, expected) => {
    assert.equal(editor.act(action, id), '');
    assert.deepEqual(labels(editor), expected, action);
  };
  act('forward', rect, ['Circle', 'Rectangle', 'Line']);
  act('back', rect, ['Rectangle', 'Circle', 'Line']);
  act('front', rect, ['Circle', 'Line', 'Rectangle']);
  act('bottom', rect, ['Rectangle', 'Circle', 'Line']);
  assert.equal(editor.element.type, 'line', 'the selection stays');
  act('duplicate', circle, ['Rectangle', 'Circle', 'Circle 2', 'Line']);
  assert.deepEqual([editor.element.cx, editor.element.cy, editor.element.transform], [250, 190, { ...SvgDoc.NO_TRANSFORM }]);
  editor.moveTo(editor.selected, 0);
  assert.deepEqual(labels(editor), ['Circle 2', 'Rectangle', 'Circle', 'Line']);
  editor.renameShape(circle, '  Sun ');
  act('hide', circle, ['Circle 2', 'Rectangle', 'Sun', 'Line']);
  assert.equal(SvgDoc.find(editor.doc, circle).visible, false);
  editor.renameShape(circle, '');
  act('delete', editor.selected, ['Rectangle', 'Circle', 'Line']);
  assert.equal(editor.element, null);
});

test('locked shapes stay as they are', () => {
  const editor = start('rect');
  const { id } = editor.element;
  editor.act('lock', id);
  const { doc } = editor;
  editor.nudge(1, 1);
  editor.change('width', 5);
  assert.equal(editor.drag(), null);
  assert.notEqual(editor.act('delete', id), '');
  assert.equal(editor.doc, doc);
  editor.act('lock', id);
  assert.equal(editor.act('delete', id), '');
  assert.equal(editor.doc.children.length, 0);
});

test('a new page size keeps the scale of the drawing', () => {
  const editor = Editor.create({ doc: SvgDoc.create({ width: 100, height: 100, viewBox: { x: 5, y: 5, width: 50, height: 50 } }) });
  editor.setPage('width', 20);
  editor.setPage('width', 200);
  assert.deepEqual(editor.doc.viewBox, { x: 5, y: 5, width: 100, height: 50 });
  editor.setPage('background', '#ffffff');
  assert.equal(undoAll(editor), 2);
});

test('another drawing can be undone, with its name', () => {
  const editor = start('rect');
  editor.rename(' Mine ');
  const { doc } = editor;
  editor.replace(Example.create(), Example.NAME);
  assert.deepEqual([editor.name, editor.doc.children.length, editor.selected], ['Badge', 5, null]);
  editor.undo();
  assert.deepEqual([editor.name, editor.doc], ['Mine', doc]);
  editor.redo();
  editor.rename('');
  assert.equal(editor.name, 'Untitled');
});

test('says what changed, and only when something did', () => {
  const calls = [];
  const editor = Editor.create({ onChange: (what) => calls.push(Object.keys(what).filter((key) => what[key]).join(' ')) });
  editor.add('rect', ShapeForm.defaults('rect', editor.doc));
  editor.select(null);
  editor.select(null);
  editor.rename('A');
  editor.undo();
  assert.deepEqual(calls, ['doc selection', 'selection', 'name', 'doc']);
  assert.equal(editor.add('rect', { ...ShapeForm.defaults('rect', editor.doc), width: -1 }), 'rect: width must be a number, 0 or more');
});

test('the parts of the code know their shape', () => {
  const editor = start('rect', 'circle');
  const { doc } = editor;
  const [rect, circle] = doc.children.map(({ id }) => id);
  const grouped = SvgDoc.group(doc, [rect]);
  const parts = SvgWrite.toParts(grouped.doc);
  const [group] = grouped.ids;
  assert.deepEqual(parts.map(({ ids }) => ids.join(' ')), ['', group, `${group} ${rect}`, group, circle, '']);
  for (const pretty of [true, false]) {
    assert.equal(SvgWrite.joinParts(SvgWrite.toParts(doc, { pretty }), { pretty }), SvgWrite.toSvg(doc, { pretty }));
  }
  assert.doesNotMatch(SvgWrite.toSvg(Example.create()), /transform|NaN/);
});
