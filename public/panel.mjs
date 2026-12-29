// The panel on the right of the window: what is chosen in the page, drawn in the same way whatever page chose it, with the
// only main button of the window. In a narrow window it slides over the page when something is chosen.

import { $, el, icon, fadeWhereItGoesOn } from './dom.mjs';
import { t } from './words.mjs';
import { readRoute, opensVSCode, onMac } from './data.mjs';
import { post, notify, safely, copyText } from './requests.mjs';
import { composing } from './drafts.mjs';
import { draw } from './draw.mjs';
import { load } from './load.mjs';
import { undrawn } from './fields.mjs';

// ---------- what is chosen ----------

// A thing chosen is { kind, key }. A task and a row of the bugs or the proposals are named in the address, as the links and
// the notifications name them. Anything else, a review for instance, has no name there: it is kept beside the address, in
// the entry of the browser's history, so that a redraw finds it again, and so do Back and Forward. What a page chooses by
// itself is written nowhere: it stays chosen, whatever is redrawn, until the person chooses, changes page, or it is gone.
const PARAMS = { task: 't', row: 'r' };
const asked = (route) => (route.task ? { kind: 'task', key: route.task } : route.row ? { kind: 'row', key: route.row } : history.state?.chosen ?? null);
const same = (a, b) => a?.kind === b?.kind && a?.key === b?.key;
let own = null;    // what the page chose by itself: { base, kind, key }
let chosen = null; // what the panel shows, as last drawn
let drawnBase = null; // the page it was drawn beside
let overScreen = false; // whether a screen stands in place of the page
export const isChosen = (kind, key) => same(chosen, { kind, key });

const tight = matchMedia('(max-width: 1099px)');
const isOpen = () => document.body.classList.contains('panel-open');
const inSight = () => !tight.matches || isOpen() || document.body.classList.contains('panel-under');

// `base`: the page it is chosen in, another one than the page on screen for what leads there. `passing`: the arrows pass
// over it on their way, and leave no step behind for Back. `opened`: nothing was chosen on this page before, so closing
// the panel goes back to where it was. Over a screen that covers the page, what the address names waits under it: it is not a
// choice made there, and it stays in the address.
export function choose(kind, key, { base, passing = false } = {}) {
  const route = readRoute(), param = PARAMS[kind], stays = !base || base === route.base;
  if (stays && same(chosen, { kind, key }) && inSight()) return;
  const before = overScreen && !history.state?.overScreen ? null : asked(route), entry = { opened: passing && before ? Boolean(history.state?.opened) : stays && !before, ...(!param && { chosen: { kind, key }, overScreen }) };
  history[passing && before ? 'replaceState' : 'pushState'](entry, '', overScreen && stays && !param ? location.href : (base ?? route.base) + (param ? `?${param}=${encodeURIComponent(key)}` : ''));
  draw();
}

// What the page on screen chooses by itself, when who leads there knows it: the goal just added from the guide. Written
// nowhere, as every choice of a page: in a narrow window the panel stays shut.
export function pageChooses(kind, key) { own = { base: readRoute().base, kind, key }; draw(); }

// An entry of the page that shows in the panel what it stands for; `node` is a button with an id. With the mouse it is
// chosen as it is pressed, as in the lists of a computer. It takes the focus by itself, which Safari does not give to a
// button, and keeps it: the page is drawn again before the browser would move the focus.
export function choosing(node, kind, key) {
  node.dataset.choice = kind + ' ' + key;
  node.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button) return;
    node.focus({ preventScroll: true });
    choose(kind, key);
  });
  node.addEventListener('mousedown', (e) => e.preventDefault());
  node.addEventListener('click', () => choose(kind, key));
  return node;
}

// ---------- work started from the page ----------

