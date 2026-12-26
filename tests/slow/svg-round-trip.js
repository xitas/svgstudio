'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadDrawing } = require('../unit/helpers.js');
const { SEED, drawings } = require('../random-drawings.js');

const modules = loadDrawing();
const { SvgRead, SvgWrite } = modules;
const ROUNDS = 5_000; // Per file.

// Split over one file for each number of decimals, because files run in parallel.
module.exports = (decimals) => {
  test(`random documents survive write, read, write unchanged, ${decimals} decimals (seed ${SEED})`, () => compare(decimals));
};

function compare(decimals) {
  const make = drawings(modules, SEED + decimals);
  for (let round = 0; round < ROUNDS; round++) {
    const doc = make.document();
    const options = { decimals, pretty: make.chance(0.5) };
    const written = SvgWrite.toSvg(doc, options);
    const again = SvgRead.read(written);
    assert.equal(again.error, null, written);
    assert.equal(again.summary, '', written);
    assert.equal(SvgWrite.toSvg(again.doc, options), written, `round ${round}, ${JSON.stringify(options)}`);
    assert.deepEqual(SvgWrite.fromProject(SvgWrite.toProject(doc)), doc);
  }
}
