// The slanted piece, the sign the window uses for a task: the light before its name, in the colour of its status, and,
// larger, each piece of the bar of a goal or a milestone. A limit is the same bar in one piece.

import { $, el } from './dom.mjs';
import { t } from './words.mjs';
import { numbered } from './registers.mjs';

export const light = (status) => el('i', { class: 'light', style: '--c: var(--' + status + ')' });

const holder = (height, attrs, ...pieces) => el('div', { ...attrs, class: 'bar', style: `--high: ${height}px` }, pieces);
const filled = (pct) => el('i', { class: 'filled', style: `--done: ${pct}%` });
// How much of a limit is used. Its number stands beside it, so the bar is for the eyes alone.
export const meter = (pct, height = 9) => holder(height, { 'aria-hidden': 'true' }, filled(pct));

// The bar of a goal or a milestone: a piece per task, first the done ones, from the oldest, then the empty ones of what
// is missing; with no task, one empty piece. `room` is the least width in pixels the bar has where it stands: with
// pieces too narrow there to be told apart, the bar is one, filled as far as the work has come. With the mouse on a piece
// its task is named. The large bar gives `label`, its count in words, and `open`, what a click on a piece does with its
// task; a small one stands inside the button of its own goal, whose words say the count: it is for the eyes alone. A piece bears
// its task's `ref`, for the page that marks it.
export function bar(tasks, { height, room, label, open }) {
  const done = tasks.filter((x) => x.status === 'done').sort((a, b) => (a.last || '').localeCompare(b.last || ''));
  const attrs = open ? { role: 'group', 'aria-label': label } : { 'aria-hidden': 'true' };
  if (!tasks.length) return holder(height, attrs, el('i'));
  if (room / tasks.length < height * 0.6) return holder(height, attrs, filled((done.length / tasks.length) * 100));
  return holder(height, attrs, [...done, ...tasks.filter((x) => x.status !== 'done')].map((x) => {
    const piece = el('i', { class: x.status === 'done' ? 'done' : null });
    return withTip(open ? el('button', { 'aria-label': `${numbered(x)}, ${t('status.' + x.status)}`, 'data-ref': x.ref, onclick: () => open(x) }, piece) : piece, numbered(x));
  }));
}

// The name of what is under the mouse, above it, after a moment; from one piece to the next the name changes at once.
let waiting = null, cooling = null, warm = false;
export function withTip(node, name) {
  const show = () => {
    const tip = $('#tip'), at = node.getBoundingClientRect();
    if (!node.isConnected) return;
    tip.textContent = name;
    tip.style.left = Math.max(8, Math.min(at.left, innerWidth - tip.offsetWidth - 8)) + 'px';
    tip.style.top = Math.max(4, at.top - tip.offsetHeight - 4) + 'px';
    tip.classList.add('visible');
    warm = true;
  };
  node.addEventListener('pointerenter', () => { clearTimeout(cooling); if (warm) show(); else waiting = setTimeout(show, 250); });
  node.addEventListener('pointerleave', () => {
    clearTimeout(waiting);
    $('#tip').classList.remove('visible');
    cooling = setTimeout(() => { warm = false; }, 400);
  });
  return node;
}
