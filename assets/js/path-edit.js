'use strict';

// Paths as points that can be moved. Pure. A path is a list of parts, each
// { closed, nodes }, and a node is { x, y, in, out }, where `in` and `out` are
// the ends of its curve handles, as [x, y], or null for a straight side.
// Commands take parts and return new ones. A place is [part, node].
const PathEdit = (() => {
  const { tidy } = Moves;
  const STRAIGHT = 0.02; // How far, in radians, handles in one line may be off.

  const distance = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
  const node = (x, y, before = null, after = null) => ({ x, y, in: before, out: after });

  // ===== From path data and back =====

  // Every curve becomes a cubic one, also arcs.
  function read(commands) {
    return SvgGeom.trace(commands).map(({ closed, segments }) => {
      const nodes = [node(segments[0][0], segments[0][1])];
      for (const [x0, y0, ...rest] of segments) {
        const [x, y] = rest.slice(-2);
        const next = node(x, y);
        if (rest.length === 6) {
          // A handle on its own point is none.
          if (distance(x0, y0, rest[0], rest[1]) > 1e-9) nodes.at(-1).out = rest.slice(0, 2);
          if (distance(x, y, rest[2], rest[3]) > 1e-9) next.in = rest.slice(2, 4);
        }
        nodes.push(next);
      }
      const [first, last] = [nodes[0], nodes.at(-1)];
      if (closed && nodes.length > 1 && distance(first.x, first.y, last.x, last.y) < 1e-9) {
        nodes.pop();
        first.in = last.in;
      }
      return { closed, nodes };
    });
  }

  function command(from, to) {
    if (!from.out && !to.in) return ['L', to.x, to.y];
    return ['C', ...(from.out ?? [from.x, from.y]), ...(to.in ?? [to.x, to.y]), to.x, to.y];
  }

  function write(parts) {
    return parts.flatMap(({ closed, nodes }) => {
      const commands = [['M', nodes[0].x, nodes[0].y]];
      for (let i = 1; i < nodes.length; i++) commands.push(command(nodes[i - 1], nodes[i]));
      if (closed) {
        const last = command(nodes.at(-1), nodes[0]);
        if (last[0] === 'C') commands.push(last);
        commands.push(['Z']);
      }
      return commands.map(([letter, ...n]) => [letter, ...n.map(tidy)]);
    });
  }

  // ===== Changing points =====

  const withPart = (parts, index, change) => parts.map((part, i) => (i === index ? { ...part, ...change(part) } : part));
  const withNode = (parts, [p, n], change) => withPart(parts, p, ({ nodes }) => ({ nodes: nodes.map((one, i) => (i === n ? { ...one, ...change(one) } : one)) }));
  const nodeAt = (parts, [p, n]) => parts[p]?.nodes[n] ?? null;

  // Moves a point with its handles.
  function movePoint(parts, place, x, y) {
    return withNode(parts, place, (one) => {
      const by = (handle) => handle && [handle[0] + x - one.x, handle[1] + y - one.y];
      return { x, y, in: by(one.in), out: by(one.out) };
    });
  }

  // Whether the curve goes through the point without a corner.
  function isSmooth({ x, y, in: before, out: after }) {
    if (!before || !after) return false;
    const turn = Math.atan2(y - before[1], x - before[0]) - Math.atan2(after[1] - y, after[0] - x);
    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) < STRAIGHT;
  }

  // Moves the handle on one side, 'in' or 'out'. At a smooth point the other one
  // stays opposite, as long as it was. `isEven` gives it the same length.
  function moveHandle(parts, place, side, x, y, { isKeptSmooth = isSmooth(nodeAt(parts, place)), isEven = false } = {}) {
    const other = side === 'in' ? 'out' : 'in';
    return withNode(parts, place, (one) => {
      const change = { [side]: [x, y] };
      const length = distance(one.x, one.y, x, y);
      if ((isKeptSmooth && one[other]) || isEven) {
        const factor = isEven ? 1 : length && distance(one.x, one.y, ...one[other]) / length;
        if (length) change[other] = [one.x - (x - one.x) * factor, one.y - (y - one.y) * factor];
      }
      return change;
    });
  }

  function neighbors({ closed, nodes }, index) {
    const at = (i) => (closed ? nodes[(i + nodes.length) % nodes.length] : nodes[i]) ?? null;
    return [at(index - 1), at(index + 1)];
  }

  // Makes a corner of a smooth point, without handles, and the other way
  // around, with handles along the line between its neighbors.
  function toggleSmooth(parts, place) {
    const one = nodeAt(parts, place);
    if (isSmooth(one)) return withNode(parts, place, () => ({ in: null, out: null }));
    const [before, after] = neighbors(parts[place[0]], place[1]);
    const [from, to] = [before ?? one, after ?? one];
    const length = distance(from.x, from.y, to.x, to.y);
    if (!length) return parts;
    const [dx, dy] = [(to.x - from.x) / length, (to.y - from.y) / length];
    const handle = (neighbor, sign) => {
      if (!neighbor) return null;
      const reach = (sign * distance(one.x, one.y, neighbor.x, neighbor.y)) / 3;
      return reach ? [one.x + dx * reach, one.y + dy * reach] : null;
    };
    return withNode(parts, place, () => ({ in: handle(before, -1), out: handle(after, 1) }));
  }

  // Without the point. A part needs two, so its last ones go together; without
  // any part the list is empty.
  function removePoint(parts, [p, n]) {
    return withPart(parts, p, ({ nodes }) => ({ nodes: nodes.toSpliced(n, 1) })).filter(({ nodes }) => nodes.length > 1);
  }

  // ===== Points on the outline =====

  const mix = ([x1, y1], [x2, y2], t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t];

  function controls(from, to) {
    return [[from.x, from.y], from.out ?? [from.x, from.y], to.in ?? [to.x, to.y], [to.x, to.y]];
  }

  function pointOn([a, b, c, d], t) {
    const [ab, bc, cd] = [mix(a, b, t), mix(b, c, t), mix(c, d, t)];
    return mix(mix(ab, bc, t), mix(bc, cd, t), t);
  }

  const segmentsOf = ({ closed, nodes }) => nodes.slice(0, closed ? nodes.length : -1).map((from, i) => [from, nodes[(i + 1) % nodes.length]]);

  // The place on the outline that is closest to a point: { part, segment, t, x, y,
  // distance }, or null.
  function nearest(parts, x, y) {
    let best = null;
    parts.forEach((one, part) => {
      segmentsOf(one).forEach(([from, to], segment) => {
        const curve = controls(from, to);
        const isLine = !from.out && !to.in;
        const measure = (t) => {
          const [px, py] = isLine ? mix(curve[0], curve[3], t) : pointOn(curve, t);
          return { part, segment, t, x: px, y: py, distance: distance(px, py, x, y) };
        };
        const consider = (t) => {
          const found = measure(t);
          if (!best || found.distance < best.distance) best = found;
        };
        if (isLine) {
          const [dx, dy] = [to.x - from.x, to.y - from.y];
          const length = dx * dx + dy * dy;
          consider(length ? Math.max(0, Math.min(1, ((x - from.x) * dx + (y - from.y) * dy) / length)) : 0);
          return;
        }
        // First roughly, and then closer around the best.
        let [low, high] = [0, 1];
        for (let round = 0; round < 5; round++) {
          const step = (high - low) / 16;
          let closest = null;
          for (let i = 0; i <= 16; i++) {
            const found = measure(low + i * step);
            if (!closest || found.distance < closest.distance) closest = found;
          }
          [low, high] = [Math.max(0, closest.t - step), Math.min(1, closest.t + step)];
        }
        consider((low + high) / 2);
      });
    });
    return best;
  }

  // Adds a point on the outline, which keeps its shape. Returns { parts, place }.
  function addPoint(parts, { part, segment, t }) {
    const { nodes } = parts[part];
    const next = (segment + 1) % nodes.length;
    const [from, to] = [nodes[segment], nodes[next]];
    const [a, b, c, d] = controls(from, to);
    const isLine = !from.out && !to.in;
    let added = node(...mix(a, d, t));
    let [fromOut, toIn] = [null, null];
    if (!isLine) {
      const [ab, bc, cd] = [mix(a, b, t), mix(b, c, t), mix(c, d, t)];
      const [abc, bcd] = [mix(ab, bc, t), mix(bc, cd, t)];
      added = node(...mix(abc, bcd, t), abc, bcd);
      [fromOut, toIn] = [ab, cd];
    }
    let changed = withNode(parts, [part, segment], () => ({ out: fromOut }));
    changed = withNode(changed, [part, next], () => ({ in: toIn }));
    changed = withPart(changed, part, (one) => ({ nodes: one.nodes.toSpliced(segment + 1, 0, added) }));
    return { parts: changed, place: [part, segment + 1] };
  }

  return { node, read, write, nodeAt, movePoint, moveHandle, isSmooth, toggleSmooth, removePoint, nearest, addPoint };
})();
