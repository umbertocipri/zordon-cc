// The window when not all is well: Zordon off or not answering, the conversations that cannot be read, the restart prompts
// that are not saved. What concerns the whole window is a line above the page, with what to do beside it, and stays until
// it is solved; what leaves nothing to see takes the whole page.

import { shared, ui } from './shared.mjs';
import { $, el } from './dom.mjs';
import { t } from './words.mjs';
import { state, onMac, readRoute } from './data.mjs';
import { notify, safely, copyText } from './requests.mjs';
import { draw } from './draw.mjs';
import { load } from './load.mjs';
import { light } from './bars.mjs';
import { link } from './fields.mjs';
import { choose, isChosen, drawPanel } from './panel.mjs';
import { stopListening } from './notifications.mjs';
import { sendUnanswered } from './drafts.mjs';

// ---------- the line above the page ----------

// Why the restart prompts are not saved, as the server says it (see offersProblem): a newer Zordon wrote the data, the file
// can be neither read nor moved, or a save failed and is tried again by itself.
const UNSAVED = { newer: 'alarm.newer' };
let born = null; // the version of Zordon this page was opened with
const alarms = () => [
  shared.away && ['away', t('alarm.away'), t('alarm.wake'), 'wake'],
  state.conversationsUnreadable && ui.goOnUnreadable && ['unread', t('alarm.unread'), t('alarm.mend'), 'mend'],
  // Open for days, the page goes on over the data of a newer Zordon that took the place of its own: who uses it says when to
  // load it again, since what is chosen and half written would go.
  state.settings.version !== (born ??= state.settings.version) && ['updated', t('alarm.updated'), t('wake.reload'), () => location.reload()],
  state.offersUnsaved && ['unsaved', t(UNSAVED[state.offersUnsaved] ?? 'alarm.unsaved'), t('alarm.do'), 'unsaved'],
].filter(Boolean);
// Drawn again only when what it says changes, so that a screen reader does not read it again at every redraw.
export function drawAlarms() {
  const box = $('#alarms'), lines = alarms();
  if (box.textContent === lines.map(([, text, act]) => text + act).join('')) return;
  box.replaceChildren(...lines.map(([id, text, act, kind]) => el('div', { class: 'alarm', id: 'alarm-' + id }, light('waiting'), el('p', {}, text),
    link('alarm-do-' + id, act, typeof kind === 'function' ? kind : () => choose(kind, 'zordon')))));
}
// Whether the panel shows what one of those lines leads to.
export const helping = () => Object.keys(SCREEN_PANELS).some((kind) => isChosen(kind, 'zordon'));

// ---------- the panels that say what to do ----------

const tale = (...body) => el('div', { class: 'prose' }, body);

// Asked again by the person. The page joins again by itself, and is loaded only when it was turned off from here: loaded while
// nobody answers, or by a Zordon on its way out, it would leave its place to the browser's own error. Not yet is said in
// the panel, since a message at the bottom is not shown once Zordon is off (see notify).
async function comeBack() {
  if (shared.power === 'off') { try { if (await isBack()) return location.reload(); } catch { /* nobody there */ } } else await askAgain();
  if (shared.power === 'off' || shared.away) $('#not-yet')?.replaceChildren(t('wake.notYet'));
}

// How Zordon turns on again, where the page can no longer do anything. Without the data, when it did not answer from the
// start, the page does not know its folder.
export function howToWake() {
  const folder = state?.settings.folder, where = folder ? t('wake.folder', { folder }) : t('wake.itsFolder'), then = shared.power === 'off' && t('wake.then');
  return [onMac() ? el('p', {}, t('wake.mac', { where }), then && ' ' + then) : [el('p', {}, t('wake.other', { where })), el('pre', {}, 'node server.mjs'), then && el('p', {}, then)],
    state?.settings.autoStart !== false && el('p', {}, t('wake.byItself')), !then && state && el('p', {}, t('wake.joins'))];
}
function wakePanel() {
  if (!shared.away && shared.power === 'on') return null;
  return {
    state: ['Zordon'], name: el('h2', {}, t('wake.title')), body: [tale(howToWake(), el('p', { id: 'not-yet', role: 'status' }))],
    act: { label: t(shared.power === 'off' ? 'wake.reload' : 'action.retry'), run: comeBack, hint: ' ' },
  };
}

