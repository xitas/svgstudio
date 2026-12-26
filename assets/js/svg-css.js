'use strict';

// Reads the simple part of CSS that drawing programs write. Pure: nothing is
// loaded or run, and values stay text for the importer to check.
//
// A selector can be a class, an element name or an id, or a list of those.
// Rules with anything else, and @rules, are counted and left out.
const SvgCss = (() => {
  // More than any real drawing has. They keep a hostile file from taking long.
  const MAX_SELECTORS = 10_000;
  const MAX_VALUE = 1000;

  const SELECTOR = /^[.#]?(?:--|-?[a-z_\u0080-\uffff])[\w\-\u0080-\uffff]*$/i;

  function withoutComments(text) {
    const kept = [];
    let from = 0;
    let quote = '';
    for (let i = 0; i < text.length; i++) {
      const char = text[i];
      if (char === '\\') i += 1;
      else if (quote) {
        if (char === quote || char === '\n') quote = '';
      } else if (char === '"' || char === "'") quote = char;
      else if (char === '/' && text[i + 1] === '*') {
        kept.push(text.slice(from, i));
        const end = text.indexOf('*/', i + 2);
        from = end < 0 ? text.length : end + 2;
        i = from - 1;
      }
    }
    kept.push(text.slice(from));
    return kept.join(' ');
  }

  // The position of the next of the characters `ends`, or the length of the
  // text. Those in quotes and brackets don't count.
  function find(text, ends, from) {
    let quote = '';
    let depth = 0;
    for (let i = from; i < text.length; i++) {
      const char = text[i];
      if (char === '\\') i += 1;
      else if (quote) {
        if (char === quote || char === '\n') quote = '';
      } else if (char === '"' || char === "'") quote = char;
      else if (char === '(' || char === '[') depth += 1;
      else if (char === ')' || char === ']') depth = Math.max(0, depth - 1);
      else if (depth === 0 && ends.includes(char)) return i;
    }
    return text.length;
  }

  function split(text, properties) {
    const declarations = [];
    for (let at = 0; at < text.length; ) {
      const end = find(text, ';', at);
      const [, name, rest] = text.slice(at, end).match(/^\s*([\w-]+)\s*:([^]*)$/) ?? [];
      at = end + 1;
      if (!name || !properties.has(name.toLowerCase())) continue;
      const value = rest.replace(/!\s*important\s*$/i, '');
      // Escapes could hide what a value is, and no drawing needs them.
      if (value.trim() && !value.includes('\\')) {
        declarations.push({ name: name.toLowerCase(), value: value.trim(), important: value !== rest });
      }
    }
    return declarations;
  }

  // Reads "name: value; …", as in a style attribute, into a list of
  // { name, value, important } with the names that are in the set `properties`.
  const parseDeclarations = (text, properties) => split(withoutComments(text), properties);

  // Reads a style sheet. Returns { rules, skipped }: a rule is { selectors,
  // declarations }, and `skipped` counts those left out, also in part.
  function parseSheet(source, properties) {
    const text = withoutComments(source).replace(/<!--|-->/g, ' ');
    const rules = [];
    let skipped = 0;
    let count = 0;

    // The end of the block that opens at `from`, and whether it has others in it.
    const readBlock = (from) => {
      let depth = 1;
      let nested = false;
      let at = from;
      while (depth > 0 && at < text.length) {
        at = find(text, '{}', at + 1);
        if (text[at] === '{') {
          depth += 1;
          nested = true;
        } else depth -= 1;
      }
      return { end: at, nested };
    };

    for (let at = 0; ; ) {
      while (at < text.length && /\s/.test(text[at])) at += 1;
      if (at >= text.length) return { rules, skipped };
      if (text[at] === '@') {
        const end = find(text, ';{', at);
        at = (text[end] === '{' ? readBlock(end).end : end) + 1;
        skipped += 1;
        continue;
      }
      const open = find(text, '{', at);
      const { end, nested } = open < text.length ? readBlock(open) : { end: open, nested: true };
      const names = text.slice(at, open).split(',').map((name) => name.trim());
      const selectors = nested ? [] : [...new Set(names.filter((name) => SELECTOR.test(name)))].slice(0, MAX_SELECTORS - count);
      const all = nested ? [] : split(text.slice(open + 1, end), properties);
      const declarations = all.filter(({ value }) => value.length <= MAX_VALUE);
      if (selectors.length < new Set(names).size || declarations.length < all.length) skipped += 1;
      if (selectors.length && declarations.length) rules.push({ selectors, declarations });
      count += selectors.length;
      at = end + 1;
    }
  }

  return { parseDeclarations, parseSheet };
})();
