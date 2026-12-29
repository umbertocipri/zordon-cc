// The small helpers of what is drawn. Every file of the page can use them.

import { shared } from './shared.mjs';
import { TEXT_FIELD, noteSent, sendsWhenLeft } from './drafts.mjs';

export const $ = (sel) => document.querySelector(sel);
// Small DOM helper: el('p', {class: 'x'}, 'text', child). Text always goes in as text, never as HTML.
// Children may be nested arrays; null and false are skipped, so `cond && el(...)` works (keep conditions boolean).
export function el(tag, attrs = {}, ...children) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    // A `change` the browser sends while draw replaces the field is dropped: draw judges what the field held (see draw).
    // The field has sent what it holds, unless its handler says that it did not (false), as a date still being typed.
    if (k === 'onchange') n.addEventListener('change', (e) => { if (!shared.replacing && v(e) !== false) noteSent(e.target); });
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  if (attrs.onchange && n.matches(TEXT_FIELD)) sendsWhenLeft(n);
  n.append(...children.flat(Infinity).filter((c) => c != null && c !== false));
  return n;
}

// The small signs beside a word, drawn with a line in the colour of the text.
const ICONS = { out: 'M6.5 3H3v10h10V9.5M9.5 3H13v3.5M13 3 7.5 8.5', copy: 'M5.5 5.5V3H13v7.5h-2.5M3 5.5h7.5V13H3z', fold: 'M6 3.5 10.5 8 6 12.5',
  plus: 'M8 3v10M3 8h10', cross: 'M4 4l8 8M12 4l-8 8' };
export function icon(name) {
  const [svg, path] = ['svg', 'path'].map((tag) => document.createElementNS('http://www.w3.org/2000/svg', tag));
  for (const [k, v] of Object.entries({ viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.6', 'stroke-linecap': 'round',
    'stroke-linejoin': 'round', 'aria-hidden': 'true', class: 'icon ' + name })) svg.setAttribute(k, v);
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

// A box as high as what it holds, with its border when it has one. The text is measured without the space under it, which is
// then added: Safari does not count it under a hint, and one of two lines was cut.
export function fitHeight(box) {
  Object.assign(box.style, { height: 'auto', minHeight: '0', paddingBottom: '0' });
  const high = box.scrollHeight;
  Object.assign(box.style, { minHeight: '', paddingBottom: '' });
  box.style.height = high + parseFloat(getComputedStyle(box).paddingBottom) + box.offsetHeight - box.clientHeight + 'px';
}

// A box that scrolls says it goes on with a fade at its end (class goes-on), until its end is reached.
export function fadeWhereItGoesOn(box) {
  const mark = () => box.classList.toggle('goes-on', box.scrollTop + box.clientHeight < box.scrollHeight - 4);
  box.addEventListener('scroll', mark, { passive: true });
  box.addEventListener('input', mark); // a text that grows as it is typed
  new ResizeObserver(mark).observe(box);
  new MutationObserver(mark).observe(box, { childList: true });
}

// What the user has expanded (prompts, consumption, archives), kept open across refreshes.
export const expanded = new Set();
