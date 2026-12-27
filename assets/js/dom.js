'use strict';

// Small helpers for the page.
const Dom = (() => {
  const SVG = 'http://www.w3.org/2000/svg';
  const XML = 'http://www.w3.org/XML/1998/namespace';
  const FLASH_MS = 1500;
  const TOAST_MS = 2500;

  const $ = (id) => document.getElementById(id);

  function setAll(node, attributes) {
    for (const [name, value] of Object.entries(attributes)) {
      if (value === true) node.setAttribute(name, '');
      else if (value !== false && value !== null) node.setAttribute(name, value);
    }
    return node;
  }

  // An HTML element. Children are elements or texts, never markup.
  function make(name, attributes = {}, ...children) {
    const node = setAll(document.createElement(name), attributes);
    node.append(...children);
    return node;
  }

  const button = (text, attributes = {}) => make('button', { type: 'button', class: 'button', ...attributes }, text);

  // An SVG element.
  function svg(name, attributes = {}, ...children) {
    const node = document.createElementNS(SVG, name);
    for (const [key, value] of Object.entries(attributes)) {
      if (key === 'xml:space') node.setAttributeNS(XML, key, value);
      else if (key !== 'xmlns') node.setAttribute(key, value);
    }
    node.append(...children);
    return node;
  }

  // Makes `nodes` the children of a parent, touching only what differs, so that
  // the others keep their focus and scroll position.
  function sync(parent, nodes) {
    const kept = new Set(nodes);
    let at = parent.firstChild;
    // First out with an old node, or all that follow it would have to move.
    const skipOld = () => {
      while (at && !kept.has(at)) {
        const next = at.nextSibling;
        at.remove();
        at = next;
      }
    };
    for (const node of nodes) {
      skipOld();
      if (node === at) at = at.nextSibling;
      else parent.insertBefore(node, at);
    }
    skipOld();
  }

  // Read out by screen readers. The same text twice needs a change between.
  function announce(text) {
    const region = $('announce');
    region.textContent = region.textContent === text ? `${text}\u00a0` : text;
  }

  // Shows on a button what it did, for a moment.
  function flash(node, said) {
    announce(said);
    node.dataset.label ??= node.textContent;
    node.textContent = said;
    clearTimeout(Number(node.dataset.timer));
    node.dataset.timer = setTimeout(() => {
      node.textContent = node.dataset.label;
    }, FLASH_MS);
  }

  // The same for something without a button that is in view.
  function toast(said) {
    announce(said);
    const node = $('toast');
    node.textContent = said;
    node.hidden = false;
    clearTimeout(Number(node.dataset.timer));
    node.dataset.timer = setTimeout(() => (node.hidden = true), TOAST_MS);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Not available on this page or in this browser; the old way may work.
    }
    const focused = document.activeElement;
    const box = make('textarea', { class: 'sr-only' });
    box.value = text;
    // The rest of the page can't be focused while a dialog is open.
    (document.querySelector('dialog[open]') ?? document.body).append(box);
    box.select();
    const copied = document.execCommand('copy');
    box.remove();
    focused?.focus();
    return copied;
  }

  // The content is a text or a blob.
  function download(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    make('a', { href: url, download: name }).click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000); // Some browsers read it late.
  }

  const sizeText = (bytes) => {
    if (bytes < 1000) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
    return bytes < 1e6 ? `${(bytes / 1000).toFixed(1)} KB` : `${(bytes / 1e6).toFixed(1)} MB`;
  };
  const bytesOf = (text) => new TextEncoder().encode(text).length;

  const isTyping = (node) => node instanceof HTMLElement && node.matches('input:not([type="color"], [type="checkbox"], [type="radio"]), textarea');

  return { $, make, button, svg, sync, announce, flash, toast, copy, download, sizeText, bytesOf, isTyping };
})();
