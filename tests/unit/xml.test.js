'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadScripts } = require('./helpers.js');

const { Xml } = loadScripts(['Xml']);

test('reads elements, attributes and text', () => {
  const { root, instructions } = Xml.parse('\ufeff<?xml version="1.0"?><?look x?>\r\n<a b="1" c=\'&lt;"&#65;&#x42;\'>x<!-- <no> --> &amp; <![CDATA[<y>&amp;]]><d/></a >\n');
  assert.deepEqual([root.name, [...root.attributes]], ['a', [['b', '1'], ['c', '<"AB']]]);
  assert.deepEqual(root.children.slice(0, -1).join(''), 'x & <y>&amp;');
  assert.equal(root.children.at(-1).name, 'd');
  assert.deepEqual(instructions, ['look']);
});

test('passes over a DOCTYPE without declarations', () => {
  for (const doctype of [
    '<!DOCTYPE a>', '<!doctype a >', '<!DOCTYPE a SYSTEM "a.dtd">', "<!DOCTYPE a PUBLIC '-//X//EN'\n  'http://x.example/a.dtd' >", '<!DOCTYPE a SYSTEM "[<!ENTITY>">',
  ]) {
    assert.equal(Xml.parse(`<?xml version="1.0"?><!-- x -->${doctype}\n<a/>`).root.name, 'a', doctype);
  }
});

test('resolves namespaces, whatever the prefix', () => {
  const { root } = Xml.parse('<s:a xmlns:s="urn:s" xmlns:l="http://www.w3.org/1999/xlink" l:href="#x"><b xmlns="urn:b"><c/></b><d x:y="1"/></s:a>');
  const [b, d] = root.children;
  assert.deepEqual([root.name, root.namespace, [...root.attributes.keys()]], ['a', 'urn:s', ['xlink:href']]);
  assert.deepEqual([b.namespace, b.children[0].namespace, d.namespace, [...d.attributes.keys()]], ['urn:b', 'urn:b', '', ['x:y']]);
});

test('refuses everything that is not plain XML', () => {
  for (const [text, reason] of [
    ['', /No element/], ['text', /outside/], ['<a>', /not closed/], ['<a></b>', /does not match/], ['</a>', /does not match/], ['<a/><b/>', /More than one/],
    ['<a/>x', /outside/], ['<a b/>', /bad attribute/], ['<a b=c/>', /bad attribute/], ['<a b="<"/>', /bad attribute/], ['<a b="1"c="2"/>', /bad attribute/],
    ['<a b="1" b="2"/>', /repeated/], ['<1/>', /bad tag/], ['<a', /bad attribute/], ['<!-- x', /Unfinished comment/], ['<a><![CDATA[x</a>', /Unfinished CDATA/],
    ['<?x', /Unfinished instruction/], ['<a>&nbsp;</a>', /Unknown entity &nbsp;/], ['<a>a & b</a>', /bad character reference/], ['<a>&#0;</a>', /bad character reference/],
    ['<a>&#xD800;</a>', /bad character reference/], ['<a>&#x110000;</a>', /bad character reference/], ['<a>\u0001</a>', /does not allow/], ['<a>\ud800</a>', /does not allow/],
    ['<!doctype a [<!ENTITY b "c">]><a>&b;</a>', /own DOCTYPE declarations/], ['<!DOCTYPE a PUBLIC "x" "y" []><a/>', /own DOCTYPE declarations/],
    ['<!DOCTYPE a SYSTEM "x"[<!ENTITY % b SYSTEM "c"> %b;]><a/>', /own DOCTYPE declarations/], ['<!DOCTYPE a><a>&b;</a>', /Unknown entity &b;/],
    ['<!DOCTYPE><a/>', /bad DOCTYPE/], ['<!DOCTYPE a PUBLIC "x"><a/>', /bad DOCTYPE/], ['<!DOCTYPE a "x"><a/>', /bad DOCTYPE/], ['<!DOCTYPE a', /bad DOCTYPE/],
    ['<a/><!DOCTYPE a>', /bad DOCTYPE/], ['<a><!DOCTYPE a></a>', /bad DOCTYPE/], ['<!DOCTYPE a><!DOCTYPE a><a/>', /bad DOCTYPE/], ['<!DOCTYPEa><a/>', /bad DOCTYPE/],
    ['<a><!ENTITY b "c"></a>', /declaration/],
  ]) {
    assert.throws(() => Xml.parse(text), (error) => error instanceof Xml.XmlError && reason.test(error.message), text);
  }
  assert.throws(() => Xml.parse('<a>\n\n<b></a>'), /line 3/);
});

test('limits depth and size', () => {
  const nested = (depth) => '<a>'.repeat(depth) + '</a>'.repeat(depth);
  assert.ok(Xml.parse(nested(64)));
  assert.throws(() => Xml.parse(nested(65)), /more than 64 levels/);
  assert.throws(() => Xml.parse(`<a>${'<b/>'.repeat(5)}</a>`, { maxElements: 5 }), /More than 5 elements/);
});