// Starts a conversation in VS Code: every button that starts one comes here. `refused` runs when the server does not start
// it; `reload`: the start can make a task, and the page is read again. On a Mac `message` says it is open. Elsewhere the
// server waits for VS Code, five seconds and more when it was closed, and until then the page says that it is opening it; then
// the server says whether VS Code was started, and gives the prompt. Started, the panel shows it, for when the conversation does
// not appear: a page behind another window cannot copy it by itself. Not started, or with no VS Code there, it is copied,
// and when the browser refuses to, so long after the click, the panel shows it. The answer takes seconds: the prompt is of
// what it was started from, and shows there alone. Once seen, it goes when something else is chosen, the page changes or the
// panel is closed; until then it waits. There is one place for it, the last start's: the answer to a start takes away the
// prompt of the one before, whatever that was started from, and a refusal does not.
const STARTING = 20000; // longer than the server ever waits: the answer takes the place of what the page says meanwhile
let handed = null; // the prompt to copy by hand, { of, prompt, title, seen }
export const startWork = (body, message, { refused, reload = false } = {}) => safely(async () => {
  const of = nameOf(chosen), offered = opensVSCode();
  const hand = (prompt, title) => {
    handed = { of, prompt, title };
    if (of === nameOf(chosen)) $('#panel-body').scrollTop = 0; // it stands over the rest
    draw();
  };
  if (offered && !onMac()) notify(t('notice.vscodeStarting'), null, STARTING);
  let answer;
  try { answer = await post('/api/resume', body); } catch (e) { refused?.(); throw e; }
  if (handed) { handed = null; draw(); }
  if (reload) await load();
  const { prompt, started } = answer;
  if (started === undefined) return notify(message);
  if (started) {
    if (prompt) hand(prompt, 'pane.handedOpening');
    return notify(t('notice.vscodeOpening'));
  }
  try {
    await navigator.clipboard.writeText(prompt);
    notify(t(offered ? 'notice.notOpenedCopied' : 'notice.promptCopied'));
  } catch {
    hand(prompt, offered ? 'pane.handedOpening' : 'pane.handed');
    if (offered) notify(t('notice.notOpened'));
  }
});
const handedPart = () => el('section', { class: 'handed' }, el('h3', {}, t(handed.title)), el('p', { class: 'whole' }, handed.prompt),
  el('button', { class: 'link', id: 'handed-copy', onclick: copyText(handed.prompt, t('notice.promptCopied')) }, t('pane.copy')));

// ---------- pressed twice ----------

// Pressed twice in a hurry, by habit or because nothing seems to happen, the main button works once: the same work started
// two times is two conversations, and once the first has started the button is already that of the next prompt. So for a
// second it does nothing more, unless the person does something else in between; and on each thing it does nothing more until
// its work there is over, whatever was started on another meanwhile.
// A command of the panel that goes once pressed with Enter, as "Discard", leaves the focus on the page, where Enter presses
// the main button: from when it goes, that too waits.
const TWICE = 1000;
let still = 0;             // until when the main button does nothing
let pressed = null;        // the command Enter has just pressed, by its id
const working = new Set(); // the things its work is not over on
const nameOf = (what) => what && what.kind + ' ' + what.key;
for (const type of ['pointerdown', 'keydown', 'input']) document.addEventListener(type, (e) => { if (e.key !== 'Enter' && !e.target.closest?.('#go')) { still = 0; pressed = null; } }, true);
const once = (run) => async (e) => {
  const what = nameOf(chosen);
  if (performance.now() < still || working.has(what)) return;
  still = performance.now() + TWICE;
  working.add(what);
  try { await run(e); } finally { working.delete(what); }
};

// ---------- the drawing ----------

// The entries the arrows go through; what stands at the foot of a page is not of every day, and is reached with Tab, as are the
// goals under the name of a project, beside it what Zordon wrote, and under a list the way to one kept elsewhere.
const entriesOf = () => [...$('#view').querySelectorAll('[data-choice]')].filter((n) => !n.closest('.foot, .leads, .elsewhere, .who small'));

// `panels`: what draws each kind, given its key: { state, name, where, body, act, note, is }, or null once the thing is gone.
// act: { label, icon, hint, run, id, off }, what the main button does; note: a line in its place when there is nothing to press.
// `first`: what the page on screen chooses by itself, { kind, key } or null; with a screen in place of the page
// (`route.blocked`), what stands beside that screen, while the address keeps what it names. `heeds`: whether what the person
// chose counts.
export function drawPanel(route, { panels, first, heeds = !route.blocked }) {
  $('#panel').setAttribute('aria-label', t('window.chosen'));
  $('#panel-close').setAttribute('aria-label', t('panel.close'));
  const shows = (what) => { try { return (what && panels[what.kind]?.(what.key)) || null; } catch (e) { const [name, body] = undrawn(e, 'h2'); return { state: [], name, body }; } };
  overScreen = Boolean(route.blocked);
  let what = heeds ? asked(route) : null, view = shows(what);
  if (what && !view && !route.blocked) history.replaceState(null, '', route.base); // it is gone: the address lets it go too
  const byPerson = Boolean(view), base = route.base + (route.blocked ? ' blocked' : '');
  if (view) own = null; // the person has chosen: the page chooses again once that is let go
  else {
    view = own?.base === base ? shows(own) : null;
    if (!view) { what = first(route); own = what && { base, ...what }; view = shows(own); }
    what = own;
  }
  if (drawnBase !== route.base && handed?.seen) handed = null;
  drawnBase = route.base;
  const body = $('#panel-body'), scrolled = same(what, chosen) ? body.scrollTop : 0;
  chosen = view && { kind: what.kind, key: what.key };
  if (view && handed?.of === nameOf(chosen)) handed.seen = true;
  else if (handed?.seen) handed = null;
  $('#panel').dataset.of = nameOf(chosen) ?? ''; // whose its buttons are: the focus never goes from one to its like on another thing (see drafts.mjs)
  const act = view?.act;
  $('#panel-head').replaceChildren(...(view ? [el('p', { class: 'state' }, view.state), view.name, view.where && el('p', { class: 'where' }, view.where)].filter(Boolean) : []));
  body.replaceChildren(...[handed?.seen && handedPart(), view?.body].flat(Infinity).filter(Boolean));
  body.scrollTop = scrolled;
  if (pressed && !document.getElementById(pressed)) { pressed = null; still = performance.now() + TWICE; }
  $('#panel-foot').replaceChildren(...[act && el('button', { class: 'go', id: 'go', disabled: act.off && '', onclick: once(act.run) }, act.label, act.icon && icon(act.icon)),
    act && el('small', {}, act.hint ?? t('pane.enter')), view?.note && el('small', {}, view.note)].filter(Boolean));
  // `is`: what stands for it on the page, when it is another thing: the entry of a task that a bug has become.
  const marks = chosen && [chosen, view.is].filter(Boolean).map(nameOf);
  for (const n of document.querySelectorAll('[data-choice]')) {
    const on = Boolean(marks?.includes(n.dataset.choice));
    n.classList.toggle('on', on);
    n.toggleAttribute('aria-current', on);
  }
  // Where a page has nothing to choose, the panel holds what there is to do: in a narrow window it stands under the page.
  document.body.classList.toggle('panel-open', byPerson);
  document.body.classList.toggle('panel-under', Boolean(view) && !byPerson && !entriesOf().length);
}
fadeWhereItGoesOn($('#panel-body'));

