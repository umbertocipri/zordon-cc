// Impostazioni: on the left what holds for the whole of Zordon, changed on the spot; on the right the projects, which open
// in the panel. What cannot be is said under its field, and what one needs to know only once is in the panel, behind "Come
// funziona". The guide of the first start asks the same things, with the same fields (see guide.mjs).

import { shared, ui } from './shared.mjs';
import { el, icon, fitHeight, expanded } from './dom.mjs';
import { LANGUAGE_NAMES, t, words, ago, capitalize } from './words.mjs';
import { state, onMac, opensVSCode, projectOf, readRoute } from './data.mjs';
import { ServerOff, post, notify, safely, copyText } from './requests.mjs';
import { composing, enterSaves } from './drafts.mjs';
import { draw } from './draw.mjs';
import { load, loadDiscovered } from './load.mjs';
import { saveField } from './saves.mjs';
import { canNotify, setNotifications, tryNotification } from './notifications.mjs';
import { turnOff } from './power.mjs';
import { drawOff } from './screens.mjs';
import { choose, choosing, startWork } from './panel.mjs';
import { light } from './bars.mjs';
import { fact, link, heading, shortList, erase, toggle } from './fields.mjs';
import { bringPanel } from './entry.mjs';
import { prose, uncommented } from './prose.mjs';

// ---------- a field that can refuse ----------

// Why a text was refused is said under its field, and stays there, as the text does, until it is right. A redraw makes
// the field anew and puts back what it held (see drafts.mjs): the reason comes along from the field that goes, when it
// was of the same thing. Once the person has gone on to something else there is no field left: the reason is a message.
export function reasonUnder(id, of) {
  const field = document.getElementById(id), before = document.getElementById(id + '-wrong');
  const kept = field?.dataset.draftOf === of && before && !before.hidden;
  return el('small', { class: 'wrong', id: id + '-wrong', hidden: kept ? null : '' }, kept && before.textContent);
}
export function tellUnder(id, of, reason) {
  const field = document.getElementById(id), said = document.getElementById(id + '-wrong');
  if (!said || field?.dataset.draftOf !== of) return reason && notify(reason);
  said.textContent = reason;
  said.hidden = !reason;
  if (reason) said.setAttribute('role', 'alert'); // read out as it comes, not again at every redraw
  field.setAttribute('aria-invalid', String(Boolean(reason)));
}
const fieldAttrs = (id, of, attrs) => ({ class: 'field', id, 'data-draft-of': of, autocomplete: 'off', spellcheck: 'false', 'aria-describedby': id + '-wrong', ...attrs });

// A field that saves what it holds once it is left, or with Enter. `save` throws what is wrong with it. Gives the field
// and the place of the reason.
export function savingField({ id, of, save, ...attrs }) {
  const said = reasonUnder(id, of);
  return [el('input', fieldAttrs(id, of, { 'aria-invalid': said.hidden ? null : 'true', ...attrs, onkeydown: attrs.onkeydown ?? enterSaves, onchange: async (e) => {
    tellUnder(id, of, '');
    try { await save(e.target.value.trim(), e); } catch (err) { tellUnder(id, of, err.message); }
  } })), said];
}

// A field that adds something: only Enter sends it, or the button under it, which its words `confirm` name; both are said as
// soon as there is something to send. `add` throws what is wrong, and calls `taken` once the text has done its work, before the
// page is drawn again. `make` makes the field, and `beside` stands next to it.
const adding = new Set(); // the fields whose text is on its way: a second Enter would send it twice
const unheard = new Map(); // the fields whose reason is only that nobody answered, and what each belongs to: it goes with the answer
document.addEventListener('answered', () => {
  for (const [id, of] of unheard) { tellUnder(id, of, ''); document.getElementById(id)?.dispatchEvent(new Event('input')); }
  unheard.clear();
  if (shared.unreadableFolders && !shared.unreadableFolders.code) shared.discovered = null; // looked for again at the next drawing
});
export function addingField({ id, of, add, confirm, make = (attrs) => el('input', attrs), beside, ...attrs }) {
  const said = reasonUnder(id, of), hint = el('small', { class: 'then', id: id + '-then', hidden: '' },
    confirm ? [el('button', { class: 'choose', id: id + '-add', onclick: () => send() }, confirm), t('pane.enter')] : t('set.thenEnter'));
  const tell = () => {
    if (!field.value) tellUnder(id, of, '');
    hint.hidden = !field.value.trim() || !document.getElementById(id + '-wrong')?.hidden;
  };
  const send = async () => {
    const text = field.value.trim();
    if (!text || adding.has(id)) return;
    adding.add(id);
    const taken = () => { const now = document.getElementById(id); if (now?.value.trim() === text) { now.value = ''; now.dispatchEvent(new Event('input')); } };
    try { await add(text, taken); } catch (err) {
      tellUnder(id, of, err.message);
      hint.hidden = true;
      if (err instanceof ServerOff) unheard.set(id, of);
    } finally { adding.delete(id); }
  };
  const field = make(fieldAttrs(id, of, { 'aria-describedby': `${id}-wrong ${hint.id}`, ...attrs, oninput: tell, onkeydown: (e) => {
    if (e.key !== 'Enter' || e.repeat || composing(e)) return;
    e.preventDefault();
    send();
  } }));
  return [beside ? el('div', { class: 'with' }, field, beside) : field, said, hint];
}

