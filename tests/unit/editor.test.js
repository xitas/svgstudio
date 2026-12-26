'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const modules = loadEditor();
const { Gradients, PathEdit, Editor, Example, Resize, ShapeForm, SvgDoc, SvgGeom, SvgWrite } = modules;
const move = Resize.translation;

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
  for (const by of [1, 5, 20]) drag.to(move(by, -by));
  drag.end();
  assert.deepEqual([editor.element.x, editor.element.y], [x + 20, y - 20]);
  for (const finish of ['end', 'cancel']) {
    const other = editor.drag();
    other.to(move(9, 9));
    if (finish === 'end') other.to(move(0, 0));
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
  assert.equal(editor.element.type, 'rect', 'what is changed is selected');
  act('duplicate', circle, ['Rectangle', 'Circle', 'Circle 2', 'Line']);
  assert.deepEqual([editor.element.cx, editor.element.cy, editor.element.transform], [250, 190, { ...SvgDoc.NO_TRANSFORM }]);
  editor.moveTo(editor.ids[0], 0);
  assert.deepEqual(labels(editor), ['Circle 2', 'Rectangle', 'Circle', 'Line']);
  editor.renameShape(circle, '  Sun ');
  act('hide', circle, ['Circle 2', 'Rectangle', 'Sun', 'Line']);
  assert.equal(SvgDoc.find(editor.doc, circle).visible, false);
  editor.renameShape(circle, '');
  act('delete', editor.doc.children[0].id, ['Rectangle', 'Circle', 'Line']);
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

test('each drawing keeps its own name and origin when undo goes from one to the other', () => {
  const editor = Editor.create({ name: 'A', origin: 'a' });
  editor.add('rect', ShapeForm.defaults('rect', editor.doc));
  editor.replace(Example.create(), 'B', 'b');
  editor.act('delete', editor.doc.children[0].id);
  editor.origin = 'b2';
  editor.rename('B2');
  editor.undo();
  assert.deepEqual([editor.name, editor.origin, editor.doc.children.length], ['B2', 'b2', 5]);
  editor.undo();
  assert.deepEqual([editor.name, editor.origin, editor.doc.children.length], ['A', 'a', 1]);
  editor.redo();
  assert.deepEqual([editor.name, editor.origin], ['B2', 'b2']);
  editor.update(Editor.newPage());
  assert.deepEqual([editor.name, editor.origin, editor.doc.children.length], ['B2', 'b2', 0]);
});

test('another drawing can be undone, with its name', () => {
  const editor = start('rect');
  editor.rename(' Mine ');
  const { doc } = editor;
  editor.replace(Example.create(), Example.NAME);
  assert.deepEqual([editor.name, editor.doc.children.length, editor.ids.length], ['Badge', 5, 0]);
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

// ===== Several shapes and groups =====

const box = (x, y, width = 10, height = 10, more = {}) => SvgDoc.createElement('rect', { x, y, width, height, ...more });
function withShapes(...elements) {
  const editor = Editor.create({ doc: SvgDoc.add(SvgDoc.create({ width: 200, height: 100 }), elements).doc });
  return { editor, ids: editor.doc.children.map(({ id }) => id) };
}
const round = (value) => Math.round(value * 1e4) / 1e4 + 0;
const boxesOf = (editor) => editor.siblings.map((one) => Object.values(editor.boxOf([one])).map(round));

test('several shapes are selected and changed together, except locked ones', () => {
  const { editor, ids } = withShapes(box(0, 0), box(20, 0, 10, 10, { locked: true }), box(50, 40));
  editor.select(ids[0]);
  editor.toggle(ids[1]);
  editor.toggle(ids[2]);
  assert.equal(editor.element, null);
  assert.deepEqual(editor.boxOf(), { x: 0, y: 0, width: 60, height: 50 });
  editor.nudge(5, 5);
  assert.deepEqual(boxesOf(editor), [[5, 5, 10, 10], [20, 0, 10, 10], [55, 45, 10, 10]]);
  assert.notEqual(editor.act('delete'), '');
  editor.toggle(ids[1]);
  assert.equal(editor.act('duplicate'), '');
  assert.deepEqual(boxesOf(editor).slice(-2), [[8, 8, 10, 10], [58, 48, 10, 10]]);
  assert.deepEqual(labels(editor), ['Rectangle', 'Rectangle', 'Rectangle', 'Rectangle 2', 'Rectangle 3']);
  assert.equal(editor.act('delete'), '');
  assert.equal(editor.doc.children.length, 3);
});

test('aligns to the selection, or one shape to the canvas', () => {
  for (const [side, expected] of [
    ['left', [[0, 0], [0, 40]]], ['center', [[25, 0], [20, 40]]], ['right', [[50, 0], [40, 40]]],
    ['top', [[0, 0], [40, 0]]], ['middle', [[0, 20], [40, 20]]], ['bottom', [[0, 40], [40, 40]]],
  ]) {
    const { editor, ids } = withShapes(box(0, 0), box(40, 40, 20, 10, { transform: { rotate: 0 } }));
    editor.select(ids);
    assert.equal(editor.act(`align-${side}`), '');
    const places = boxesOf(editor).map(([x, y]) => [x, y]);
    assert.deepEqual(places, expected, side);
    editor.select(ids[1]);
    editor.act(`align-${side}`);
    const [x, y] = boxesOf(editor)[1];
    const target = { left: [0, y], center: [90, y], right: [180, y], top: [x, 0], middle: [x, 45], bottom: [x, 90] }[side];
    assert.deepEqual([x, y], target, `${side} of the canvas`);
  }
});

test('distributes with equal gaps between the outermost two', () => {
  const { editor, ids } = withShapes(box(100, 0), box(0, 30), box(10, 10, 30, 10));
  editor.select(ids.slice(0, 2));
  editor.act('distribute-x');
  assert.equal(editor.canUndo, false, 'two have nothing to share');
  editor.select(ids);
  editor.act('distribute-x');
  assert.deepEqual(boxesOf(editor).map(([x]) => x), [100, 0, 40]);
  editor.act('distribute-y');
  assert.deepEqual(boxesOf(editor).map(([, y]) => y), [0, 30, 15]);
  editor.undo();
  editor.undo();
  assert.equal(editor.canUndo, false);
});

test('grouping and ungrouping leave everything where it is', () => {
  const { editor, ids } = withShapes(box(0, 0), box(30, 20, 20, 10, { transform: { rotate: 30 } }), box(90, 10));
  const before = boxesOf(editor);
  editor.select(ids.slice(0, 2));
  assert.equal(editor.act('group'), '');
  assert.deepEqual(labels(editor), ['Group', 'Rectangle']);
  // Turned and scaled as a whole, and then taken apart.
  const center = [25, 15];
  editor.drag().to(Resize.turnMatrix(center, 40));
  editor.act('flip-x');
  const turned = editor.siblings[0].children.map((one) => Object.values(SvgGeom.bounds(one, { parentMatrix: SvgGeom.matrixOf(editor.siblings[0]) })).map(round));
  editor.act('ungroup');
  assert.deepEqual(editor.ids, ids.slice(0, 2));
  boxesOf(editor).slice(0, 2).forEach((one, i) => one.forEach((value, j) => assert.ok(Math.abs(value - turned[i][j]) < 0.001)));
  undoAll(editor);
  assert.deepEqual(boxesOf(editor), before);
});

test('works inside a group, also one that is turned', () => {
  const { editor, ids } = withShapes(box(0, 0), box(30, 20), box(90, 10));
  editor.select(ids.slice(0, 2));
  editor.act('group');
  const [group] = editor.ids;
  editor.drag().to(Resize.turnMatrix([20, 15], 90));
  assert.equal(editor.reachable([group, ids[0]]), group);
  editor.enter(group);
  assert.equal(editor.reachable([group, ids[0]]), ids[0]);
  assert.equal(editor.reachable([ids[2]]), ids[2]);
  editor.select(ids[0]);
  assert.equal(editor.context, group);
  const [x, y] = boxesOf(editor)[0];
  const [other] = [boxesOf(editor)[1]];
  editor.nudge(7, 3);
  assert.deepEqual(boxesOf(editor)[0].slice(0, 2), [x + 7, y + 3], 'as seen in the drawing');
  assert.deepEqual(boxesOf(editor)[1], other, 'the others stay');

  // What is added goes into the group, to the middle of the drawing.
  editor.add('circle', { ...ShapeForm.defaults('circle', editor.doc), r: 5 });
  assert.equal(editor.siblings.length, 3);
  assert.deepEqual(boxesOf(editor)[2], [95, 45, 10, 10]);
  editor.leave();
  assert.deepEqual([editor.context, editor.ids], [null, [group]]);
  // Without its last shape, a group goes as well.
  editor.select(editor.siblings[0].children.map(({ id }) => id));
  editor.act('delete');
  assert.deepEqual([editor.context, editor.doc.children.map(({ id }) => id)], [null, [ids[2]]]);
  editor.undo();
  assert.equal(editor.doc.children.length, 2);
});

test('gradients are shared when they are the same, and gone without use', () => {
  const { editor, ids } = withShapes(box(0, 0), box(30, 20));
  const { Gradients } = modules;
  const one = Gradients.fromColor('#112233');
  for (const id of ids) {
    editor.select(id);
    editor.change('fill', one);
  }
  assert.equal(editor.doc.gradients.length, 1);
  assert.equal(editor.element.fill.gradient, editor.siblings[0].fill.gradient);
  assert.equal(SvgWrite.toSvg(editor.doc).match(/<linearGradient/g).length, 1);
  // Changing one leaves the other, and going back shares again.
  const { id: _, ...shared } = editor.doc.gradients[0];
  editor.change('fill', { ...shared, spread: 'reflect' });
  assert.equal(editor.doc.gradients.length, 2);
  const { gradient } = editor.element.fill;
  editor.change('fill', { ...shared, spread: 'repeat' });
  assert.equal(editor.element.fill.gradient, gradient, 'its own one is changed');
  editor.change('fill', one);
  assert.equal(editor.doc.gradients.length, 1);
  editor.change('fill', '#ff0000');
  editor.select(ids[0]);
  editor.change('fill', 'none');
  assert.equal(editor.doc.gradients.length, 0);
  assert.equal(editor.canUndo, true);
});

test('a gradient on a level line gets a place in the drawing, to be seen', () => {
  const editor = Editor.create();
  editor.add('line', { ...ShapeForm.defaults('line', editor.doc), stroke: Gradients.fromColor('#ff0000') });
  const [{ units, x1, y1, x2, y2 }] = editor.doc.gradients;
  assert.deepEqual([units, x1, y1, x2, y2], ['userSpaceOnUse', 160, 180, 320, 180]);
  editor.change('stroke', Gradients.withType(Gradients.fromColor('#ff0000'), 'radial'));
  assert.deepEqual([editor.doc.gradients.length, editor.doc.gradients[0].cx, editor.doc.gradients[0].r], [1, 240, 80]);
});

test('dragging points and gradients is one step each', () => {
  const editor = Editor.create();
  editor.add('path', { ...ShapeForm.defaults('path', editor.doc), d: [['M', 0, 0], ['L', 10, 10]], fill: Gradients.fromColor('#ff0000') });
  const parts = PathEdit.read(editor.element.d);
  const points = editor.dragPath();
  for (const x of [20, 30]) points.to(PathEdit.movePoint(parts, [0, 1], x, 5));
  points.end();
  assert.deepEqual(editor.element.d, [['M', 0, 0], ['L', 30, 5]]);
  const paint = editor.dragPaint('fill');
  paint.to(Gradients.change(editor.doc.gradients[0], editor.boxOf(), 'angle', 90));
  assert.equal(editor.doc.gradients.length, 1);
  paint.cancel();
  assert.equal(editor.doc.gradients[0].x2, 1);
  assert.equal(undoAll(editor), 2);
});
