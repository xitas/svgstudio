'use strict';

// Changes a gradient: its kind, its stops on a bar, and its direction or center.
const GradientEditor = (() => {
  const { make, button } = Dom;
  const GRAB = { mouse: 9, pen: 12, touch: 22 }; // Around a stop.
  const PLACES = { angle: 'angle', gradientX: 'cx', gradientY: 'cy', gradientR: 'r' };

  const lookOf = ({ id, ...look }) => JSON.stringify(look);

  // onInput(gradient) gets every change, onEnd() is called after each. See
  // Field for the rest.
  function create({ label, onInput, onEnd, getBox, onHandles }) {
    let gradient = null;
    let index = 0; // Of the stop in use.
    let drag = null; // { pointer, stops, index, offset }

    // ===== Changing =====

    function change(next, chosen = index) {
      gradient = next;
      index = chosen;
      render(true);
      onInput(next);
    }
    const setStops = ({ stops, index: chosen }) => change({ ...gradient, stops }, chosen);
    const setStop = (properties) => change({ ...gradient, stops: gradient.stops.with(index, { ...gradient.stops[index], ...properties }) });

    function removeStop() {
      const { length } = gradient.stops;
      setStops(Gradients.removeStop(gradient.stops, index));
      if (gradient.stops.length === length) return;
      onEnd();
      stops[index].focus();
    }

    // ===== The bar =====

    const track = make('div', { class: 'gradient-track' });
    const bar = make('div', { class: 'gradient-bar', role: 'group', 'aria-label': `Stops of the ${label.toLowerCase()} gradient`, title: 'Click to add a stop' }, track);
    const stops = []; // Their nodes.

    function stopNode(at) {
      const node = make('div', { class: 'gradient-stop', role: 'slider', tabindex: '0', 'aria-valuemin': '0', 'aria-valuemax': '100' });
      node.addEventListener('focus', () => {
        if (index === at || drag) return;
        index = at;
        render();
      });
      node.addEventListener('keydown', (event) => {
        const { offset } = gradient.stops[at];
        const by = event.shiftKey ? 0.1 : 0.01;
        const next = { ArrowLeft: offset - by, ArrowDown: offset - by, ArrowRight: offset + by, ArrowUp: offset + by, Home: 0, End: 1 }[event.key];
        if (event.key === 'Delete' || event.key === 'Backspace') removeStop();
        else if (next === undefined) return;
        else {
          setStops(Gradients.moveStop(gradient.stops, at, next));
          stops[index].focus();
        }
        event.preventDefault();
        event.stopPropagation();
      });
      node.addEventListener('blur', () => drag || onEnd());
      return node;
    }

    const offsetAt = ({ clientX }) => {
      const { left, width } = track.getBoundingClientRect();
      return Math.max(0, Math.min(1, (clientX - left) / width));
    };

    bar.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      bar.setPointerCapture(event.pointerId);
      const at = offsetAt(event);
      const { width } = track.getBoundingClientRect();
      const reach = (GRAB[event.pointerType] ?? GRAB.mouse) / width;
      let best = -1;
      gradient.stops.forEach(({ offset }, i) => {
        const distance = Math.abs(offset - at);
        // Of two in the same place, the one in use can be pulled off the other.
        if (distance <= reach && (best < 0 || distance < Math.abs(gradient.stops[best].offset - at) || (i === index && distance === Math.abs(gradient.stops[best].offset - at)))) best = i;
      });
      drag = { pointer: event.pointerId };
      if (best < 0) setStops(Gradients.addStop(gradient.stops, at));
      else {
        index = best;
        render();
      }
      stops[index].focus();
      drag = { ...drag, stops: gradient.stops, index, by: gradient.stops[index].offset - at };
    });
    bar.addEventListener('pointermove', (event) => {
      if (drag?.pointer !== event.pointerId) return;
      const offset = Math.round((offsetAt(event) + drag.by) * 100) / 100;
      const next = Gradients.moveStop(drag.stops, drag.index, offset);
      if (next.stops[next.index].offset === gradient.stops[index].offset) return;
      setStops(next);
      stops[index].focus();
    });
    bar.addEventListener('lostpointercapture', () => {
      drag = null;
      onEnd();
    });

    // ===== The fields =====

    const field = (key, take, more = {}) => Field.create(key, { onInput: take, onEnd, ...more });
    const color = field('stopColor', (value, opacity = 1) => setStop({ color: value, ...(opacity < 1 && { opacity }) }), { paints: ['color'] });
    const opacity = field('stopOpacity', (value) => setStop({ opacity: value }));
    const offset = field('offset', (value) => setStops(Gradients.moveStop(gradient.stops, index, value)));
    const places = Object.entries(PLACES).map(([key, name]) => [name, field(key, (value) => change(Gradients.change(gradient, getBox(), name, value)))]);

    const kinds = Field.segmented(`Kind of ${label.toLowerCase()} gradient`, { linear: 'Linear', radial: 'Radial' }, (type) => {
      change(Gradients.withType(gradient, type));
      onEnd();
    });
    const remove = button('Delete stop', { class: 'button small' });
    remove.addEventListener('click', removeStop);
    const handles = button('Handles', { class: 'button small', 'aria-pressed': 'false', title: 'Drag the gradient on the shape' });
    handles.addEventListener('click', () => onHandles(handles.getAttribute('aria-pressed') !== 'true'));

    const node = make(
      'div',
      { class: 'gradient' },
      make('div', { class: 'gradient-head' }, kinds.node, ...(onHandles ? [handles] : [])),
      bar,
      make('div', { class: 'fields' }, color.node, offset.node, opacity.node),
      remove,
      make('div', { class: 'fields' }, ...places.map(([, one]) => one.node)),
    );

    // `isTyping` leaves the field that is being typed in as it is.
    function render(isTyping = false) {
      const { stops: list, type } = gradient;
      index = Math.min(index, list.length - 1);
      while (stops.length < list.length) stops.push(stopNode(stops.length));
      stops.length = list.length;
      Dom.sync(bar, [track, ...stops]);
      track.style.backgroundImage = Gradients.css({ type: 'linear', stops: list });
      list.forEach((stop, i) => {
        const one = stops[i];
        const percent = `${Math.round(stop.offset * 1000) / 10}%`;
        one.style.left = percent;
        one.style.backgroundColor = stop.color;
        one.classList.toggle('is-chosen', i === index);
        one.setAttribute('aria-label', `Stop ${i + 1} of ${list.length}`);
        one.setAttribute('aria-valuenow', String(Math.round(stop.offset * 100)));
        one.setAttribute('aria-valuetext', `${percent}, ${stop.color}`);
      });
      kinds.show(type);
      remove.disabled = list.length <= Gradients.MIN_STOPS;
      const show = (one, value) => {
        if (!isTyping || !one.node.contains(document.activeElement)) one.show(value);
      };
      show(color, list[index].color);
      show(opacity, list[index].opacity);
      show(offset, list[index].offset);
      const now = Gradients.read(gradient, getBox());
      for (const [name, one] of places) {
        one.node.hidden = !(name in now);
        if (name in now) show(one, now[name]);
      }
    }

    return {
      node,
      show(next) {
        // The answer to its own change, so what is being typed stays.
        const isOwn = gradient !== null && lookOf(next) === lookOf(gradient);
        gradient = next;
        render(isOwn);
      },
      showHandles: (isOn) => handles.setAttribute('aria-pressed', String(isOn)),
    };
  }

  return { create };
})();