// ---------- the folder of a project ----------

// The field of the path has beside it the button that opens the system's own window (see chooseFolder in server.mjs). The
// folder chosen there is written in the field, as if by hand: it can be chosen again, and nothing is done with it until the
// person confirms. Closed with none, nothing changes. What goes wrong is said under the field, which stays as the other
// way. While the window is open the page says so, since another one can hide it.
let windowOpen = false;
const folderButton = (id, of) => el('button', { class: 'choose', id: id + '-choose', onclick: () => pickFolder(id, of) }, t('folder.button'));
const folderSays = () => windowOpen && el('small', { class: 'after', role: 'status' }, t('folder.open'));
async function pickFolder(id, of) {
  if (windowOpen) return;
  windowOpen = true;
  tellUnder(id, of, '');
  draw();
  let path = null, wrong = '';
  try { ({ path } = await post('/api/choose-folder', {})); } catch (e) { wrong = e.message; }
  windowOpen = false;
  draw();
  tellUnder(id, of, wrong);
  const field = document.getElementById(id);
  if (!path || field?.dataset.draftOf !== of) return; // none chosen, or gone on to something else meanwhile
  field.value = path;
  field.dispatchEvent(new Event('input'));
  field.focus();
  field.setSelectionRange(path.length, path.length);
}
// A path is one line that wraps, to be seen whole however long it is: what is pasted with it, a new line, is left out.
const pathBox = (attrs, text = '') => el('textarea', { rows: 1, placeholder: t('discover.pathPlaceholder'), ...attrs, class: 'field grows', oninput: (e) => {
  const n = e.target;
  if (/[\r\n]/.test(n.value)) n.value = n.value.replace(/[\r\n]+/g, '');
  fitHeight(n);
  attrs.oninput(e);
} }, text);
// The field alone, for the guide, whose main button sends what it holds, `path`. `typed` gets its text at every change.
export function pathField({ id, of, path, typed, ...attrs }) {
  const said = reasonUnder(id, of);
  return [el('div', { class: 'with' }, pathBox(fieldAttrs(id, of, { 'aria-invalid': said.hidden ? null : 'true', ...attrs, oninput: (e) => { tellUnder(id, of, ''); typed(e.target.value.trim()); } }), path), folderButton(id, of)),
    said, folderSays()];
}
// Refused here and not by the server, which knows only its own way of writing them: on Windows a drive, or a folder of the
// network or of WSL, which begins with two backslashes.
export function checkPath(path) { if (!/^([~/]|[a-z]:|\\\\)/i.test(path)) throw new Error(t('set.pathWhole')); }

// ---------- a choice among a few, and a switch ----------

// Both show at once what was chosen, and go back to what they were when the server refuses it.
export async function changeSettings(fields) {
  try { await post('/api/settings', fields); await load(); } catch (e) { notify(e.message); draw(); }
}
const segments = (id, label, chosen, options, pick) => el('div', { class: 'seg', id, role: 'group', 'aria-label': label },
  options.map(([value, name, attrs]) => el('button', { id: id + '-' + value, 'aria-pressed': String(value === chosen), ...attrs, onclick: (e) => {
    for (const b of e.currentTarget.parentNode.children) b.setAttribute('aria-pressed', String(b === e.currentTarget));
    pick(value);
  } }, name)));
export const flip = (id, label, on, turn, stuck = false) => el('button', { class: 'switch', id, role: 'switch', 'aria-label': label, 'aria-checked': String(on), disabled: stuck, onclick: (e) => {
  const next = e.currentTarget.getAttribute('aria-checked') !== 'true';
  e.currentTarget.setAttribute('aria-checked', String(next));
  turn(next);
} });

// Choosing the language already shown saves it too, when until then it was only the browser's. `chosen`: the one shown as
// chosen, which in the guide goes along with every answer.
export const languages = (id, chosen = state.settings.language) => segments(id, t('language.title'), chosen, LANGUAGE_NAMES.map(([code, name]) => [code, name, { lang: code }]),
  (language) => { if (!state.settings.languageSaved || language !== state.settings.language) changeSettings({ language }); });
// The look is worn as it is chosen, before the server has it. `also`: what goes along with it.
export const looks = (id, also = () => ({})) => segments(id, t('set.look'), state.settings.look, ['light', 'dark', 'auto'].map((look) => [look, t('set.looks', { look })]),
  async (look) => {
    document.documentElement.dataset.look = look;
    await changeSettings({ look, ...also() });
    document.documentElement.dataset.look = state.settings.look;
  });

// ---------- the folders where Claude Code was used ----------

