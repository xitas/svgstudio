'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadEditor } = require('./helpers.js');

const { ShapeForm, SvgDoc, SvgGeom } = loadEditor();
const page = SvgDoc.create({ width: 480, height: 360 });

const make = (type, values) => ShapeForm.create(type, { ...ShapeForm.defaults(type, page), ...values }, page);
const edit = (element, key, value) => {
  const { doc, ids } = SvgDoc.add(page, element);
  const properties = ShapeForm.change(SvgDoc.find(doc, ids[0]), key, value);
  return SvgDoc.find(SvgDoc.update(doc, ids, properties).doc, ids[0]);
};
const nearly = (actual, expected, what) => assert.ok(Math.abs(actual - expected) < 1e-4, `${what}: ${actual} is not ${expected}`);

test('the defaults of every type make a valid shape in the middle of the drawing', () => {
  for (const type of ShapeForm.TYPES) {
    const values = ShapeForm.defaults(type, page);
    assert.equal(ShapeForm.problemWith(type, values), '');
    const { fields, look } = ShapeForm.addFields(type);
    for (const key of [...fields, ...look]) assert.deepEqual(ShapeForm.parse(key, ShapeForm.format(key, values[key])).value, values[key], `${type} ${key}`);
    const element = make(type);
    const { doc } = SvgDoc.add(page, element);
    assert.doesNotThrow(() => SvgDoc.validate(doc));
    const box = SvgGeom.bounds(element);
    nearly(box.x + box.width / 2, 240, type);
    // The middle of a star or a pentagon is that of its circle.
    if (!['star', 'text'].includes(type)) nearly(box.y + box.height / 2, 180, type);
    assert.equal(ShapeForm.read(element).kind, type);
  }
  // A viewBox with another origin and size has its own middle and sizes.
  const small = { ...page, viewBox: { x: -12, y: -12, width: 24, height: 24 } };
  const { cx, r } = ShapeForm.create('circle', ShapeForm.defaults('circle', small), small);
  assert.deepEqual([cx, r], [0, 4]);
});

test('says what is wrong with a value', () => {
  for (const [key, text, problem] of [
    ['width', '', 'Width needs a number'],
    ['width', '1e999', 'Width needs a number'],
    ['width', '0', 'Width goes from 0.001 to 1000000'],
    ['sides', '4.5', 'Sides needs a whole number'],
    ['fillOpacity', '101', 'Fill opacity % goes from 0 to 100'],
    ['fill', 'url(#x)', 'Use a color such as #3366cc'],
    ['content', '  ', 'Type some text'],
    ['fontFamily', 'a;b', 'Use font names, such as Arial, sans-serif'],
    ['dasharray', '6 -4', 'Use lengths such as 6 4'],
    ['linecap', 'pointy', 'Line ends: unknown choice'],
  ]) {
    assert.deepEqual(ShapeForm.parse(key, text), { problem }, `${key} ${text}`);
  }
  for (const [key, text, value] of [
    ['width', ' 12.5 ', 12.5], ['fill', '36c', '#3366cc'], ['fill', 'teal', '#008080'], ['fillOpacity', '25', 0.25],
    ['dasharray', '6, 4', [6, 4]], ['dasharray', '', []], ['content', ' Hi', ' Hi'],
  ]) {
    assert.deepEqual(ShapeForm.parse(key, text).value, value, `${key} ${text}`);
  }
  assert.match(ShapeForm.problemWith('line', { fill: '#000000', stroke: 'none', strokeWidth: 2 }), /needs a stroke/);
  assert.match(ShapeForm.problemWith('rect', { fill: 'none', stroke: '#000000', strokeWidth: 0 }), /fill or a stroke/);
});

