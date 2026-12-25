'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDrawing } = require('../unit/helpers.js');
const { SEED, drawings } = require('../random-drawings.js');

const modules = loadDrawing();
const { SvgDoc, SvgGeom, SvgRead, SvgWrite } = modules;
const ROUNDS = 20_000;

// The round trips would not notice a drawing that is wrong in the same way twice.
test(`what is read back is where it was (seed ${SEED})`, () => {
  const make = drawings(modules, SEED + 1);
  for (let round = 0; round < ROUNDS; round++) {
    const element = make.shape([], make.pick(['rect', 'circle', 'ellipse', 'line', 'polyline', 'polygon']));
    const { doc } = SvgDoc.add(SvgDoc.create(), { ...element, visible: true });
    const written = SvgWrite.toSvg(doc, { decimals: 3 });
    const before = SvgGeom.bounds(doc.children[0]);
    const after = SvgGeom.bounds(SvgRead.read(written).doc.children[0]);
    for (const key of Object.keys(before)) assert.ok(Math.abs(before[key] - after[key]) < 0.02, `${key} in ${written}`);
  }
});

test(`random commands keep documents valid and can be undone (seed ${SEED})`, () => {
  const make = drawings(modules, SEED + 2);
  for (let round = 0; round < ROUNDS / 20; round++) {
    let history = SvgDoc.startHistory(make.document());
    const seen = [history.doc];
    for (let step = 0; step < 20; step++) {
      const { doc } = history;
      const all = [...SvgDoc.walk(doc.children)].map(([element]) => element);
      const ids = all.filter(() => make.chance(0.3)).map(({ id }) => id);
      const list = make.pick([doc.children, ...all.filter(({ type }) => type === 'group').map(({ children }) => children)]);
      const siblings = list.filter(() => make.chance(0.5)).map(({ id }) => id);
      const result = make.pick([
        () => SvgDoc.add(doc, make.element([]), { parent: all.find(({ type }) => type === 'group')?.id ?? null, index: 1 }),
        () => SvgDoc.remove(doc, ids.slice(0, 2)),
        () => SvgDoc.update(doc, ids, { opacity: make.random(), transform: make.transform() }),
        () => SvgDoc.reorder(doc, ids, make.pick(['forward', 'back', 'front', 'bottom'])),
        () => (siblings.length ? SvgDoc.group(doc, siblings) : { doc }),
        () => SvgDoc.ungroup(doc, ids),
        () => SvgDoc.duplicate(doc, ids.slice(0, 3), { dx: 5, dy: 5 }),
      ])();
      history = SvgDoc.commit(history, result.doc);
      if (history.doc !== doc) seen.push(history.doc);
    }
    assert.deepEqual(SvgDoc.validate(JSON.parse(JSON.stringify(history.doc))), history.doc);
    for (const doc of seen.toReversed()) {
      assert.equal(history.doc, doc);
      history = SvgDoc.undo(history);
    }
  }
});