// The last list read stays while it is read again, coming back to the tab for instance: null only until the first one is
// there. A project followed since is no longer among them.
let folders = null;
export function foundFolders() {
  if (shared.discovered === null) loadDiscovered();
  else folders = shared.discovered;
  return folders && folders.filter((f) => !state.projects.some((p) => p.path === f.path));
}
// The button that asks goes while they are looked for: the focus comes back to it, or to the start of what was found.
export async function searchAgain() {
  const from = document.activeElement?.id;
  shared.discovered = folders = null;
  const read = loadDiscovered();
  draw();
  await read;
  if (document.activeElement === document.body) (document.getElementById(from) ?? document.querySelector('#guide:not([hidden]) h1, .set-projects button'))?.focus();
}
// Not read is not empty: what happened, and what to do. Without the system's code it is the server that did not answer.
export function unreadFolders() {
  const { code, message } = shared.unreadableFolders, retry = link('folders-retry', t('action.retry'), searchAgain);
  if (!code) return el('div', { class: 'unread' }, el('p', {}, message), el('p', { class: 'commands' }, retry));
  return el('div', { class: 'unread' }, el('p', {}, t('unreadable.where')), ['EACCES', 'EPERM'].includes(code) && el('p', {}, t('unreadable.permission')),
    el('p', {}, t('unreadable.askClaude')),
    el('p', { class: 'commands' }, link('folders-copy', t('action.copyRequestForClaudeCode'), copyText(t('unreadable.request', { error: message }), t('notice.unreadableRequestCopied'))), retry));
}
export const talks = (count) => (count ? t('project.conversations', { count }) : t('set.noConversations'));

// Why a project got less than Zordon gives (see prepare in server.mjs): it stays with the project, where one looks for it.
export const lacks = (p) => [p?.parts && partsQuestion(p), p?.complete && toComplete(p), p?.lacks && el('p', { class: 'told', role: 'status' }, light('waiting'), el('span', {}, p.lacks))];

// The CLAUDE.md Zordon made is there until it has no part left to write (see completePrompt in server.mjs): then this goes by itself.
// For a second the button does nothing more, or pressed twice it would open two conversations. Without VS Code the
// prompt is copied from the page's own data: Safari refuses a copy that waited for the server.
let opening = null; // the project whose conversation is being opened
function toComplete({ id, complete }) {
  const open = async () => {
    if (opening) return;
    opening = id;
    draw();
    await Promise.all([startWork({ project: id, mode: 'complete' }, t('notice.completeStarted'))(), new Promise((r) => setTimeout(r, 1000))]);
    opening = null;
    draw();
  };
  return el('div', { class: 'told complete', role: 'group', 'aria-labelledby': 'complete-' + id }, light('waiting'), el('div', {}, el('b', { id: 'complete-' + id }, t('complete.title')), el('small', {}, t('complete.why')),
    el('p', { class: 'commands' }, opensVSCode() ? el('button', { class: 'choose', id: 'complete-go-' + id, disabled: opening === id, onclick: open }, t('complete.go'))
      : el('button', { class: 'choose', id: 'complete-go-' + id, onclick: copyText(complete, t('notice.promptCopied')) }, t('action.copyPrompt')))));
}

// Of a folder with repositories inside only the person knows whether they are one project (see repositoriesIn in server.mjs). The
// answer takes the question away; a no can be changed in the settings of the project (see saidApart).
const PARTS_NAMED = 4;
// A sentence with the names of the repositories: `say` gives it from their list. Of many it names a few, and how many more there are opens
// the names of those, which go under it. Gives [the sentence, those names or false].
function sentenceOf(id, parts, say) {
  if (parts.length <= PARTS_NAMED) return [say(words.list(parts)), false];
  const others = parts.slice(PARTS_NAMED - 1), more = t('parts.more', { count: others.length }), key = 'parts-more-' + id, open = expanded.has(key);
  const text = say(words.list([...parts.slice(0, PARTS_NAMED - 1), more])), at = text.lastIndexOf(more); // the last: a folder can have that very name
  return [[text.slice(0, at), el('button', { class: 'link among', id: key, 'aria-expanded': String(open), onclick: toggle(key) }, more), text.slice(at + more.length)], open && words.list(others)];
}
let answering = null; // the project whose answer is on its way
const ANSWER = 'the answer'; // what the panel asks when a no is to be changed (see `here`): with its space it is the id of no area
function partsQuestion({ id, name, parts }) {
  const how = { 1: 'one', 2: 'two' }[parts.length] ?? 'many', [ask, others] = sentenceOf(id, parts, (names) => t('parts.ask', { how, names }));
  const answer = (one) => safely(async () => {
    if (answering) return;
    answering = id;
    draw();
    let ready;
    try {
      ({ ready } = await post('/api/project', { id, one, parts }));
      if (here.of === id && here.asking === ANSWER) here.asking = null;
    } finally { answering = null; await load(); } // refused, the question can be another
    if (ready) notify(t('notice.oneProject', { project: name }));
  });
  const button = (one, text) => el('button', { class: 'choose', id: `parts-${one ? 'one' : 'many'}-${id}`, disabled: answering === id, onclick: answer(one) }, text);
  return el('div', { class: 'told parts', role: 'group', 'aria-labelledby': 'parts-' + id }, light('waiting'), el('div', {}, el('b', { id: 'parts-' + id }, ask), others && el('small', { class: 'others' }, others),
    el('small', {}, t('parts.why', { how, names: words.list(parts) })), el('p', { class: 'commands' }, button(true, t('parts.yes')), button(false, t('parts.no', { how })))));
}
// After a no the settings of the project say so, where the question was, and ask it again when the person wants to change it.
function saidApart({ id, apart: { said } }, ask) {
  const [text, others] = sentenceOf(id, said, (names) => t('parts.apart', { how: said.length === 1 ? 'one' : 'more', names }));
  return el('p', {}, el('small', {}, text, others && el('span', { class: 'others' }, others), ' ', link('parts-again', t('parts.again'), () => ask(ANSWER, 'parts-one-' + id))));
}

