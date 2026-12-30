// The first start: a window over the window still empty, five questions, one at a time, with the button right under what
// it asks. Every step passes with one click: what is not touched stays as it is, and is changed later in Impostazioni,
// whose fields these are, or in Obiettivi. Each answer is saved as it is given, so who leaves halfway finds the guide again
// with the answers already given. The server alone says whether it is open (state.settings.guide).

import { shared, ui } from './shared.mjs';
import { $, el, fitHeight, fadeWhereItGoesOn } from './dom.mjs';
import { t } from './words.mjs';
import { state, onMac, projectOf } from './data.mjs';
import { ServerOff, post, notify, safely } from './requests.mjs';
import { composing, sendUnsent } from './drafts.mjs';
import { draw } from './draw.mjs';
import { load, loadShown } from './load.mjs';
import { saveField } from './saves.mjs';
import { canNotify, mayNotify, setNotifications } from './notifications.mjs';
import { oneLine } from './actions.mjs';
import { light } from './bars.mjs';
import { link, shortList, writing, dateField } from './fields.mjs';
import { pageChooses } from './panel.mjs';
import { howToWake } from './screens.mjs';
import { savingField, pathField, lacks, reasonUnder, tellUnder, checkPath, languages, looks, flip, changeSettings, foundFolders, searchAgain, unreadFolders, talks } from './settings.mjs';

// What goes with every answer: that the guide is open, and the language shown, which the server keeps only when none is
// saved yet. A guide already done stays done, whatever a tab left on its first question sends.
const along = (answer = {}) => ({ ...answer, guide: true, language: state.settings.language });

// ---------- the steps ----------

// The step is kept beside the address, in the entry of the browser's history: Back goes to the question before, and the
// page loaded again is still at the same one. An address opened meanwhile, as by a click on a notification, brings an entry
// with no step: the question stays the same (see drawGuide).
const stepNow = () => Math.min(history.state?.guide ?? 0, STEPS.length - 1);
function goTo(step) {
  if (stepNow() !== step - 1) return; // gone back while an answer was on its way
  history.pushState({ guide: step }, '');
  draw();
}

const OF = 'guide'; // what the fields of the guide belong to
const row = (name, control, help) => el('div', { class: 'set' }, el('span', {}, name), control, help && el('small', {}, help));

// ---------- 1: who one is, and how the page is to be ----------

let named = Promise.resolve(true), failed = false; // whether the server took the latest name sent, and whether that is over and it did not
function aboutYou() {
  const [field, wrong] = savingField({ id: 'guide-name', of: OF, autocomplete: 'given-name', placeholder: t('welcome.namePlaceholder'), 'aria-label': t('settings.name'), value: state.user.name,
    save: (name, e) => {
      const saved = saveField(e, '/api/settings', along({ name }));
      failed = false;
      named = saved.then(() => true, () => { failed = true; return false; });
      return saved;
    } });
  return {
    title: t('guide.name'), lead: t('guide.nameLead'),
    body: [field, wrong, el('small', { class: 'after' }, t('set.nameHelp')), row(t('language.title'), languages('guide-language'), t('guide.languageHelp')), row(t('set.look'), looks('guide-look', along))],
    run: async () => {
      const field = $('#guide-name');
      if (failed) field.dispatchEvent(new Event('change')); // again: it may have been the server's trouble, not the name's
      else sendUnsent(field); // the button does not take the focus from it in every browser
      if (await named) goTo(1); else $('#guide-name')?.focus();
    },
  };
}

// ---------- 2: the projects ----------

// The folders to tick, in the order they first came in: none moves while one chooses. `id`: the project it is, once
// followed; `kept`: followed from here, and in the list whatever the server finds; `refused`: why it could not be followed.
// `path`: the folder in the field, chosen in the system's window or written.
let picks = [], path = '', sending = false;
const changed = (r) => r.on !== (r.id != null);
function gather() {
  const found = foundFolders(), here = new Set();
  const take = ({ path, name, conversations, id = null }) => {
    let r = picks.find((x) => (id != null && x.id === id) || x.path === path);
    if (!r) picks.push(r = { on: false, id: null });
    if (id !== null && r.id === null) r.on = true;   // followed since, perhaps in another tab
    if (id === null && r.id !== null) r.on = false;  // and left there
    here.add(Object.assign(r, { path, name, conversations, id }));
  };
  state.projects.forEach(take);
  found?.forEach((f) => take({ ...f, id: null }));
  if (found) picks = picks.filter((r) => here.has(r) || r.kept);
  return found;
}

