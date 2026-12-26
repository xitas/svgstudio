'use strict';

// A small, strict XML parser for files that can't be trusted. Pure: it builds
// plain objects and never touches the page.
//
// A DOCTYPE may only name a kind of document, which is passed over: the DTD it
// points to is never loaded. One with declarations of its own is refused, and
// with it every entity. Only the five entities of XML itself and character
// numbers are read.
//
// parse() returns { root, instructions }. An element is { name, namespace,
// attributes, children }: the name without its prefix, the attributes in a Map,
// and children that are elements or strings. `instructions` has the names of the
// <?…?> parts, other than <?xml?>.
const Xml = (() => {
  class XmlError extends Error {}

  const OWN_DECLARATIONS =
    "This file has its own DOCTYPE declarations, which SVGStudio doesn't read yet. " +
    "In Illustrator, save again with 'Preserve Illustrator Editing Capabilities' turned off.";

  // The prefixes these always get in the names of attributes.
  const PREFIXES = new Map([
    ['http://www.w3.org/1999/xlink', 'xlink'],
    ['http://www.inkscape.org/namespaces/inkscape', 'inkscape'],
  ]);
  const ENTITIES = new Map([['lt', '<'], ['gt', '>'], ['amp', '&'], ['quot', '"'], ['apos', "'"]]);

  const NAME_PATTERN = '[A-Za-z_\\u0080-\\uffff][\\w.\\-\\u0080-\\uffff]*(?::[A-Za-z_\\u0080-\\uffff][\\w.\\-\\u0080-\\uffff]*)?';
  const NAME = new RegExp(NAME_PATTERN, 'y');
  const ATTRIBUTE = new RegExp(`[ \\t\\n\\r]+(${NAME_PATTERN})[ \\t\\n\\r]*=[ \\t\\n\\r]*(?:"([^"<]*)"|'([^'<]*)')`, 'y');
  const TAG_END = /[ \t\n\r]*(\/?)>/y;
  const LITERAL = `[ \\t\\n]+(?:"[^"]*"|'[^']*')`;
  // Up to its end, or to the start of its own declarations.
  const DOCTYPE = new RegExp(`<!DOCTYPE[ \\t\\n]+${NAME_PATTERN}(?:[ \\t\\n]+(?:SYSTEM|PUBLIC${LITERAL})${LITERAL})?[ \\t\\n]*([>[])`, 'iy');
  const FORBIDDEN = /[^\t\n\r\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/u;

  function parse(source, { maxDepth = 64, maxElements = 10_000 } = {}) {
    const text = source.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n');
    const instructions = [];
    const open = []; // { element, name, scope } from the root inwards.
    let root = null;
    let hasDoctype = false;
    let elements = 0;
    let at = 0;

    const fail = (reason, position = at) => {
      const line = text.slice(0, position).split('\n').length;
      throw new XmlError(`${reason} (line ${line})`);
    };

    const decode = (value) => {
      if (!value.includes('&')) return value;
      return value.replace(/&(?:#(\d{1,8});|#x([\da-f]{1,8});|([a-z]{1,8});)?/gi, (_, decimal, hex, name) => {
        if (name) return ENTITIES.get(name) ?? fail(`Unknown entity &${name};`);
        const code = decimal ? parseInt(decimal, 10) : parseInt(hex ?? '', 16);
        if (!(code <= 0x10ffff) || FORBIDDEN.test(String.fromCodePoint(code))) fail('A bad character reference');
        return String.fromCodePoint(code);
      });
    };

    const addText = (value) => {
      if (open.length) open.at(-1).element.children.push(value);
      else if (/[^ \t\n\r]/.test(value)) fail('Text outside the outermost element');
    };

    // Skips to the end of a part that began with `start`.
    const readUntil = (start, end, what) => {
      const from = at + start.length;
      const to = text.indexOf(end, from);
      if (to < 0) fail(`Unfinished ${what}`);
      at = to + end.length;
      return text.slice(from, to);
    };

    const split = (name) => (name.includes(':') ? name.split(':') : ['', name]);

    const readStartTag = () => {
      NAME.lastIndex = at + 1;
      const name = NAME.exec(text)?.[0] ?? fail('A bad tag');
      let position = NAME.lastIndex;
      const outer = open.at(-1)?.scope ?? new Map();
      let scope = outer;
      const raw = new Map();
      for (;;) {
        ATTRIBUTE.lastIndex = position;
        const match = ATTRIBUTE.exec(text);
        if (!match) break;
        position = ATTRIBUTE.lastIndex;
        const [, key, double, single] = match;
        if (raw.has(key)) fail(`A repeated attribute in <${name}>`);
        const value = decode((double ?? single).replace(/[\t\n]/g, ' '));
        raw.set(key, value);
        const [prefix, local] = split(key);
        if (key !== 'xmlns' && prefix !== 'xmlns') continue;
        if (scope === outer) scope = new Map(outer);
        scope.set(prefix ? local : '', value);
      }
      TAG_END.lastIndex = position;
      const end = TAG_END.exec(text) ?? fail(`A bad attribute in <${name}>`);

      const attributes = new Map();
      for (const [key, value] of raw) {
        const [prefix, local] = split(key);
        if (key === 'xmlns' || prefix === 'xmlns') continue;
        attributes.set(prefix ? `${PREFIXES.get(scope.get(prefix)) ?? prefix}:${local}` : local, value);
      }
      const [prefix, local] = split(name);
      // An undeclared prefix stands for itself.
      const element = { name: local, namespace: scope.get(prefix) ?? prefix, attributes, children: [] };
      if (open.length) open.at(-1).element.children.push(element);
      else if (root) fail('More than one outermost element');
      else root = element;
      if (++elements > maxElements) fail(`More than ${maxElements} elements`);
      if (open.length >= maxDepth) fail(`Elements nested more than ${maxDepth} levels deep`);
      if (!end[1]) open.push({ element, name, scope });
      at = TAG_END.lastIndex;
    };

    const forbidden = text.search(FORBIDDEN);
    if (forbidden >= 0) fail('A character that XML does not allow', forbidden);
    while (at < text.length) {
      if (text[at] !== '<') {
        const next = text.indexOf('<', at);
        const end = next < 0 ? text.length : next;
        addText(decode(text.slice(at, end)));
        at = end;
      } else if (text.startsWith('<!--', at)) {
        readUntil('<!--', '-->', 'comment');
      } else if (text.startsWith('<![CDATA[', at)) {
        addText(readUntil('<![CDATA[', ']]>', 'CDATA section'));
      } else if (text.startsWith('<!', at)) {
        if (!/^<!doctype/i.test(text.slice(at, at + 9))) fail('A declaration, which is not allowed');
        DOCTYPE.lastIndex = at;
        const end = DOCTYPE.exec(text)?.[1];
        if (end === '[') throw new XmlError(OWN_DECLARATIONS);
        if (!end || root || hasDoctype) fail('A bad DOCTYPE');
        hasDoctype = true;
        at = DOCTYPE.lastIndex;
      } else if (text.startsWith('<?', at)) {
        const target = readUntil('<?', '?>', 'instruction').split(/[ \t\n]/, 1)[0];
        if (target.toLowerCase() !== 'xml') instructions.push(target);
      } else if (text.startsWith('</', at)) {
        const name = readUntil('</', '>', 'end tag').trimEnd();
        if (name !== open.pop()?.name) fail('An end tag that does not match its start tag');
      } else {
        readStartTag();
      }
    }
    if (open.length) fail(`<${open.at(-1).name}> is not closed`);
    if (!root) fail('No element');
    return { root, instructions };
  }

  return { parse, XmlError };
})();