// Followed, its settings take the place of the folder in the panel, unless the person has gone to another page. The
// language shown goes with the first project, when none was chosen: its next brief already speaks it.
async function follow(path, taken) {
  const { language, languageSaved } = state.settings;
  if (!state.projects.length && !languageSaved) await post('/api/settings', { language });
  const { id } = await post('/api/project', { path });
  taken?.();
  await load();
  notify(t('notice.following', { project: projectOf(id)?.name ?? path }));
  if (projectOf(id) && readRoute().view === 'settings') choose('project', id, { passing: true });
}

// ---------- the notifications ----------

// How they stand depends on the permission this browser gave, not on the switch alone, which holds for every browser.
function bell() {
  const on = state.settings.taskNotifications;
  if (!canNotify() || ui.notificationsFail) return 'cannot';
  if (Notification.permission === 'denied') return on ? 'blockedOn' : 'blocked';
  if (on && Notification.permission !== 'granted') return 'notAllowed';
  return ui.notificationTried ? 'tried' : 'other';
}
const ring = (on) => setNotifications(on, { cannot: t('set.bell', { how: 'cannot' }) });
const giveTrial = safely(() => { tryNotification(t('set.trial'), t('set.bell', { how: 'cannot' })); draw(); });

// ---------- the page ----------

const OF = 'settings'; // what the fields of the page belong to
const set = (label, control, help, kind = 'set', ...under) => el('div', { class: kind }, label, control, el('small', {}, help), under);
const name = (text, id) => (id ? el('label', { for: id }, text) : el('span', {}, text));
const how = (key, setting, text = t('set.how')) => choosing(el('button', { class: 'link', id: 'how-' + key, 'aria-label': text + ': ' + setting }, text), 'more', key);

function mine() {
  const { activeDays, claudeLimits, taskNotifications, autoStart, language, languageSaved, talk } = state.settings, bells = bell();
  const [days, daysWrong] = savingField({ id: 'set-days', of: OF, inputmode: 'numeric', value: activeDays, save: (text, e) => {
    if (!/^\d+$/.test(text) || text < 1 || text > 365) throw new Error(t('settings.daysInvalid'));
    return saveField(e, '/api/settings', { activeDays: Number(text) });
  } });
  const [called, calledWrong] = savingField({ id: 'set-name', of: OF, autocomplete: 'given-name', value: state.user.name, save: (text, e) => saveField(e, '/api/settings', { name: text }) });
  return el('section', { class: 'set-mine' }, el('h2', {}, t('set.mine')),
    set(name(t('settings.name'), 'set-name'), called, [t('set.nameHelp', { called: talk.options.find((o) => o.id === 'name')?.level }), calledWrong]),
    set(name(t('language.title')), languages('set-language', languageSaved ? language : null), t(languageSaved ? 'set.languageHelp' : 'set.languageOpen'), 'set wide'),
    set(name(t('set.look')), looks('set-look'), t('set.lookHelp'), 'set wide'),
    set(name(t('set.stalled'), 'set-days'), days, [t('settings.days') + '.', daysWrong]),
    // A browser that cannot show them can still turn them off.
    set(name(t('settings.notifications')), flip('set-notifications', t('settings.notifications'), taskNotifications, ring, bells === 'cannot' && !taskNotifications),
      [t('set.bell', { how: bells }), ' ', how('bell', t('settings.notifications'), t('set.bellMore', { how: bells }))]),
    set(name(t('set.limits')), flip('set-limits', t('set.limits'), claudeLimits, (on) => changeSettings({ claudeLimits: on })), [t('set.limitsHelp'), ' ', how('limits', t('set.limits'))]),
    set(name(t('set.power')), flip('set-auto-start', t('set.power'), autoStart, (on) => changeSettings({ autoStart: on })), [t('set.powerHelp'), ' ', how('power', t('set.power'))]),
    speech());
}