function mendPanel() {
  if (!state?.conversationsUnreadable) return null;
  const request = t('unreadable.request', { error: state.conversationsUnreadable.message });
  return { state: [t('mend.state')], name: el('h2', {}, t('mend.title')), body: [tale(el('p', {}, t('mend.help')), el('pre', {}, request))],
    act: { label: t('mend.copy'), icon: 'copy', run: copyText(request, t('notice.unreadableRequestCopied')), hint: ' ' } };
}

// That the rest works as always is left out while the conversations cannot be read: the page is not up to date then.
const UNSAVED_HELP = { newer: ['unsaved.newer'], stuck: ['unsaved.stuck', 'unsaved.risk'], failed: ['unsaved.failed', 'unsaved.risk'] };
function unsavedPanel() {
  const problem = state?.offersUnsaved;
  if (!problem) return null;
  return { state: [t('unsaved.state')], name: el('h2', {}, t(problem === 'newer' ? 'unsaved.update' : 'unsaved.title')),
    body: [tale((UNSAVED_HELP[problem] ?? UNSAVED_HELP.failed).map((code) => el('p', {}, t(code, { file: state.offersFile, log: state.logFile, unread: Boolean(state.conversationsUnreadable) }))))] };
}

export const SCREEN_PANELS = { wake: wakePanel, mend: mendPanel, unsaved: unsavedPanel };

// ---------- in place of the page ----------

// While Claude Code's conversations cannot be read: that nothing is lost, the system's reason when it is a permission, and
// a way past, which leaves a line above the page. Beside it, the request for Claude Code that finds the cause.
export function unreadableView() {
  const permission = ['EACCES', 'EPERM'].includes(state.conversationsUnreadable.code);
  return el('div', { class: 'alone' }, el('h1', {}, t('unreadable.title')), el('p', { class: 'lead' }, t(permission ? 'blind.permission' : 'blind.where')), el('p', { class: 'lead' }, t('blind.meanwhile')),
    el('p', { class: 'commands' },
      link('unreadable-retry', t('action.retry'), safely(async () => {
        await load();
        if (state.conversationsUnreadable) notify(t('notice.stillUnreadable'));
      })),
      link('unreadable-go-on', t('action.goOnAnyway'), () => { ui.goOnUnreadable = true; draw(); }, 'quiet')));
}

// With nobody to ask, the window keeps its name alone: nothing on the left leads anywhere.
function alone(title, leads, ...more) {
  document.body.classList.add('mute');
  $('#alarms').replaceChildren();
  $('#view').replaceChildren(el('div', { class: 'alone' }, el('h1', { id: 'alone-title', tabindex: '-1' }, title), leads.map((text) => el('p', { class: 'lead' }, text)), more));
  $('#notice').classList.remove('visible');
}
const beside = (kind) => drawPanel({ ...readRoute(), blocked: true }, { panels: SCREEN_PANELS, first: () => kind && { kind, key: 'zordon' } });
// Turned off by the person, for good until the page is loaded again.
export function drawOff() {
  stopListening?.();
  alone(t('off.title'), [t('off.said')]);
  beside('wake');
  $('#alone-title').focus();
}
// The first reading failed: nobody answers, or the server answered that it could not.
export function drawUnread(unanswered) {
  if (unanswered) alone(t('away.title'), [t('away.said')]);
  else alone(t('unread.title'), [t('unread.said')], el('p', { class: 'commands' }, link('reload', t('wake.reload'), () => location.reload())));
  beside(unanswered ? 'wake' : null);
  $('#alone-title').focus();
}

// ---------- until it answers again ----------

// While Zordon does not answer and the window is in sight, it is asked every few seconds whether it is there; at its first
// answer the data is read again, the line goes, and so does what was drawn in place of the page; what was written meanwhile
// is saved, and what was said of nobody answering is said no more (`answered`).
const PAUSE = 3000;
let asking = false, next = null;
const askLater = () => { clearTimeout(next); next = setTimeout(askAgain, PAUSE); };
const isBack = async () => !(await (await fetch('/api/version')).json()).stopping;
async function askAgain() {
  if (asking || !shared.away || document.hidden || shared.power === 'off') return;
  asking = true;
  try {
    if (!await isBack()) throw new Error('on its way out');
    shared.away = false; // before the reading, which draws
    document.dispatchEvent(new Event('answered'));
    await load();
    sendUnanswered();
  } catch { shared.away = true; } finally { asking = false; }
  if (shared.away) askLater();
}
export function watchForIt() {
  document.addEventListener('unanswered', () => {
    if (shared.away || shared.power !== 'on') return;
    shared.away = true;
    if (state) draw();
    askLater();
  });
  document.addEventListener('visibilitychange', askAgain);
}
