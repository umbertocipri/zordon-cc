// The left column of the window: the pages, the projects with what waits for the person in each, and the limits of the
// plans, always in sight. In a narrow window it opens over the page, and the bar on top keeps in sight, for each plan, the
// limit closest to its end.

import { $, el, fadeWhereItGoesOn } from './dom.mjs';
import { words, t, momentParams } from './words.mjs';
import { state, waitingIn } from './data.mjs';
import { rememberFocus, restoreFocus } from './drafts.mjs';
import { askLimits } from './limits.mjs';
import { meter } from './bars.mjs';

const MINUTE = 60000;

// Puts in a part what it holds now, and leaves it alone when that is what it holds already: this column is drawn again
// each minute, and a click or the focus on something that did not change must not be lost.
function fill(part, ...children) {
  const next = part.cloneNode(false);
  next.append(...children.flat(Infinity).filter(Boolean));
  if (next.isEqualNode(part)) return;
  const focus = part.contains(document.activeElement) ? rememberFocus() : null;
  part.replaceChildren(...next.childNodes);
  restoreFocus(focus);
}

// ---------- the pages and the projects ----------

// What waits in a project, by kind, in words: they are read with the mouse on the number, and by a screen reader.
const WAITS = [['waiting', 'waits.tasks'], ['review', 'waits.reviews'], ['plan', 'waits.plans'], ['restart', 'waits.restarts']];
function waits(p) {
  const all = waitingIn(p);
  if (!all.length) return null;
  const said = words.list(WAITS.map(([kind, code]) => [all.filter((v) => v.kind === kind).length, code])
    .filter(([count]) => count).map(([count, code]) => t(code, { count })));
  return [el('span', { class: 'waits', 'aria-hidden': 'true', title: said }, String(all.length)), el('span', { class: 'sr-only' }, ', ' + said)];
}

export function drawPages(route) {
  const link = (id, base, name, ...more) => el('li', {}, el('a', { id: 'side-' + id, href: base, 'aria-current': route.base === base ? 'page' : null }, el('span', {}, name), more));
  $('#side').setAttribute('aria-label', t('window.pages'));
  $('#menu').setAttribute('aria-label', t('window.menu'));
  fill($('#pages'), link('today', '#/today', t('view.today')), link('goals', '#/goals', t('view.goals')));
  fill($('#projects-title'), t('window.projects'));
  fill($('#projects'), state.projects.map((p) => link('p-' + p.id, '#/p/' + p.id, p.name, waits(p))));
  $('#projects-title').hidden = $('#projects').hidden = !state.projects.length;
  fill($('#last'), link('settings', '#/settings', t('view.settings')));
}
// The projects scroll by themselves when they are many: the one on screen is brought in, clear of the fade at the end.
export function showProject() {
  const list = $('#projects'), at = list.querySelector('[aria-current]');
  if (at && (at.offsetTop < list.scrollTop || at.offsetTop + at.offsetHeight > list.scrollTop + list.clientHeight - 30)) {
    list.scrollTop = at.offsetTop - list.clientHeight / 2;
  }
}
fadeWhereItGoesOn($('#projects'));

// ---------- the limits ----------

// Whether there are limits to show and to ask for: not before the guide of the first start is done, which says how they are
// read and lets the person refuse it.
export const limitsShown = () => Boolean(state?.limits && !state.settings.guide);
// The answer holds every plan as it is now, and only this column is drawn again: nobody is disturbed while typing.
export function limitsRead({ plans }) {
  state.limits = plans.length ? { plans } : null;
  drawLimits();
}

// A limit as it is at this moment. The window stays open for hours, so what depends on the clock is worked out here each
// time from the times the server gives: a window that is over says so, and its old number no longer counts.
function asOfNow({ pct, resets }) {
  const restarted = resets <= Date.now(), used = restarted ? 0 : Math.min(100, pct);
  return { restarted, used, level: used >= 100 ? 'full' : used >= 80 ? 'near' : null };
}
const FRESH = 15 * MINUTE; // a reading older than this says its time: an hour ago no longer tells how things are now
const moment = (time) => ({ code: 'time.at', params: momentParams(time) });
const toTheMinute = (time) => Math.round(time / MINUTE) * MINUTE; // 00:49:59 reads as 00:50, as the server writes it

function limitRow(plan, limit) {
  const { restarted, used, level } = asOfNow(limit), resets = toTheMinute(limit.resets);
  const facts = { plan: plan.name, window: limit.window, pct: limit.pct, read: moment(plan.at), when: moment(resets) };
  return el('div', { class: ['limit', level].filter(Boolean).join(' '), title: t(restarted ? 'limits.detailRestarted' : 'limits.detail', facts) },
    el('p', {}, limit.window, ' ', el('small', {}, restarted ? t('limits.restarted', { pct: limit.pct })
      : t(level === 'full' ? 'limits.full' : 'limits.restarts', momentParams(resets)))),
    el('b', {}, used + '%'), meter(used));
}
// A plan without numbers says what the person can do to see them. Riprova is there only when the Mac refused the reading:
// in every other case Zordon tries again by itself.
const planBlock = (plan) => el('div', { class: 'plan' },
  el('h2', {}, plan.name, plan.limits.length > 0 && Date.now() - plan.at > FRESH && el('small', {}, t('limits.polled', { when: moment(plan.at) }))),
  plan.limits.length ? plan.limits.map((x) => limitRow(plan, x))
    : [el('p', {}, t('limits.unread', { reason: plan.name === 'Codex' ? 'codex' : plan.reason })),
      plan.reason === 'blocked' && el('button', { class: 'link', id: 'limits-retry', onclick: () => askLimits({ retry: true }) }, t('limits.retry'))]);
const nearest = (plan) => {
  const limit = plan.limits.reduce((a, b) => (asOfNow(b).used > asOfNow(a).used ? b : a)), { used, level } = asOfNow(limit);
  return el('span', { class: ['limit', level].filter(Boolean).join(' ') }, plan.name, ' ', meter(used, 7), el('b', {}, used + '%'));
};

export function drawLimits() {
  const plans = limitsShown() ? state.limits.plans : [], read = plans.filter((p) => p.limits.length);
  $('#limits').setAttribute('aria-label', t('limits.title'));
  fill($('#limits'), plans.map(planBlock));
  $('#limits').hidden = !plans.length;
  fill($('#nearest'), read.length > 0 && el('span', { class: 'sr-only' }, t('window.limits') + ': '), read.map(nearest));
  $('#nearest').hidden = !read.length;
}

// While the window is in sight, each minute what is written is worked out again and the limits are asked for again: by
// the page, not by its loads, since it stays open. Out of sight it asks nothing, and back in sight it asks at once, also
// when a field being typed in holds the load of the data (see start in load.mjs).
function eachMinute() {
  if (document.hidden || !state) return;
  drawLimits();
  askLimits({ again: true });
}
export function keepLimitsFresh() {
  setInterval(eachMinute, MINUTE);
  document.addEventListener('visibilitychange', eachMinute);
}