// How Claude talks with the person: each option with the levels the server says there are (see plugin/method/talk.mjs), and
// under it what the one chosen does. The names of the options, of their levels and of what they do, in this order.
const TALK = {
  language: ['talk.language', 'talk.languages', 'talk.languageSays'],
  length: ['talk.length', 'talk.lengths', 'talk.lengthSays'],
  technical: ['talk.technical', 'talk.technicals', 'talk.technicalSays'],
  questions: ['talk.questions', 'talk.places', 'talk.questionsSays'],
  decides: ['talk.decides', 'talk.deciders', 'talk.decidesSays'],
};
const chooseTalk = (choices) => changeSettings({ talk: choices });
// "Another" language, chosen with none named yet: nothing is saved until the name is there, and going away leaves it as it was.
let naming = false;
addEventListener('hashchange', () => { naming = false; });
function pickLanguage(level) {
  naming = level === 'fixed' && !state.settings.talk.languageName;
  if (!naming) return chooseTalk({ language: level });
  draw();
  document.getElementById('set-talk-language-name')?.focus();
}
// The person's own rules, as they are written, titles too, since one can be a rule; without the comments, which Claude is not given.
const ownRules = () => uncommented(state.settings.rules).trim();
const rulesNow = () => (state.settings.rules === null ? 'unread' : ownRules() ? 'some' : 'none');
function speech() {
  const { options, languageName } = state.settings.talk;
  const row = ({ id, levels, level }) => {
    if (id === 'name') {
      const label = t('talk.name'), nameless = !state.user.name;
      return set(name(label), flip('set-talk-name', label, level === 'yes' && !nameless, (on) => chooseTalk({ name: on ? 'yes' : 'no' }), nameless), t('talk.nameSays', { level: nameless ? null : level }));
    }
    const [title, names, says] = TALK[id], language = id === 'language', now = language && naming ? 'fixed' : level;
    const [field, wrong] = language && now === 'fixed' ? savingField({ id: 'set-talk-language-name', of: OF, value: languageName, placeholder: t('talk.languageExample'), 'aria-label': t('talk.languageName'),
      save: async (text, e) => { await saveField(e, '/api/settings', { talk: { language: 'fixed', languageName: text } }); naming = false; } }) : [];
    return set(name(t(title)), segments('set-talk-' + id, t(title), now, levels.map((x) => [x, t(names, { level: x })]), language ? pickLanguage : (x) => chooseTalk({ [id]: x })),
      // Shown and not saved, it is the language with no name yet: the one before still holds.
      t(says, { level: now !== level ? 'naming' : now === 'zordon' && !state.settings.languageSaved ? 'unset' : now }), 'set wide', field, wrong);
  };
  return [el('h2', {}, t('talk.title')), el('small', {}, t('talk.when'), ' ', how('talk', t('talk.title'))), options.filter((o) => TALK[o.id] || o.id === 'name').map(row),
    set(name(t('rules.title')), how('rules', t('rules.title'), t('rules.see')), t('rules.says', { how: rulesNow() }), 'set wide')];
}

const row = (kind, key, id, { name, path, conversations }) => el('li', {}, choosing(el('button', { class: 'two', id }, el('b', {}, name), el('small', {}, path), el('small', { class: 'count' }, talks(conversations))), kind, key));
function projects() {
  const found = foundFolders();
  return el('section', { class: 'set-projects' }, el('h2', {}, t('settings.projects')),
    state.projects.length ? el('ul', {}, state.projects.map((p) => row('project', p.id, 'set-p-' + p.id, p))) : el('p', { class: 'none' }, t('settings.noProjects')),
    el('h3', {}, t('set.others')),
    !found ? el('p', { class: 'none' }, t('discover.searching'))
      : shared.unreadableFolders ? unreadFolders()
        : found.length ? shortList('set-folders', found.map((f) => row('folder', f.path, 'set-f-' + f.path, f)), 5, 'pane.others')
          : el('p', { class: 'none' }, t('discover.none')),
    el('h3', { id: 'set-path-title' }, t('guide.missing')),
    addingField({ id: 'set-path', of: OF, confirm: t('folder.add'), make: pathBox, beside: folderButton('set-path', OF), 'aria-labelledby': 'set-path-title', add: async (path, taken) => { checkPath(path); await follow(path, taken); } }),
    folderSays(),
    el('small', { class: 'after' }, t('files.note')));
}

const view = () => [el('header', { class: 'set-head' }, el('h1', {}, t('view.settings'))), el('div', { class: 'set-columns' }, mine(), projects()),
  el('footer', { class: 'foot' }, choosing(el('button', { id: 'set-turn-off' }, el('b', {}, t('settings.turnOff'))), 'off', 'zordon'))];

// The first project, or the first folder there is to follow; with neither, how Zordon turns on. Nothing yet while the
// folders are being read, or what is chosen meanwhile would stay.
function first() {
  if (state.projects.length) return { kind: 'project', key: state.projects[0].id };
  const found = foundFolders();
  return found?.length ? { kind: 'folder', key: found[0].path } : shared.discovered === null ? null : { kind: 'more', key: 'power' };
}

