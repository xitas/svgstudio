'use strict';

// Random drawings for the slow and the browser tests. The same seed gives the
// same drawings; a failed test says which seed to repeat with SEED=<number>.
const SEED = Number(process.env.SEED ?? Date.now() % 2 ** 32);

// Mulberry32, a small seeded random generator.
function randomizer(seed) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

function drawings({ SvgDoc }, seed) {
  const random = randomizer(seed);
  const chance = (part) => random() < part;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const list = (least, most, make) => Array.from({ length: least + Math.floor(random() * (most - least + 1)) }, make);
  // Often a round number, or one that is halfway between two decimals.
  const between = (low, high) => {
    const value = low + random() * (high - low);
    return pick([value, value, Math.round(value), Math.round(value * 200) / 200]);
  };
  const place = () => between(-100, 200);
  const size = () => between(1, 100);

  // `onlyPoints` leaves out the commands with anything but points in them, and
  // `smallArcs` keeps the radius of arcs under 30, and large enough for its ends.
  function pathData({ onlyPoints = false, smallArcs = false } = {}) {
    const commands = [['M', place(), place()]];
    const makers = {
      L: () => [place(), place()],
      C: () => [place(), place(), place(), place(), place(), place()],
      S: () => [place(), place(), place(), place()],
      Q: () => [place(), place(), place(), place()],
      T: () => [place(), place()],
      ...(!onlyPoints && { H: () => [place()], V: () => [place()], A: () => [size(), size(), between(-180, 180), pick([0, 1]), pick([0, 1]), place(), place()] }),
    };
    for (const letter of list(1, 6, () => pick(Object.keys(makers)))) {
      if (letter === 'A' && smallArcs) {
        const [x, y] = [place(), place()];
        const end = [x + between(-15, 15), y + between(-15, 15)];
        commands.push(['L', x, y], ['A', between(15, 30), between(15, 30), between(-180, 180), pick([0, 1]), pick([0, 1]), ...end]);
      } else commands.push([letter, ...makers[letter]()]);
      if (chance(0.15)) commands.push(['Z']);
      if (chance(0.1)) commands.push(['M', place(), place()], ['L', place(), place()]);
    }
    return commands;
  }

  const geometry = {
    rect: () => ({ x: place(), y: place(), width: size(), height: size(), rx: chance(0.5) ? 0 : size() / 3, ry: chance(0.5) ? 0 : size() / 3 }),
    circle: () => ({ cx: place(), cy: place(), r: size() }),
    ellipse: () => ({ cx: place(), cy: place(), rx: size(), ry: size() }),
    line: () => ({ x1: place(), y1: place(), x2: place(), y2: place() }),
    polyline: () => ({ points: list(2, 6, () => [place(), place()]) }),
    polygon: () => ({ points: list(2, 6, () => [place(), place()]) }),
    path: () => ({ d: pathData() }),
    text: () => ({
      x: place(),
      y: place(),
      content: pick(['Hello', ' two  spaces ', '<b>&amp;"\'', 'Zoë 😀', 'a\nb\t', ']]>', '', '  ', '\u0001x', 'ünï', '-->', 'one\ntwo', '\n a\n\nb \n\n\nc\n', 'x\r\ny']),
      fontFamily: pick(['sans-serif', '"Open Sans", serif', "'A B'", 'Ünicode']),
      fontSize: size(),
      fontWeight: pick([400, 700, 350]),
      fontStyle: pick(['normal', 'italic', 'oblique']),
      anchor: pick(['start', 'middle', 'end']),
      letterSpacing: pick([0, 0, between(-2, 5)]),
      lineHeight: pick([1.2, 1.2, 0, 1, between(0.5, 3)]),
    }),
  };

  function transform() {
    const kind = random();
    if (kind < 0.3) return {};
    if (kind < 0.45) return { x: place(), y: place() };
    if (kind < 0.6) return { rotate: pick([30, 45, 60, 90, -90, 180, 270, between(-360, 360)]) };
    if (kind < 0.9) {
      const factor = () => pick([1, -1, 2, 0.5, between(-3, 3)]);
      return { x: place(), y: place(), rotate: pick([0, 90, between(-360, 360)]), scaleX: factor(), scaleY: factor() };
    }
    return { matrix: [between(-2, 2), between(-2, 2), between(-2, 2), between(-2, 2), place(), place()] };
  }

  const color = () => pick(['#000000', '#ff0000', '#ffffff', `#${Math.floor(random() * 2 ** 24).toString(16).padStart(6, '0')}`]);
  const share = () => pick([1, 1, 0.5, 0, random()]);

  function look(gradients) {
    const paint = () => (gradients.length && chance(0.3) ? { gradient: pick(gradients) } : pick(['none', color(), color()]));
    return {
      fill: paint(),
      fillOpacity: share(),
      fillRule: pick(['nonzero', 'evenodd']),
      stroke: paint(),
      strokeWidth: between(0, 10),
      strokeOpacity: share(),
      dasharray: chance(0.7) ? [] : list(1, 4, () => between(0, 5)),
      linecap: pick(['butt', 'round', 'square']),
      linejoin: pick(['miter', 'round', 'bevel']),
      miterlimit: pick([4, 1, 10, between(1, 5)]),
    };
  }

  const common = () => ({ name: pick(['', 'Name', '<x>']), visible: chance(0.9), locked: chance(0.1), opacity: share(), transform: transform() });

  function shape(gradients = [], type = pick(Object.keys(geometry))) {
    return SvgDoc.createElement(type, { ...geometry[type](), ...look(gradients), ...common() });
  }

  function element(gradients, depth = 0) {
    if (depth < 4 && chance(0.25)) return SvgDoc.createElement('group', { ...common(), children: list(0, 4, () => element(gradients, depth + 1)) });
    return shape(gradients);
  }

  function gradient() {
    const inBox = chance(0.5);
    const at = () => (inBox ? between(-1, 2) : place());
    const type = pick(['linear', 'radial']);
    const offsets = list(1, 4, random).sort((a, b) => a - b);
    return SvgDoc.createGradient(type, {
      units: inBox ? 'objectBoundingBox' : 'userSpaceOnUse',
      spread: pick(['pad', 'reflect', 'repeat']),
      transform: chance(0.6) ? [1, 0, 0, 1, 0, 0] : [between(-2, 2), between(-2, 2), between(-2, 2), between(-2, 2), at(), at()],
      stops: offsets.map((offset) => ({ offset, color: color(), opacity: share() })),
      ...(type === 'linear' ? { x1: at(), y1: at(), x2: at(), y2: at() } : { cx: at(), cy: at(), r: Math.abs(at()), fx: at(), fy: at() }),
    });
  }

  function document() {
    let doc = SvgDoc.create({ width: size(), height: size(), background: pick(['none', color()]) });
    ({ doc } = SvgDoc.setPage(doc, { viewBox: { x: place(), y: place(), width: size(), height: size() } }));
    for (const made of list(0, 3, gradient)) ({ doc } = SvgDoc.addGradient(doc, made));
    const ids = doc.gradients.map(({ id }) => id);
    return SvgDoc.add(doc, list(0, 8, () => element(ids))).doc;
  }

  return { random, chance, pick, list, place, size, pathData, transform, shape, element, document };
}

module.exports = { SEED, drawings };