// ---------- closing it, and the keyboard ----------

// Closed, what was chosen is let go. Opened from the page, it goes back in the history, so that Back and ✕ agree.
function closePanel() {
  const at = document.activeElement, entry = document.querySelector('[data-choice].on');
  if (handed?.seen) handed = null;
  if ($('#panel').contains(at)) { if (entry) entry.focus(); else at.blur(); } // a text being typed in it is saved, as it is left
  if (history.state?.opened) history.back();
  else { history.replaceState(null, '', overScreen ? location.href : readRoute().base); draw(); }
}
$('#panel-close').addEventListener('click', closePanel);
document.addEventListener('pointerdown', (e) => { if (tight.matches && isOpen() && e.target.closest('.main') && !e.target.closest('[data-choice]')) closePanel(); });

// Enter presses the main button, when the key was pressed on the page or on the entry already chosen. On another entry it
// chooses it, as a click does, and nothing else, also when that entry is marked because it stands for what is chosen. On a
// field, a link or another button it keeps its own job. Held down it counts once, or the entry it has just chosen would
// start; and the browser would press a button again at every repeat, the main one too. The Enter that confirms the text of an
// input method is not for the page (B47). In a narrow window with the panel closed it opens the panel first: nothing starts
// unseen.
const BUSY = 'a, button, input, select, textarea, summary, [contenteditable]';
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented) return;
  if (e.key === 'Escape' && tight.matches && isOpen()) { e.preventDefault(); closePanel(); }
  const at = document.activeElement;
  if (e.key === 'Enter' && e.repeat && at?.closest('a, button')) e.preventDefault();
  if (e.key !== 'Enter' || e.repeat || e.metaKey || e.ctrlKey || e.altKey || composing(e) || !chosen) return;
  if (at?.closest(BUSY) && at.closest('[data-choice]')?.dataset.choice !== nameOf(chosen)) { pressed = $('#panel-body').contains(at) ? at.id : null; return; }
  e.preventDefault();
  if (inSight()) $('#go')?.click();
  else choose(chosen.kind, chosen.key);
});

// Up and down go from one entry of the page to the next, and choose it as they pass; in a narrow window, where the panel
// would cover the page, they only move the focus, and with the panel open they scroll it, since the page is under it. An entry inside a list that is shut is not there. On a field they keep
// their own job, and so they do on the pages of the left column. A sign, a light or a piece of a bar, is no entry (`data-sign`): it
// can be chosen and shows that it is, and the arrows go by the words.
document.addEventListener('keydown', (e) => {
  if (e.defaultPrevented || !['ArrowDown', 'ArrowUp'].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const at = document.activeElement, free = !at || at === document.body || $('#view').contains(at) || $('#panel').contains(at);
  if (!free || at?.closest('input, select, textarea, [contenteditable]')) return;
  if (tight.matches && isOpen()) {
    if (!$('#panel').contains(at)) { e.preventDefault(); $('#panel-body').scrollBy(0, e.key === 'ArrowDown' ? 60 : -60); }
    return;
  }
  const entries = entriesOf().filter((n) => n.offsetParent && !n.matches('[data-sign]'));
  if (!entries.length) return;
  e.preventDefault();
  const from = entries.includes(at) ? entries.indexOf(at) : entries.findIndex((n) => n.classList.contains('on'));
  const next = entries[Math.max(0, Math.min(entries.length - 1, from + (e.key === 'ArrowDown' ? 1 : -1)))];
  next.focus();
  if (tight.matches) return;
  const [kind, ...key] = next.dataset.choice.split(' ');
  choose(kind, key.join(' '), { passing: true });
});