const pick = (r) => el('li', {}, el('label', { class: 'row' },
  el('input', { type: 'checkbox', id: 'pick-' + r.path, checked: r.on ? '' : null, disabled: sending, onchange: (e) => { Object.assign(r, { on: e.target.checked, refused: null }); draw(); } }),
  el('span', {}, el('b', {}, r.name), el('small', {}, r.path)), r.conversations != null && el('small', {}, talks(r.conversations))),
r.refused ? el('small', { class: 'wrong', role: 'alert' }, r.refused) : r.id !== null && lacks(projectOf(r.id)));

// The main button only goes on, with the folders ticked and the one in the field, and is off until there is one: until then
// one goes on through the link beside it. Both follow the field as one types.
const goesOn = () => Boolean(path) || picks.some((r) => r.on || changed(r));
function onwards() {
  const count = picks.filter((r) => r.on && r.path !== path).length + (path ? 1 : 0);
  return !goesOn() ? t('guide.next') : !count ? t('guide.noProjects') : path || picks.some(changed) ? t('guide.follow', { count }) : t('guide.next');
}
function typed(text) {
  path = text;
  const go = $('#guide-go-1');
  if (!go) return;
  Object.assign(go, { textContent: onwards(), disabled: !goesOn() });
  $('#guide-skip').hidden = goesOn();
}
function whichProjects() {
  const found = sending || gather(), none = !picks.length, unread = Boolean(found) && shared.unreadableFolders;
  return {
    title: t('guide.projects', { name: state.user.name }),
    lead: none ? !unread && t(found ? 'guide.projectsNone' : 'discover.searching') : t('guide.projectsLead'),
    body: [
      !none && el('p', { class: 'lead' }, t('files.note')), // over the list: under it, whoever only ticks would not see it
      !none && el('div', { class: 'picks' }, shortList('guide-folders', picks.map(pick), 5, 'pane.others')),
      unread ? !shared.away && unreadFolders() : none && found && link('guide-search', t('guide.search'), searchAgain),
      el('h3', { id: 'guide-path-title' }, t(none ? 'guide.folder' : 'guide.missing')),
      pathField({ id: 'guide-path', of: OF, path, typed, disabled: sending, 'aria-labelledby': 'guide-path-title' }),
      none && el('small', { class: 'after' }, t('files.note')),
    ],
    label: onwards(), off: !goesOn(), run: followPicked,
    skip: Object.assign(link('guide-skip', t('guide.noProjects'), () => goTo(2), 'quiet'), { hidden: goesOn() }),
  };
}

// A request for each: one that is refused says why, under its row or under the field, and one that got less than the others
// says so under its row, as one with a question of its own or with its CLAUDE.md to complete: the guide stays there to let it be
// read, with the others followed.
async function followPicked() {
  if (sending) return;
  if (path) {
    try { checkPath(path); } catch (e) { tellUnder('guide-path', OF, e.message); return $('#guide-path').focus(); }
    const listed = picks.find((r) => r.path === path);
    if (listed) { listed.on = true; path = $('#guide-path').value = ''; }
  }
  const todo = picks.filter(changed), inField = path && { path, on: true };
  if (inField) todo.push(inField);
  if (!todo.length) return goTo(2);
  let stopped = false;
  sending = true;
  draw();
  try {
    // First of all that the guide is open: a project followed with nothing else saved would count as a guide done.
    await post('/api/settings', along());
    for (const r of todo) {
      r.refused = null;
      try {
        const { id = null } = await post('/api/project', r.on ? { path: r.path } : { id: r.id, remove: true });
        Object.assign(r, { id, kept: true }); // whatever becomes of it, its row stays
        if (r === inField) path = '';
      } catch (e) {
        if (e instanceof ServerOff) throw e;
        r.refused = e.message;
      }
    }
    shared.discovered = null; // the folders to follow are others now
    await load();
    if (inField?.id) picks.unshift(inField); // on top of the list, where what is said of it is seen
  } catch (e) { stopped = true; notify(e.message); }
  sending = false;
  const toRead = todo.map((r) => r.id !== null && projectOf(r.id)).some((p) => p && (p.lacks || p.parts || p.complete));
  if (!stopped && !toRead && !todo.some((r) => r.refused)) return goTo(2);
  draw();
  if (toRead) $('#guide .told')?.scrollIntoView({ block: 'center' });
  if (inField?.refused) tellUnder('guide-path', OF, inField.refused);
}
// Who was told that there was nothing goes and uses Claude Code: coming back, the folders are looked for again.
document.addEventListener('visibilitychange', () => { if (!document.hidden && state?.settings.guide) shared.discovered = null; });