// ---------- the panel of a project ----------

let here = { of: null, asking: null }; // what the panel is asking about: 'leave', ANSWER, or the id of an area
const part = (id, label, ...inside) => el('div', { class: 'part' }, el('label', { for: id }, label), inside);

function area(p, a, of, ask) {
  const id = 'area-' + a.id, save = (fields, e) => saveField(e, '/api/area', { project: p.id, id: a.id, ...fields });
  const [called, calledWrong] = savingField({ id: id + '-name', of, value: a.name, 'aria-label': t('area.name'), save: (text, e) => save({ name: text }, e) });
  const [known, knownWrong] = savingField({ id: id + '-words', of, value: (a.keywords ?? []).join(', '), placeholder: a.name.toLowerCase(), 'aria-label': t('set.areaWords', { area: a.name }),
    save: (text, e) => save({ keywords: text.split(',').map((x) => x.trim()).filter(Boolean) }, e) });
  // One the project declares keeps the name it has there: only its words are chosen here.
  if (a.declared) return el('div', { class: 'pair' }, el('span', { class: 'told-name' }, a.name), known, knownWrong);
  const label = t('area.deleteLabel', { area: a.name });
  return [el('div', { class: 'pair' }, called, known, el('button', { class: 'cut', id, title: label, 'aria-label': label, 'aria-expanded': String(here.asking === a.id),
    onclick: () => ask(here.asking === a.id ? null : a.id, here.asking === a.id ? id : id + '-no') }, icon('cross')), calledWrong, knownWrong),
  here.asking === a.id && erase({ id, question: t('area.confirmDelete', { area: a.name }), does: t('set.areaYes'), asking: true, ask: () => ask(null, id), yes: safely(async () => {
    await post('/api/area', { project: p.id, id: a.id, delete: true });
    await load();
    notify(t('notice.areaDeleted'));
  }) })];
}