test('every field reads back what was put into it, and the rest stays', () => {
  const values = {
    x: 33, y: 44, cx: 55, cy: 66, x1: 1, y1: 2, x2: 3, y2: 4, width: 77, height: 88, r: 45, rx: 20, ry: 30, radius: 5, sides: 7,
    points: 8, inner: 60, rotate: 25, content: 'New', fontFamily: 'Arial', fontSize: 31, fontWeight: 400, fill: '#112233',
    fillOpacity: 0.5, stroke: '#445566', strokeOpacity: 0.25, strokeWidth: 7, dasharray: [1, 2], linecap: 'round', linejoin: 'bevel',
    anchor: 'end', letterSpacing: 3, lineHeight: 2,
  };
  for (const type of ShapeForm.TYPES) {
    // Turned and scaled, so that the fields can't just be the numbers of the element.
    const plain = make(type, { rotate: 40 });
    const scaled = type === 'line' ? plain : { ...plain, transform: { ...plain.transform, x: 3, y: 4, scaleX: -2, scaleY: 2 } };
    for (const element of [plain, scaled]) {
      const before = ShapeForm.read(element);
      assert.equal(before.kind, type);
      for (const key of [...before.fields, ...before.look]) {
        const after = ShapeForm.read(edit(element, key, values[key]));
        assert.equal(after.kind, type);
        for (const other of [...before.fields, ...before.look]) {
          const expected = other === key ? values[key] : before.values[other];
          if (typeof expected === 'number') nearly(after.values[other], expected, `${type}: ${other} after changing ${key}`);
          else assert.deepEqual(after.values[other], expected, `${type}: ${other} after changing ${key}`);
        }
      }
    }
  }
});

test('paths, groups and slanted shapes have a place and a size', () => {
  const path = SvgDoc.createElement('path', { d: 'M10 10 L30 10 L30 50 Z' });
  const wide = edit(path, 'width', 40);
  const { fields, values } = ShapeForm.read(wide);
  assert.deepEqual(fields, ['x', 'y', 'width', 'height', 'rotate']);
  assert.deepEqual([values.x, values.y, values.width, values.height], [10, 10, 40, 40]);
  const group = SvgDoc.createElement('group', { children: [path] });
  assert.deepEqual(ShapeForm.read(group).look, []);
  assert.equal(ShapeForm.read(edit(group, 'x', 100)).values.x, 100);
  const slanted = { ...path, transform: { matrix: [1, 0, 1, 1, 0, 0] } };
  assert.deepEqual(ShapeForm.read(slanted).fields, ['x', 'y']);
  assert.equal(ShapeForm.read(edit(slanted, 'y', -5)).values.y, -5);
  // A level line has no height to scale.
  assert.deepEqual(ShapeForm.read(SvgDoc.createElement('polyline', { points: [[0, 0], [9, 0]] })).fields, ['x', 'y', 'width', 'rotate']);
});

test('recognizes regular polygons and stars, also after rounding', () => {
  const rounded = (element) => element.points.map((point) => point.map((value) => Math.round(value * 100) / 100));
  const star = ShapeForm.recognize(rounded(make('star', { points: 7, inner: 30, rotate: 10 })));
  assert.deepEqual([star.kind, star.count, Math.round(star.r), Math.round((100 * star.inner) / star.r)], ['star', 7, 60, 30]);
  assert.equal(ShapeForm.recognize(rounded(make('polygon', { sides: 12 }))).kind, 'polygon');
  assert.equal(ShapeForm.recognize([[0, 0], [10, 0], [5, 3]]), null);
  assert.equal(ShapeForm.recognize([[0, 0], [10, 0], [10, 20], [0, 20]]), null);
});

test('names say what a shape is, and new ones differ', () => {
  const star = make('star');
  assert.equal(ShapeForm.labelOf(star), 'Star');
  assert.equal(ShapeForm.labelOf({ ...star, name: 'Sun' }), 'Sun');
  assert.equal(ShapeForm.freeName([], 'Star'), 'Star');
  assert.equal(ShapeForm.freeName([star, { ...star, name: 'Star 2' }], 'Star 2'), 'Star 3');
});
