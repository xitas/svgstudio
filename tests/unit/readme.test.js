'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ROOT } = require('./helpers.js');

const readme = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');
const files = (folder) => fs.readdirSync(path.join(ROOT, folder));

// Everything it points to in the repository, in Markdown and in HTML.
const paths = [...readme.matchAll(/\]\(([^)\s]+)\)|\b(?:href|src|srcset)="([^"]+)"/g)]
  .map(([, markdown, html]) => markdown ?? html)
  .filter((address) => !/^(?:https?:|#)/.test(address));

test('links and pictures exist, with the same upper and lower case', () => {
  assert.ok(paths.length > 8);
  for (const each of paths) {
    let folder = '.';
    for (const name of each.split('/')) {
      assert.ok(files(folder).includes(name), each);
      folder = path.join(folder, name);
    }
  }
});

test('pictures of the app are in media/, described and small', () => {
  const tags = [...readme.matchAll(/<img\b[^>]*>/g)].map(([tag]) => tag);
  for (const tag of tags) {
    const alt = tag.match(/\balt="([^"]*)"/)?.[1];
    assert.notEqual(alt, undefined, tag);
    if (tag.includes('src="media/')) assert.ok(alt.length > 40, tag);
  }
  const KB = 1024;
  for (const name of files('media')) {
    assert.match(name, /^[a-z-]+\.(?:png|gif)$/);
    if (name !== 'social-preview.png') assert.ok(paths.includes(`media/${name}`), `${name} is not used`);
    const bytes = fs.readFileSync(path.join(ROOT, 'media', name));
    if (name.endsWith('.gif')) {
      assert.ok(bytes.length < 2048 * KB, `${name} is ${bytes.length} bytes`);
      assert.ok(bytes.readUInt16LE(6) <= 720, `${name} is too wide`);
    } else assert.ok(bytes.length < 300 * KB, `${name} is ${bytes.length} bytes`);
  }
  const social = fs.readFileSync(path.join(ROOT, 'media', 'social-preview.png'));
  assert.deepEqual([social.readUInt32BE(16), social.readUInt32BE(20)], [1280, 640]);
});

test('the project structure lists every script and tool, with its global', () => {
  const tree = readme.match(/## Project structure\n+```\n([^`]*)```/)[1];
  for (const name of files('assets/js')) {
    const line = tree.split('\n').find((each) => each.includes(` ${name} `));
    const defined = fs.readFileSync(path.join(ROOT, 'assets', 'js', name), 'utf8').match(/^const (\w+) = \(/m)?.[1];
    assert.ok(line?.endsWith(defined ? `(global: ${defined})` : '(no global)'), name);
  }
  for (const name of files('tools')) assert.ok(tree.includes(`── ${name} `), name);
});

test('every command exists', () => {
  const { scripts } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  for (const [, name] of readme.matchAll(/`npm run ([\w:-]+)`/g)) assert.ok(scripts[name], name);
  for (const name of Object.keys(scripts)) assert.ok(readme.includes(name), name);
});