// How Claude works in this project: every choice the server says there is (see workShown in server.mjs), with the one that
// holds. They are in the project's manifest, where a click writes them. Where Zordon does not write, as with no manifest yet, one
// it cannot read or one of a folder above, they are only read, and the person asks Claude, with this request. The name of each
// choice, the words of its levels, what the one chosen does, and its levels in the order they are shown.
const WORK = {
  reviewer: ['work.reviewer', 'work.reviewers', 'work.reviewerSays', ['agent', 'nobody', 'named']],
  commits: ['work.commits', 'work.committers', 'work.commitsSays', ['alone', 'asked']],
  'commit-language': ['work.language', 'work.languages', 'work.languageSays', ['english', 'project']],
  comments: ['work.comments', 'work.commented', 'work.commentsSays', ['explained', 'essential']],
  'old-data': ['work.data', 'work.kept', 'work.dataSays', ['real', 'test']],
  scale: ['work.scale', 'work.scales', 'work.scaleSays', ['personal', 'large']],
};
const levelName = (id, level, value) => t(WORK[id][1], { level, value: capitalize(value ?? 'codex') });
// The same choice where it is told and not made: "Chi salva i commit: solo se lo chiedi".
export const chosenWork = ({ option, level, value }) => `${t(WORK[option][0])}: ${levelName(option, level, value)}`;
const chooseWork = (p, option) => async (level) => {
  try { await post('/api/work', { project: p.id, option, level }); await load(); } catch (e) { notify(e.message); draw(); }
};
function works(p) {
  const { name: project, path, work, git } = p;
  if (!work) return null;
  const { state: how, from } = work, options = work.options.filter((o) => WORK[o.id]), writes = Boolean(git) && options.some((o) => o.free);
  const says = t('work.says', { how: how === 'ok' && !options.some((o) => o.chosen) ? 'usual' : how }), told = ['unknown', 'broken'].includes(how);
  // The button of a reviewer of one's own says the name it writes: `named` when that is not the one that holds.
  const row = ({ id, level, value, named, unread, free }) => {
    const [title, , does, levels] = WORK[id];
    return set(name(t(title)), segments('work-' + id, t(title), unread ? null : level, levels.map((x) => [x, capitalize(levelName(id, x, x === 'named' ? named ?? value : value)), { disabled: !free }]), chooseWork(p, id)),
      unread ? capitalize(t('work.forNow')) + ': ' + levelName(id, level, value) + '.' : free ? t(does, { level, value: capitalize(value ?? 'codex') }) : t('work.askReviewer'), 'set wide');
  };
  return el('section', { class: 'its-work' }, heading(t('work.title')),
    writes && el('small', {}, t('work.when')),
    told ? el('p', { class: 'told' }, light('waiting'), el('span', {}, says)) : !writes && el('small', {}, says),
    from && el('small', {}, t('work.from', { folder: from })),
    writes ? options.map(row) : [el('dl', {}, options.map(({ id, level, value, chosen, unread }) => fact(t(WORK[id][0]), el('span', { class: 'whole' }, levelName(id, level, value)),
      (chosen || unread) && el('small', {}, t(chosen ? 'work.chosen' : 'work.forNow'))))), el('small', {}, t('work.holds'))],
    (!writes || told || options.some((o) => !o.free)) && el('p', { class: 'commands' }, link('work-copy', t('action.copyRequest'),
      copyText(t('work.request', { how, project, folder: from ?? path }), t('notice.requestCopied', { project })))));
}
const REGISTER_FIELDS = { bug: 'bugs', proposal: 'proposals' };
// The files a project keeps something in, each { file, name }: as the text of a field, or told, the name first where the file has one.
const inOne = (files) => files.map((x) => x.file).join(', ');
const told = (id, title, files) => el('div', { class: 'said', id }, el('label', {}, t(title)), files.map(({ file, name = file }) => el('p', {}, name, name !== file && el('small', {}, file))));
function projectPanel(id) {
  const p = projectOf(id);
  if (!p) return null;
  if (here.of !== id) here = { of: id, asking: null };
  const of = 'project ' + id, save = (fields, e) => saveField(e, '/api/project', { id, ...fields });
  const places = Object.keys(REGISTER_FIELDS).filter((kind) => !p.placesFrom[kind]); // those the person says here
  const ask = (asking, focus) => { here.asking = asking; draw(); document.getElementById(focus)?.focus(); };
  return {
    state: t('set.followed'),
    name: el('h2', {}, el('span', { class: p.name.length > 44 && 'long' }, p.name)),
    where: p.path,
    body: [
      lacks(p),
      p.apart && (here.asking === ANSWER ? partsQuestion({ ...p, parts: p.apart.parts }) : saidApart(p, ask)),
      part('project-name', t('settings.nameLabel'), savingField({ id: 'project-name', of, value: p.name, save: (text, e) => save({ name: text }, e) })),
      // Where the manifest of the project says it, the page only shows it: Claude and the checks go by that file too.
      (p.plansFrom || p.placesFrom.bug || p.placesFrom.proposal) && el('div', { class: 'part' }, p.plansFrom && told('project-plans-said', 'project.plans', [{ file: p.plans }]),
        p.placesFrom.bug && told('project-bugs-said', 'project.bugs', p.bugs), p.placesFrom.proposal && told('project-proposals-said', 'project.proposals', p.proposals), el('small', {}, t('set.plansFrom'))),
      !p.plansFrom && part('project-plans', t('project.plans'), savingField({ id: 'project-plans', of, value: p.plans, placeholder: t('set.plansNone'), save: (text, e) => {
        if (/^[~/]/.test(text) || text.split('/').includes('..')) throw new Error(t('set.plansWrong'));
        return save({ plans: text }, e);
      } }), el('small', {}, t('set.plansHelp'))),
      // The server says what is wrong with a path, under its field.
      ...places.map((kind, i) => part('project-' + REGISTER_FIELDS[kind], t('project.' + REGISTER_FIELDS[kind]), savingField({ id: 'project-' + REGISTER_FIELDS[kind], of, value: inOne(p[REGISTER_FIELDS[kind]]), save: (text, e) => save({ [REGISTER_FIELDS[kind]]: text }, e) }),
        i === places.length - 1 && el('small', {}, t('set.filesHelp'), ' ', choosing(el('button', { class: 'link', id: 'project-bring' }, t('bring.elsewhereBoth')), 'bring', id + '|both')))),
      // What an area is, then what the person does with the fields below, each named above its column, then whose the names are.
      el('section', { class: 'its-areas' }, heading(t('project.areas'), p.areas.length || null), el('small', { class: 'says' }, t('set.areasWhat')),
        el('small', { class: 'says' }, t(p.areas.length ? 'set.areasHelp' : 'set.areasNone')), p.areas.some((a) => a.declared) && el('small', { class: 'says' }, t('set.areasSaid')),
        p.areas.length > 0 && el('div', { class: 'pair heads', 'aria-hidden': 'true' }, el('small', {}, t('set.areaHead')), el('small', {}, t('set.wordsHead'))),
        p.areas.map((a) => area(p, a, of, ask)),
        addingField({ id: 'project-area', of, placeholder: t('set.areaNew'), 'aria-label': t('area.new'), add: async (text, taken) => {
          await post('/api/area', { project: id, name: text });
          taken();
          await load();
          notify(t('notice.areaAdded', { area: text }));
        } })),
      works(p),
      erase({ id: 'project-leave', label: t('set.leave', { project: p.name }), question: t('set.leaveAsk', { project: p.name }), does: t('set.leaveYes'), asking: here.asking === 'leave',
        ask: (on, focus) => ask(on ? 'leave' : null, focus), yes: safely(async () => {
          await post('/api/project', { id, remove: true });
          here.asking = null;
          shared.discovered = null; // its folder is among the others again
          await load();
          notify(t('notice.unfollowed', { project: p.name }));
        }) }),
    ],
    act: { label: t('action.toProject', { project: p.name }), run: () => { location.hash = '#/p/' + id; } },
  };
}

