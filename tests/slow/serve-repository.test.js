'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');

// Starts the real command and checks every tracked file against the disk.
test('the serve command delivers every tracked file and no dotfile', async (t) => {
  const server = spawn(process.execPath, ['tools/serve.js', '0'], { cwd: ROOT });
  t.after(() => server.kill());
  const base = await new Promise((resolve, reject) => {
    let output = '';
    server.stdout.on('data', (chunk) => {
      output += chunk;
      const url = output.match(/Serving (\S+)\n/)?.[1];
      if (url) resolve(url);
    });
    server.on('error', reject);
    server.on('exit', (code) => reject(new Error(`The server exited early with code ${code}`)));
  });

  const files = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' }).split('\0').filter(Boolean);
  assert.ok(files.includes('index.html'));
  for (const file of files) {
    const response = await fetch(base + file.split('/').map(encodeURIComponent).join('/'));
    const body = Buffer.from(await response.arrayBuffer());
    if (file.split('/').some((name) => name.startsWith('.'))) {
      assert.equal(response.status, 403, file);
    } else {
      assert.equal(response.status, 200, file);
      assert.ok(body.equals(fs.readFileSync(path.join(ROOT, file))), `${file} differs`);
    }
  }
});
