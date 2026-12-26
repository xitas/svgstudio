'use strict';

// Puts a drawing into a link, and reads it back. The link's fragment (#s1=…)
// holds everything; browsers never send it to a server. Like the links of Text
// Diff and RegexLab: base64url of a version byte, the CRC-32 of the JSON (4
// bytes, highest first) and the JSON, compressed with deflate-raw. No DOM.
const Share = (() => {
  const VERSION = 1;
  const PREFIX = '#s1=';
  // Links made from a file on disk point here, so they never hold its path.
  const PUBLIC_URL = 'https://xitas.github.io/svgstudio/';
  const MAX_LINK = 32_000; // Characters in a whole link.
  const MAX_JSON = 2 * 1024 * 1024; // Bytes after decompressing.
  const DAMAGED = 'This shared link is damaged or incomplete.';
  const NEWER = 'This shared link was made by a newer version of SVGStudio.';

  function crc32(bytes) {
    let crc = ~0;
    for (const byte of bytes) {
      crc ^= byte;
      for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
    return ~crc >>> 0;
  }

  // Sends bytes through a stream, and stops when more than `limit` come out.
  async function pipe(stream, bytes, limit) {
    const writer = stream.writable.getWriter();
    // Errors also reach the reader, which reports them.
    writer.write(bytes).catch(() => {});
    writer.close().catch(() => {});
    const reader = stream.readable.getReader();
    const chunks = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        reader.cancel().catch(() => {});
        throw new Error(DAMAGED);
      }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const chunk of chunks) {
      all.set(chunk, at);
      at += chunk.length;
    }
    return all;
  }

  function toBase64url(bytes) {
    let binary = '';
    for (let at = 0; at < bytes.length; at += 0x8000) binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  }

  function fromBase64url(text) {
    if (!/^[\w-]*$/.test(text) || text.length % 4 === 1) throw new Error(DAMAGED);
    const binary = atob(text.replaceAll('-', '+').replaceAll('_', '/'));
    const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
    // The same bytes can be written in only one way.
    if (toBase64url(bytes) !== text) throw new Error(DAMAGED);
    return bytes;
  }

  // The data for a link to { name, doc }, or null when it is too much.
  async function encode({ name, doc }) {
    const bytes = new TextEncoder().encode(JSON.stringify({ name, project: SvgWrite.projectOf(doc) }));
    if (bytes.length > MAX_JSON) return null;
    const packed = await pipe(new CompressionStream('deflate-raw'), bytes, Infinity);
    const all = new Uint8Array(5 + packed.length);
    all[0] = VERSION;
    new DataView(all.buffer).setUint32(1, crc32(bytes));
    all.set(packed, 5);
    return toBase64url(all);
  }

  // Reads what encode() returned. Throws an Error with a message for the page.
  async function decode(data) {
    if (data.length > MAX_LINK) throw new Error(DAMAGED);
    const all = fromBase64url(data);
    if (all.length < 6) throw new Error(DAMAGED);
    if (all[0] !== VERSION) throw new Error(NEWER);
    let json;
    try {
      const bytes = await pipe(new DecompressionStream('deflate-raw'), all.subarray(5), MAX_JSON);
      if (crc32(bytes) !== new DataView(all.buffer).getUint32(1)) throw new Error(DAMAGED);
      json = JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes));
    } catch {
      throw new Error(DAMAGED);
    }
    return read(json);
  }

  function read(json) {
    const isKnown = json !== null && typeof json === 'object' && !Array.isArray(json) && Object.keys(json).sort().join() === 'name,project';
    if (!isKnown || !Library.isName(json.name)) throw new Error(DAMAGED);
    if (json.project?.app === 'SVGStudio' && json.project.version > SvgWrite.PROJECT_VERSION) throw new Error(NEWER);
    try {
      return { name: json.name, doc: SvgWrite.readProject(json.project) };
    } catch {
      throw new Error(DAMAGED);
    }
  }

  // The data in the fragment of an address, or null when it has none.
  const fromHash = (hash) => (hash.startsWith(PREFIX) ? hash.slice(PREFIX.length) : null);

  // The link to { name, doc }, on the page's own address if that is on the web.
  // Null when it would be too long.
  async function create(address, work) {
    const data = await encode(work);
    const base = /^https?:/i.test(address) ? address.replace(/[?#][^]*$/, '') : PUBLIC_URL;
    const link = base + PREFIX + data;
    return data === null || link.length > MAX_LINK ? null : link;
  }

  return { PUBLIC_URL, MAX_LINK, MAX_JSON, DAMAGED, encode, decode, fromHash, create };
})();