// ---------- the other panels ----------

function folderPanel(path) {
  const f = foundFolders()?.find((x) => x.path === path);
  return f && {
    state: t('set.notFollowed'), name: el('h2', {}, el('span', { class: f.name.length > 44 && 'long' }, f.name)), where: f.path,
    body: [el('p', {}, t('set.foundText')), el('p', {}, t('files.note')), el('dl', {}, fact(t('pane.conversations'), String(f.conversations)), fact(t('set.latest'), ago(f.latest)))],
    act: { label: t('discover.followLabel', { project: f.name }), run: safely(() => follow(path)) },
  };
}

const list = (...items) => el('ul', {}, items.filter(Boolean).map((x) => el('li', {}, x)));
const RULES_FILE = '~/.claude/CLAUDE.md'; // as Claude Code's guide calls it on every system
const HOWS = {
  bell: () => {
    const bells = bell(), blocked = bells === 'blocked' || bells === 'blockedOn', on = state.settings.taskNotifications;
    if (bells === 'cannot') {
      return { title: t('settings.notifications'), body: [el('p', {}, t('set.bellHow')), heading(t('set.bellMore', { how: 'cannot' })), el('p', {}, t('set.bellElsewhere'))],
        act: { label: t('set.copyAddress'), icon: 'copy', run: copyText(location.href.split('#')[0] + '#/settings', t('set.addressCopied')) } };
    }
    return { title: t('settings.notifications'), body: [el('p', {}, t('set.bellHow')),
      blocked && [heading(t('set.bellMore', { how: 'blocked' })), list(t('set.bellInChrome'), onMac() && t('set.bellInSafari'))],
      heading(t('set.bellArrive')), list(t('set.bellOpen'), t('set.bellPlugin'), t('set.bellStyle')), el('p', {}, t('set.bellTwice'))],
    act: blocked ? { label: t('action.retry'), run: () => ring(true) }
      : Notification.permission === 'granted' ? { label: t('set.bellTry'), run: giveTrial }
        : { label: t(on ? 'settings.notificationsAsk' : 'set.bellTurnOn'), run: () => ring(true) } };
  },
  limits: () => ({ title: t('set.limits'), body: [el('p', {}, t('set.limitsHow')), el('p', {}, t('set.limitsCodex'))] }),
  talk: () => ({ title: t('talk.title'), body: [el('p', {}, t('talk.howWhen')), el('p', {}, t('talk.howWins')), el('p', {}, t('talk.howKept')),
    heading(t('talk.howNames')), el('p', {}, t('talk.howTitles')), el('p', {}, t('talk.howClaudeCode'))] }),
  // What a personal rule is, with an example, and where they are kept; the ones there are; how one is added, in steps.
  rules: () => ({ state: t('talk.title'), title: t('rules.title'), body: [el('p', {}, t('rules.what')), el('p', {}, t('rules.where', { file: RULES_FILE })),
    heading(t('rules.now')), rulesNow() === 'some' ? el('div', { class: 'prose', id: 'own-rules' }, prose(ownRules())) : el('p', {}, t('rules.nowSays', { how: rulesNow() })),
    heading(t('rules.add')), el('ol', { id: 'rules-steps' }, [t('rules.stepCopy'), t('rules.stepPaste'), t('rules.stepYes')].map((text, i) => el('li', { value: String(i + 1) }, text))),
    el('p', {}, t('rules.noIdea')), el('p', {}, t('rules.tell'))],
  act: { label: t('rules.copy'), icon: 'copy', hint: t('pane.paste'), run: copyText(t('rules.prompt', { file: RULES_FILE }), t('rules.copied')) } }),
  power: () => ({ title: t('settings.power'), body: [el('p', {}, t('set.powerHow', { how: turnsOn(), folder: state.settings.folder })), el('p', {}, t('set.powerStays'))] }),
};
// What turns Zordon on again: by itself, or the person, in the way their computer has.
const turnsOn = () => (state.settings.autoStart ? 'auto' : onMac() ? 'mac' : 'other');
function howPanel(key) {
  const { state: under = t('set.how'), title, body, act } = HOWS[key]?.() ?? {};
  return title && { state: under, name: el('h2', {}, title), body: el('div', { class: 'prose' }, body), act };
}

// Turning off asks first, in the panel. The button is not disabled while it works: it would lose the focus.
const offPanel = () => ({
  state: t('set.onNow'), name: el('h2', {}, t('set.offAsk')),
  body: [el('p', {}, t('set.offText')), el('p', {}, t('set.offAgain', { how: turnsOn(), folder: state.settings.folder }))],
  act: { label: t(shared.power === 'on' ? 'settings.turnOff' : 'settings.turningOff'), hint: '', run: () => turnOff(drawOff) },
});

export const settingsPage = { view, first, panels: { project: projectPanel, folder: folderPanel, more: howPanel, off: offPanel, bring: bringPanel } };