// ---------- 3: the notifications ----------

// The browser asks for its permission only after the click. When it says no, one goes on all the same.
function bells() {
  const how = !canNotify() || ui.notificationsFail ? 'guide.bellCannot' : Notification.permission === 'denied' ? 'guide.bellBlocked'
    : state.settings.taskNotifications && mayNotify() ? ui.notificationTried ? 'guide.bellOn' : 'guide.bellAlready' : null;
  return {
    title: t('guide.bell'), lead: t('guide.bellLead'),
    body: [el('div', { class: 'sample' }, $('.side .brand svg').cloneNode(true), el('div', {}, el('b', {}, t('guide.sampleTitle')), el('p', {}, t('guide.sample')))),
      how ? el('p', { class: 'told', role: 'status' }, ['guide.bellOn', 'guide.bellAlready'].includes(how) && light('doing'), el('span', {}, t(how))) : el('small', {}, t('guide.bellOpen'))],
    ...(how ? { run: () => goTo(3) } : { label: t('set.bellTurnOn'), run: () => setNotifications(true, { also: along(), cannot: t('guide.bellCannot') }),
      skip: link('guide-skip', t('guide.notNow'), () => goTo(3), 'quiet') }),
  };
}

// ---------- 4: what Zordon does without being asked ----------

function byItself() {
  const { claudeLimits, autoStart } = state.settings, limits = t('guide.limits'), power = t('guide.power');
  return {
    title: t('guide.alone'), lead: t('guide.aloneLead', { on: claudeLimits && autoStart ? 'both' : 'other' }),
    body: [row(limits, flip('guide-limits', limits, claudeLimits, (on) => changeSettings(along({ claudeLimits: on }))), [t('guide.limitsHelp'), onMac() && ' ' + t('guide.macAsks')]),
      row(power, flip('guide-power', power, autoStart, (on) => changeSettings(along({ autoStart: on }))), t('guide.powerHelp'))],
    run: () => goTo(4),
  };
}

// ---------- 5: the first goal, and the end ----------

// The two last buttons close the guide, and each opens a page. While one is at work neither does more: pressed twice, one
// goal would be two.
let closing = false;
const closes = (run) => safely(async () => {
  if (closing) return;
  closing = true;
  try { await run(); } finally { closing = false; }
});
async function close(address) {
  await post('/api/settings', { ...along(), guide: false });
  history.replaceState(null, '', address);
  await loadShown();
}
const notNow = closes(() => close('#/today'));

// What is written stays through a redraw and while one goes back to the questions before. `id`: the goal, once it is saved:
// when the guide then does not close, the button pressed again changes that one, and never adds another.
const aim = { title: '', due: '', id: null };
function refuse(id, reason) { tellUnder(id, OF, reason); document.getElementById(id)?.focus(); }
const addGoal = closes(async () => {
  tellUnder('guide-goal', OF, '');
  if ($('#guide-due').validity.badInput) {
    draw(); // what is left of it goes, as the words over it already say
    return refuse('guide-due', t('aim.halfDate'));
  }
  try {
    const { id = aim.id } = await post('/api/goal', { ...(aim.id && { id: aim.id }), title: oneLine(aim.title), due: aim.due });
    aim.id = id;
  } catch (e) {
    if (e instanceof ServerOff) throw e;
    return refuse('guide-goal', e.message);
  }
  await close('#/goals');
  pageChooses('aim', aim.id);
  // Read after the save: another tab can have added one since this page was drawn.
  notify(t(state.goals.some((o) => !o.parent && o.id !== aim.id) ? 'notice.goalAdded' : 'notice.firstGoalAdded'));
});

