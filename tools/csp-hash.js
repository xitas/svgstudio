'use strict';

// Keeps the script hashes in index.html's Content-Security-Policy in step with
// its inline scripts.
// Usage: node tools/csp-hash.js [--check]
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const PAGE = path.join(__dirname, '..', 'index.html');
const CSP = /(<meta\s+http-equiv="Content-Security-Policy"\s+content=")([^"]*)(")/i;

function inlineScriptHashes(html) {
  const hashes = [];
  const scripts = html
    .replace(/\r\n?/g, '\n') // Browsers normalize line endings before hashing.
    .replace(/<!--[\s\S]*?-->/g, '')
    .matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi);
  for (const [, attributes, code] of scripts) {
    if (/(^|\s)src\s*=/i.test(attributes)) continue;
    hashes.push(`'sha256-${crypto.createHash('sha256').update(code).digest('base64')}'`);
  }
  return [...new Set(hashes)];
}

// Returns the page with script-src listing exactly the current hashes.
function updateCsp(html) {
  const policy = html.match(CSP)?.[2];
  if (policy === undefined) throw new Error('No Content-Security-Policy meta tag found');
  let found = false;
  const updated = policy
    .split(';')
    .map((directive) => {
      if (!/^\s*script-src\s/.test(directive)) return directive;
      found = true;
      const kept = directive.trimEnd().replace(/\s+'sha(256|384|512)-[^']*'/g, '');
      return [kept, ...inlineScriptHashes(html)].join(' ');
    })
    .join(';');
  if (!found) throw new Error('The policy has no script-src directive');
  return html.replace(CSP, (_, before, _policy, after) => before + updated + after);
}

module.exports = { inlineScriptHashes, updateCsp };

if (require.main === module) {
  const html = fs.readFileSync(PAGE, 'utf8');
  const updated = updateCsp(html);
  if (updated === html) {
    console.log('CSP script hashes are up to date');
  } else if (process.argv.includes('--check')) {
    console.error('CSP script hashes are out of date. Run: node tools/csp-hash.js');
    process.exitCode = 1;
  } else {
    fs.writeFileSync(PAGE, updated);
    console.log('Updated the CSP script hashes in index.html');
  }
}
