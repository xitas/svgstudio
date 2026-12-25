'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers.js');
const { inlineScriptHashes, updateCsp } = require('../../tools/csp-hash.js');

// SHA-256 of "alert(1)".
const HASH = "'sha256-bhHHL3z2vDgxUt0W3dWQOrprscmda2Y5pLsLg4GF+pI='";
const page = (scriptSrc, body) =>
  `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; ${scriptSrc}; object-src 'none'">${body}`;

test('hashes inline scripts only, each once', () => {
  assert.deepEqual(inlineScriptHashes('<script>alert(1)</script><script>alert(1)</script>'), [HASH]);
  assert.deepEqual(inlineScriptHashes('<script src="a.js"></script><!-- <script>x</script> -->'), []);
});

test('hashes the same with either line ending', () => {
  assert.deepEqual(inlineScriptHashes('<script>\r\na\r\n</script>'), inlineScriptHashes('<script>\na\n</script>'));
});

test('adds missing hashes, drops stale ones and is stable', () => {
  const expected = page(`script-src 'self' ${HASH}`, '<script>alert(1)</script>');
  assert.equal(updateCsp(page("script-src 'self'", '<script>alert(1)</script>')), expected);
  assert.equal(updateCsp(page("script-src 'self' 'sha256-old='", '<script>alert(1)</script>')), expected);
  assert.equal(updateCsp(expected), expected);
  assert.equal(updateCsp(page(`script-src 'self' ${HASH}`, '')), page("script-src 'self'", ''));
});

test('fails when there is no policy to update', () => {
  assert.throws(() => updateCsp('<p></p>'), /No Content-Security-Policy/);
  assert.throws(() => updateCsp(page("style-src 'self'", '')), /no script-src/);
});

test('index.html has the required policy with current hashes', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.equal(updateCsp(html), html, 'run: node tools/csp-hash.js');
  const policy = html.match(/http-equiv="Content-Security-Policy" content="([^"]*)"/)[1];
  const directives = policy.split(';').map((directive) => directive.trim().replace(/ 'sha256-[^']*'/g, ''));
  assert.deepEqual(directives, [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob:",
    "connect-src 'none'",
    "form-action 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ]);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
});