// The explanation scrolls, the field does not (`form`): out of sight, with the main button off, nobody would know what to do.
function whereTo() {
  const point = ([name, help]) => el('li', {}, el('b', {}, t(name)), el('p', {}, t(help)));
  const named = (e) => { fitHeight(e.target); aim.title = e.target.value; tellUnder('guide-goal', OF, ''); $('#guide-go-4').disabled = !aim.title.trim(); };
  const dated = (e) => { aim.due = e.target.value; tellUnder('guide-due', OF, ''); };
  return {
    title: t('guide.goals'), lead: t('guide.goalsLead'),
    body: [
      el('div', { class: 'sample aimed' }, el('small', {}, t('guide.aimWhen')), el('b', { class: 'to' }, t('guide.aim')),
        el('div', { class: 'bar', 'aria-hidden': 'true', style: '--high: 14px' }, [1, 1, 1, 1, 0, 0].map((x) => el('i', { class: x ? 'done' : null }))),
        el('div', { class: 'from' }, light('doing'), el('div', {}, el('small', {}, t('guide.aimLeft')), el('span', {}, t('guide.aimFrom'))))),
      el('ul', { class: 'helps' }, [['guide.start', 'guide.startHelp'], ['guide.left', 'guide.leftHelp'], ['guide.together', 'guide.togetherHelp']].map(point)),
    ],
    form: [
      writing(t('aim.firstGoal'), { id: 'guide-goal', 'data-draft-of': OF, rows: 1, autocomplete: 'off', 'aria-describedby': 'guide-goal-wrong', placeholder: t('aim.example'), oninput: named }, aim.title),
      reasonUnder('guide-goal', OF),
      el('p', { class: 'by', oninput: dated }, el('label', { for: 'guide-due' }, t('pane.due')), dateField({ id: 'guide-due', of: OF, label: t('pane.due'), date: aim.due, empty: t('aim.pickDate') })),
      reasonUnder('guide-due', OF),
    ],
    label: t('aim.addGoal'), off: !aim.title.trim(), run: addGoal,
    skip: link('guide-skip', t('guide.notNow'), notNow, 'quiet'),
  };
}

const STEPS = [aboutYou, whichProjects, bells, byItself, whereTo];

// ---------- the drawing ----------

let drawn = null; // the step on screen
export function drawGuide() {
  const open = state.settings.guide;
  $('#guide').hidden = !open;
  document.body.classList.toggle('guided', open);
  for (const part of ['.top', '#side', '#alarms', '#view', '#panel']) $(part).inert = open; // out of reach of the keyboard too
  if (!open) return void (drawn = null);
  if (history.state?.guide == null) history.replaceState({ ...history.state, guide: drawn ?? 0 }, '');
  // The line above the page is out of reach, under the guide: what to do about a Zordon that does not answer is said here.
  const away = $('#guide-away');
  if (shared.away !== away.hasChildNodes()) away.replaceChildren(...(shared.away ? [light('waiting'), el('div', {}, el('b', {}, t('away.title')), howToWake())] : []));
  const step = stepNow(), { title, lead, body, label = t('guide.next'), off = false, run, skip, form = [] } = STEPS[step](), asks = $('#guide-asks');
  const scrolled = step === drawn ? asks.scrollTop : 0;
  $('#guide-way').replaceChildren(el('div', { class: 'bar', 'aria-hidden': 'true', style: '--high: 9px' }, STEPS.map((_, i) => el('i', { class: i <= step && 'done' }))),
    el('small', {}, t('guide.step', { step: step + 1, steps: STEPS.length })));
  asks.replaceChildren(...[el('h1', { id: 'guide-title', tabindex: '-1' }, title), lead && el('p', { class: 'lead' }, lead), body].flat(Infinity).filter(Boolean));
  $('#guide-form').replaceChildren(...form);
  asks.scrollTop = scrolled;
  // Each step has a button of its own: with one name for all, the focus would stay on it and skip the next question.
  $('#guide-ends').replaceChildren(...[step > 0 && link('guide-back-' + step, t('guide.back'), () => history.back(), 'quiet'), skip,
    el('button', { class: 'go', id: 'guide-go-' + step, disabled: off, onclick: run }, label)].filter(Boolean));
  if (step === drawn) return;
  drawn = step;
  $(step ? '#guide-title' : '#guide-name').focus({ preventScroll: true });
}
for (const box of ['#guide-away', '#guide-asks']) fadeWhereItGoesOn($(box));
// Enter goes on from the title and from the fields, where it never begins a new line, held down neither; on a button or a
// tick it keeps its own job.
$('#guide').addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || composing(e) || !e.target.matches('#guide-title, #guide-name, #guide-path, #guide-goal')) return;
  e.preventDefault();
  if (!e.repeat) $('#guide .go').click();
});
