// The page of a project: what is under way, what waits for the person, and the three lists of what no conversation has
// touched yet, the notes, the bugs and the proposals, each with the line where one writes the next. It scrolls as one.

import { el, icon } from './dom.mjs';
import { t, words, DAY, capitalize, noFinalStop, ago, dayShort, formatDollars, formatTokens } from './words.mjs';
import { state, projectOf, readRoute } from './data.mjs';
import { post, notify, safely } from './requests.mjs';
import { composing, giveBack } from './drafts.mjs';
import { takeBack } from './saves.mjs';
import { load, loadShown } from './load.mjs';
import { draw } from './draw.mjs';
import { readyRestarts, waitsOf } from './actions.mjs';
import { REGISTERS, SEVERITIES, tag, tagOf, bugOrder, refsOf, rowRef, saveNote, writesHere, notWritten, registerProblem } from './registers.mjs';
import { light } from './bars.mjs';
import { choose, choosing, isChosen } from './panel.mjs';
import { fact, about, link, cutAt, choice, writing } from './fields.mjs';
import { isActive, rootGoals, whenDue } from './goals.mjs';
import { chosenWork } from './settings.mjs';
import { shownTitle, toFix, rowPanel, namelessPanel, notesPanel, bringPanel } from './entry.mjs';

const SHOWN = { doing: 4, stalled: 4, column: 8, shelf: 40 }; // how many entries each list shows, before the rest is asked for

// ---------- what the page holds ----------

// The heavier a task the higher, as the server weighs it; at the same weight the latest first.
const byWeight = (a, b) => b.score - a.score || (b.last || b.created || '').localeCompare(a.last || a.created || '');
const latestFirst = (a, b) => (b.last || b.created || '').localeCompare(a.last || a.created || '');
// The tasks of the area on screen, by status. An area that no longer exists shows them all.
function tasksOf(p, route) {
  const area = route.area === '-' || p.areas.some((a) => a.id === route.area) ? route.area : null;
  const inArea = p.tasks.filter((f) => area == null || (area === '-' ? !f.area : f.area === area));
  const of = (status) => inArea.filter((f) => f.status === status);
  // As the server's list has them (see buildAgenda): not the plans of what is done or set aside, and one for each file, of
  // the task that list names.
  const named = new Set(state.agenda.filter((v) => v.kind === 'plan' && v.project === p.id).map((v) => v.key));
  const behind = inArea.filter((f) => f.check.length > 0 && !['done', 'paused'].includes(f.status)).sort((a, b) => named.has(b.key) - named.has(a.key) || byWeight(a, b))
    .filter((f, i, all) => all.findIndex((x) => x.file === f.file) === i);
  // What is still to start is of two kinds, which never mix: the notes the person wrote, which stay notes until work
  // begins on them, and the work already decided, a plan above all, which only waits for the person to start it.
  const todo = of('todo').sort(byNews);
  return { area, doing: of('doing').sort(byWeight), waiting: of('waiting').sort(byWeight), stalled: of('stalled').sort(byWeight),
    behind, notes: todo.filter(isNote), ready: todo.filter((f) => !isNote(f)), paused: of('paused').sort(latestFirst), done: of('done').sort(latestFirst) };
}
const isNote = (f) => f.manual && !f.plan && !f.file;
// What has a history first, a task set back here or a plan, by weight; then the notes, the newest first.
const touched = (f) => !f.manual || f.conversations > 0;
const byNews = (a, b) => touched(b) - touched(a) || (touched(a) ? byWeight(a, b) : (b.created || '').localeCompare(a.created || ''));

const taskOf = (p, f) => p.id + '|' + f.key;
const entryOf = (p, f, attrs, ...inside) => choosing(el('button', { id: 'at-' + taskOf(p, f), ...attrs }, inside), 'task', taskOf(p, f));
// "today", "yesterday", "on 24 Dec": the day of a moment, short, beside what happened in it.
const dayName = (iso) => dayShort(new Date(iso));
const dayParams = (iso) => ({ day: new Date(iso).getDate(), date: dayName(iso) });
const dayOf = (iso) => (new Date().setHours(0, 0, 0, 0) - new Date(iso).setHours(0, 0, 0, 0) < 1.5 * DAY ? ago(iso) : { code: 'time.on', params: dayParams(iso) });
// A list of entries, the first ones and then the rest on request.
const list = (key, entries, length, others, row) => { const [first, more] = cutAt(key, entries, length, others); return [el('ul', {}, first.map((x) => el('li', {}, row(x)))), more]; };

// ---------- In corso and Tocca a te ----------

const line = (name, ...says) => [el('span', { class: 'name' }, name), el('span', { class: 'says' }, says)];
const labelOf = (p, f) => el('span', {}, tagOf(p, f), f.label);
// Of where the work is, the last sentence, which says what is missing; all of it is in the panel. A full stop ends a
// sentence when a capital letter follows, or an abbreviation would; and two words alone take the sentence before along.
function lastSentence(text) {
  const all = text.trimEnd(), starts = [...all.matchAll(/[.!?] (?=[\u00ab\u201c"]?\p{Lu})|; (?=\S)/gu)].map((m) => m.index + m[0].length);
  return capitalize(all.slice(starts.findLast((i) => all.slice(i).split(/\s+/).length > 2) ?? 0));
}
function workRow(p, f) {
  const talk = f.lastConversation?.title, said = f.where ? lastSentence(f.where.text) : talk && talk !== f.label ? talk : null;
  return entryOf(p, f, { class: 'line work' }, line([light('doing'), labelOf(p, f)], el('span', {}, said),
    el('small', {}, readyRestarts(f).length > 0 ? t('board.ready') : f.last && t('board.lastTime', { when: dayOf(f.last) }))));
}
// What a task still to start says beside its name: when it was noted, or last worked on, or how far its plan is.
const startSays = (f) => (f.manual && !f.conversations ? f.created && t('board.noted', { when: dayOf(f.created) })
  : f.last ? t('board.lastTime', { when: dayOf(f.last) }) : f.plan?.total > 0 && t('pane.batches', { count: f.plan.done, total: f.plan.total }));
// A task ready to start, drawn as one under way is: its light, its name, what the panel says of it, in its last sentence, which
// for a plan is the batch that starts next, and on the right how far its plan is or when it was last worked on.
function startRow(p, f) {
  const talk = f.lastConversation?.title, step = f.nextStep && [f.nextStep.code, f.nextStep.title].filter(Boolean).join(' ');
  const said = f.where ? lastSentence(f.where.text) : talk && talk !== f.label ? talk : step ? t('pane.startsBatch', { batch: noFinalStop(step) }) : null;
  return entryOf(p, f, { class: 'line ready' }, line([light('todo'), labelOf(p, f)], el('span', {}, said), el('small', {}, startSays(f))));
}
function yours(p, { waiting, stalled, behind, ready }) {
  const waits = waiting.map((f) => entryOf(p, f, { class: 'line' }, line([light('waiting'), labelOf(p, f)], waitsOf(f).join(' ') || t('board.waits'))));
  const reviews = p.reviews.length > 0 && el('div', { class: 'line' }, line([light('review'), el('span', {}, t('board.reviews', { count: p.reviews.length }))],
    el('span', { class: 'refs' }, p.reviews.map((r) => choosing(el('button', { id: 'at-review-' + r.sessionId, title: r.title }, r.id || r.title), 'review', p.id + '|' + r.sessionId)))));
  const plans = behind.map((f) => choosing(el('button', { class: 'line', id: 'at-behind-' + taskOf(p, f) }, line([light(f.status), labelOf(p, f)], t('board.behind'))), 'behind', taskOf(p, f)));
  const still = stalled.length > 0 && el('div', { class: 'line' }, line([light('stalled'), el('span', {}, t('board.stalled', { count: stalled.length }))],
    el('div', { class: 'stuck' }, list('stalled|' + p.id, stalled, SHOWN.stalled, 'pane.moreOthers', (f) => entryOf(p, f, {}, labelOf(p, f), el('small', {}, f.last && t('time.since', dayParams(f.last))))))));
  // The work decided and not started waits for the person, who starts it from its panel: each in a line of its own, as every task that waits.
  const start = ready.map((f) => startRow(p, f));
  const all = [waits, reviews, plans, start, still].flat().filter(Boolean);
  return all.length ? all : el('p', { class: 'none' }, t('zone.yoursEmpty'));
}

// ---------- the three lists ----------

// The line where one writes the next note of a list: Enter adds it, with `save`, which gives what to choose then (at), and
// for what is written in a file of the project the words that say so, with how it is taken back (said, undo). The Enter that confirms the text of an input method is
// not one (B47). The note just added is shown beside, while the line keeps the focus for the next; with another note being
// typed in it already, with another page or project on the screen by then, or in a narrow window, where the panel would cover the
// page, a message says it instead.
const wide = matchMedia('(min-width: 1100px)');
const jot = (p, id, hint, save) => el('label', { class: 'jot' }, icon('plus'), el('input', { id, class: 'field', placeholder: hint, 'aria-label': hint, autocomplete: 'off', 'data-draft-of': p.id,
  onkeydown: (e) => { if (e.key === 'Enter' && !composing(e)) { e.preventDefault(); add(p, e.target, save); } } }));
const add = safely(async (p, input, save) => {
  const typed = input.value, made = await saveNote(p, input, save);
  if (!made) return;
  const line = document.getElementById(input.id), beside = wide.matches && line?.dataset.draftOf === p.id && !line.value.trim();
  if (beside) choose(...made.at);
  // Taken back, the words go to the line again, to be put right.
  if (made.said) notify(made.said, takeBack(made.undo, () => {
    giveBack(input, typed);
    if (isChosen(...made.at)) history.back(); // to what was chosen before it
  }));
  else if (!beside) notify(t('notice.noted'));
});
const saveTask = (p, fields) => async (title) => ({ at: ['task', p.id + '|' + (await post('/api/manual-task', { project: p.id, title, ...fields })).key] });
// A bug or a proposal is written at once in its file, with its number. When it cannot be now, it waits as a note, and its
// panel says why.
const saveEntry = (p, kind) => async (title) => {
  // The file the page shows goes with it: one the project has changed since is not written in another without a word.
  const held = p.registers[kind], { key, numbers, file, undo, why } = await post('/api/entry', { project: p.id, kind, title, ...(!held.files && { file: held.file }) });
  if (why) notWritten.set(p.id + '|' + key, why);
  return key ? { at: ['row', rowRef(p, 'note:' + key)] } : { at: ['row', rowRef(p, kind + ':' + numbers[0])], undo,
    said: t('notice.written', { ref: REGISTERS[kind].letter + numbers[0], file }) };
};

// A column: its name with how many it holds and its line, which stay on top while it is read; then its entries in groups,
// [{ title, link, entries, row }], whose title is what they have in common. The first entries show, whatever their
// group, and the rest on request. says: what there is to know of the whole list, and leads, where one goes from there.
function column({ p, id, name, count, extra, jotted, says, leads, groups, others }) {
  const all = groups.flatMap((g) => g.entries.map((x, i) => ({ g, x, opens: i === 0 }))), [seen, more] = cutAt(id + '|' + p.id, all, SHOWN.column, others);
  return el('section', { class: 'col', 'aria-labelledby': 'col-' + id },
    el('div', { class: 'cap' }, el('header', {}, light(id), el('h3', { id: 'col-' + id }, name), el('small', {}, String(count)), extra && el('small', { class: 'extra' }, extra)), jotted),
    [says].flat().filter(Boolean).map((text) => el('p', { class: 'none' }, text)),
    leads && el('p', { class: 'elsewhere' }, leads),
    el('ul', {}, seen.map(({ g, x, opens }) => [opens && g.title && el('li', { class: 'group' }, el('h4', {}, g.title, ' ', el('span', {}, String(g.entries.length))), g.link), el('li', {}, g.row(x))])),
    more);
}

function notesColumn(p, { notes: todo, area }) {
  const said = startSays;
  return column({ p, id: 'todo', name: t('column.notes'), count: todo.length, others: 'pane.moreOthers', says: !todo.length && t('column.notesEmpty'),
    jotted: jot(p, 'new-task', t('quick.note'), saveTask(p, area ? { area: area === '-' ? '' : area } : {})),
    groups: [{ entries: todo, row: (f) => entryOf(p, f, {}, tagOf(p, f), f.label, said(f) && el('small', {}, said(f))) }] });
}

// Why a list is empty although its file may hold entries.
const REASONS = { missing: 'board.missing', outside: 'board.outside', tooBig: 'board.tooBig' };
const reasonOf = (register) => t(REASONS[register.state] ?? 'board.unreadable', { file: register.file });

// The bugs or the proposals: first what nobody has studied yet, the latest on top, where whoever has just written it looks for it
// (B145); then what asks something of the person, the notes to register, the rows to put right in the
// file, the entries whose task is done; then the bugs by severity and the proposals by section. One already started is a
// task, and stands above; the list says how many have.
const LISTS = {
  bug: { id: 'bug', others: 'pane.moreOthers', started: 'board.startedBugs', registerAll: 'item.registerBugs' },
  proposal: { id: 'idea', others: 'pane.others', started: 'board.startedProposals', registerAll: 'item.registerProposals' },
};
function registerColumn(p, kind) {
  const k = LISTS[kind], register = p.registers[kind], rows = register.rows ?? [], notes = register.notes ?? [], refs = refsOf(kind, rows);
  const nameless = rows.filter((x) => x.number == null), open = rows.filter((x) => !x.task);
  if (kind === 'bug') open.sort(bugOrder);
  const row = (x) => (x.number == null ? choosing(el('button', { id: `at-${kind}-${nameless.indexOf(x)}` }, shownTitle(x)), 'nameless', [p.id, kind, nameless.indexOf(x)].join('|'))
    : choosing(el('button', { id: 'at-' + rowRef(p, refs.get(x)) }, tag(kind, x), shownTitle(x), x.in && el('small', {}, x.in)), 'row', rowRef(p, refs.get(x))));
  const calm = open.filter((x) => !toFix(x) && !x.doneTask), count = notes.length + open.length, started = rows.length - open.length;
  const all = notes.length > 1 && (writesHere(register) || (register.state === 'ok' && register.registerAll > 0));
  const groups = [
    { title: t('board.toAssess'), entries: calm.filter((x) => x.toAssess).sort((a, b) => b.number - a.number), row },
    { title: t('board.toRegister'), entries: notes, row: (n) => choosing(el('button', { id: 'at-' + rowRef(p, 'note:' + n.key) }, n.title), 'row', rowRef(p, 'note:' + n.key)),
      link: all && choosing(el('button', { class: 'link', id: 'register-all-' + kind }, t(k.registerAll, { count: notes.length })), 'notes', p.id + '|' + kind) },
    { title: t('board.toFix'), entries: open.filter(toFix), row },
    { title: t('board.doneOpen'), entries: open.filter((x) => !toFix(x) && x.doneTask), row },
    ...(kind === 'bug' ? Object.keys(SEVERITIES).map((s) => ({ title: capitalize(t('board.severity', { severity: t(SEVERITIES[s]) })), entries: calm.filter((x) => x.severity === s), row }))
      : [{ title: t('board.toBuild'), entries: calm.filter((x) => x.section !== 'verify' && !x.toAssess), row }, { title: t('board.toVerify'), entries: calm.filter((x) => x.section === 'verify'), row }]),
  ];
  // Of more files, one that cannot be read is said while the others show; one that is not there yet is made with its first entry.
  const unread = register.state === 'ok' ? (register.files ?? []).filter((f) => !['ok', 'missing'].includes(f.state)) : [], odd = [register, ...unread].some((f) => f.state === 'malformed');
  // Whoever has nothing here may have a list elsewhere; one that is here and Zordon cannot read, Claude can put right.
  const bring = (register.fresh || odd) && choosing(el('button', { class: 'link', id: 'bring-' + kind }, odd ? t('bring.fix') : t('bring.elsewhere', { kind })), 'bring', p.id + '|' + kind);
  return column({ p, id: k.id, name: t(REGISTERS[kind].column), count, extra: started > 0 && t(k.started, { count: started }), others: k.others, groups, leads: bring,
    says: register.state === 'malformed' ? t('bring.unread', { file: register.file }) : register.state !== 'ok' ? t('board.stays', { reason: reasonOf(register) })
      : [...unread.map((f) => (f.state === 'malformed' ? t('bring.unreadOne', { file: f.file }) : registerProblem(f))), !count && !unread.length && t(kind === 'bug' ? 'column.bugsEmpty' : 'board.noProposals')],
    jotted: jot(p, 'new-' + kind, t(REGISTERS[kind].quick), saveEntry(p, kind)) });
}

// ---------- the page ----------

// Its name, its plans and its areas are changed among the settings of the project.
const settingsOf = (p, id, name) => el('button', { id, onclick: () => choose('project', p.id, { base: '#/settings' }) }, name);
function areasOf(p, area) {
  if (!p.areas.length) return null;
  const open = p.tasks.filter((f) => f.status !== 'done'), base = '#/p/' + p.id;
  const chip = (id, name, tasks, at) => el('a', { id: 'area-' + (id ?? 'all'), href: at, 'aria-current': id === area ? 'true' : null }, name, ' ', el('b', {}, String(tasks.length)));
  return el('nav', { class: 'areas', 'aria-label': t('area.of', { project: p.name }) }, chip(null, t('area.all'), open, base),
    p.areas.map((a) => chip(a.id, a.name, open.filter((f) => f.area === a.id), `${base}/a/${a.id}`)), chip('-', t('area.none'), open.filter((f) => !f.area), base + '/a/-'), settingsOf(p, 'at-areas', t('board.areas')));
}
const written = (p) => p.written.flatMap((g) => g.files);
// git counts a folder it does not know as one, whatever it holds: the files Zordon wrote are at least so many.
const unsaved = (p) => {
  const { git } = p, files = git && Math.max(git.uncommitted, written(p).length);
  return git ? [git.unpushed && t('board.unpushed', { count: git.unpushed }), files && t('board.uncommitted', { count: files })].filter(Boolean).join(', ') : '';
};

// Under the name, the goals the project leads to: the active ones, the soonest first, each opening its panel. The word that
// changes them keeps its id where there is none: the focus finds it again.
function leadsLine(p) {
  const goals = rootGoals().filter((o) => isActive(o) && p.goals.includes(o.id)), ask = t('board.whichGoals');
  const change = (label, attrs) => choosing(el('button', { class: 'link quiet', id: 'which-goals', ...attrs }, label), 'leads', p.id);
  return el('p', { class: 'leads' }, !goals.length ? change(ask) : [el('small', {}, t('pane.goal')),
    goals.map((o) => choosing(el('button', { id: 'to-' + o.id }, el('b', {}, o.title), ' ', el('small', {}, whenDue(o))), 'aim', o.id)),
    change(t('board.changeGoals'), { 'aria-label': t('board.changeGoals') + ': ' + ask })]);
}

function view(route) {
  const p = projectOf(route.project);
  if (!p) return [el('h1', {}, t('project.notFound')), el('p', { class: 'lead' }, t('board.notHere'))];
  if (ticks.of !== p.id) ticks = { of: p.id, on: new Map(), sending: false };
  const tasks = tasksOf(p, route), { area, doing, paused, done } = tasks;
  const shelf = (status, name, tasksIn) => tasksIn.length > 0 && choosing(el('button', { id: 'shelf-' + status }, name, ' ', el('b', {}, String(tasksIn.length))), 'shelf', p.id + '|' + status);
  return el('div', { class: 'project' },
    el('div', { class: 'upper' },
      el('header', { class: 'who' }, el('h1', {}, p.name), el('small', {}, unsaved(p), written(p).length > 0 && [unsaved(p) && ', ',
        choosing(el('button', { class: 'link', id: 'at-written' }, t('board.written', { count: written(p).length })), 'written', p.id)]), leadsLine(p)),
      el('section', { class: 'band', 'aria-labelledby': 'band-doing' }, el('div', { class: 'who' }, el('h2', { id: 'band-doing' }, t('zone.now')), areasOf(p, area)),
        doing.length ? list('doing|' + p.id, doing, SHOWN.doing, 'pane.moreOthers', (f) => workRow(p, f))
          : el('p', { class: 'none' }, !p.tasks.length && p.loose > 0 ? t('board.loose', { count: p.loose }) : t('board.nothing'))),
      el('section', { class: 'band', 'aria-labelledby': 'band-yours' }, el('h2', { id: 'band-yours' }, t('zone.yours')), yours(p, tasks))),
    el('section', { class: 'tray', 'aria-labelledby': 'band-start' }, el('h2', { id: 'band-start' }, t('zone.start')),
      el('div', { class: 'trio' }, notesColumn(p, tasks), Object.keys(LISTS).map((kind) => registerColumn(p, kind)))),
    el('footer', { class: 'foot' }, shelf('done', t('project.done'), done), shelf('paused', t('status.paused'), paused),
      choosing(el('button', { id: 'at-spend' }, p.conversations ? t('project.conversations', { count: p.conversations }) : t('board.noConversations'), p.usage.token > 0 && ', ' + formatDollars(p.usage.dollars)), 'spend', p.id),
      el('span', { class: 'path' }, p.path), settingsOf(p, 'at-settings', t('board.settings'))));
}

// What the page chooses by itself: the first work under way whose prompt is ready, or the first there is; with nothing to
// do, what the project costs; with no conversation yet, how one begins.
function first(route) {
  const p = projectOf(route.project);
  if (!p) return { kind: 'nowhere', key: route.project };
  const { doing, waiting, stalled, ready, notes } = tasksOf(p, route), f = doing.find((x) => readyRestarts(x).length) ?? [...doing, ...waiting, ...ready, ...stalled, ...notes][0];
  return f ? { kind: 'task', key: taskOf(p, f) } : { kind: p.conversations ? 'spend' : 'begin', key: p.id };
}

// ---------- the panels of the page itself ----------

const inName = (p) => el('a', { href: '#/p/' + p.id }, p.name);

// The tasks done, or set aside: they stay here, and open as every other.
function shelfPanel(key) {
  const [project, status] = key.split('|'), p = projectOf(project), tasks = p && tasksOf(p, readRoute())[status];
  if (!tasks?.length) return null;
  return { state: [light(status), t('board.tasks', { count: tasks.length })], name: el('h2', {}, t(status === 'done' ? 'project.done' : 'status.paused')), where: inName(p),
    body: [list('shelf|' + key, tasks, SHOWN.shelf, 'pane.moreOthers', (f) => el('button', { class: 'row', id: 'shelf-' + taskOf(p, f), onclick: () => choose('task', taskOf(p, f)) },
      labelOf(p, f), el('small', {}, f.last && dayName(f.last))))] };
}

function spendPanel(key) {
  const p = projectOf(key);
  if (!p) return null;
  const { token, dollars, unpriced } = p.usage;
  return { state: [t('board.spend')], name: el('h2', {}, token ? capitalize(formatDollars(dollars)) : t('board.noSpend')), where: inName(p),
    body: [el('div', { class: 'tale' }, el('p', {}, !token ? t('board.noSpendHelp') : unpriced.length ? t('board.spendWithout', { models: words.list(unpriced) }) : t('board.spendHelp'))),
      el('dl', {}, token > 0 && fact(t('board.tokens'), formatTokens(token)), fact(t('pane.conversations'), String(p.conversations)),
        p.loose > 0 && [fact(t('board.looseName'), String(p.loose)), about(t('board.looseHelp'))])] };
}
function beginPanel(key) {
  const p = projectOf(key);
  if (!p || p.conversations) return null;
  return { state: [t('board.followed')], name: el('h2', {}, t('board.begin')), where: inName(p),
    body: [el('div', { class: 'tale' }, el('p', {}, t('board.beginHelp'))), el('dl', {}, fact(t('board.folder'), el('span', { class: 'whole' }, p.path)))],
    act: { label: t('board.beginNote'), run: () => document.getElementById('new-task').focus() } };
}

// What the person has ticked or unticked among the goals of the project on screen, a goal's id and whether it is ticked: the
// rest of the list is as the project has it now, changed perhaps from another tab. It stays until it is saved, also while
// a new goal is being written, or until the page of another project; `sending` while it is on its way.
let ticks = { of: null, on: new Map(), sending: false };
function leadsPanel(id) {
  const p = projectOf(id);
  if (!p) return null;
  const { on, sending } = ticks, isTied = (o) => p.goals.includes(o.id), isTicked = (o) => on.get(o.id) ?? isTied(o);
  // Ticked as the project already is, by the person or from elsewhere, it is no change any more: later it would be one again.
  if (!sending) for (const [goal, ticked] of on) if (ticked === p.goals.includes(goal)) on.delete(goal);
  // One reached or dropped shows only while it is tied, or ticked.
  const goals = rootGoals().filter((o) => isActive(o) || isTied(o) || isTicked(o)), changed = goals.filter((o) => isTicked(o) !== isTied(o));
  const write = () => choose('fresh', ''), head = { state: t('board.project'), name: el('h2', {}, t('board.whichGoals')), where: inName(p) };
  if (!goals.length) return { ...head, body: el('p', {}, t('board.noGoals')), act: { label: t('aim.addGoal'), run: write } };
  const row = (o) => el('li', {}, el('label', { class: 'row' },
    el('input', { type: 'checkbox', id: 'lead-' + o.id, checked: isTicked(o) ? '' : null, disabled: sending, onchange: (e) => { on.set(o.id, e.target.checked); draw(); },
      onkeydown: (e) => { if (e.key === 'Enter' && !e.repeat) { e.preventDefault(); document.getElementById('go').click(); } } }), // as the words under the button say
    el('span', {}, o.title), el('small', {}, isActive(o) ? whenDue(o) : t('aim.status', { status: o.status }))));
  return { ...head,
    body: [el('p', {}, t('board.whichGoalsHelp')), el('section', { class: 'ticks' }, el('ul', {}, goals.map(row))), el('p', {}, link('lead-new', t('aim.addGoal'), write))],
    act: { label: t('board.saveGoals'), off: !changed.length || sending, run: () => saveTies(p, Object.fromEntries(changed.map((o) => [o.id, isTicked(o)]))) } };
}
// Only what changed goes, or this page would undo what another has saved. Refused, as for a goal deleted meanwhile, the ticks
// stay and the page is read again: what is gone is no longer among them. Saved but not read, they stay too, or the page would
// show them undone: they go at the next reading, which finds them so. What had the focus gets it back; the button, off once
// they are saved, leaves it to the word that opens the panel, or in a narrow window, where the panel covers it, to the cross.
const saveTies = safely(async (p, goals) => {
  const mine = ticks, from = document.activeElement?.id;
  mine.sending = true;
  draw();
  try {
    await post('/api/project', { id: p.id, goals });
    await loadShown();
    mine.on.clear();
    notify(t('notice.projectGoals'));
  } catch (e) {
    await loadShown().catch(() => {});
    throw e;
  } finally {
    mine.sending = false;
    draw();
    for (const id of from && isChosen('leads', p.id) ? [from, wide.matches ? 'which-goals' : 'panel-close'] : []) if (document.activeElement === document.body) document.getElementById(id)?.focus();
  }
});
// ---------- what Zordon wrote, to put in a commit ----------

const areaFor = new Map(); // a group whose area only the person can say -> the one chosen
const changed = (c) => (c.do === 'chosen' ? chosenWork(c) : t('written.what', { ...c, do: c.do === 'noted' && c.ref[0] === 'P' ? 'notedProposal' : c.do }));
// What was changed, each with the files it was changed in; the files of one change that is the same for all stand together.
function changes(files) {
  const said = new Map();
  for (const f of files) for (const c of f.changes) said.set(changed(c), [...said.get(changed(c)) ?? [], f.file]);
  return el('ul', { class: 'written' }, [...said].map(([what, names]) => el('li', {}, el('p', {}, what), [...new Set(names)].map((name) => el('small', {}, name)))));
}
// The files Zordon wrote that no commit holds yet, with the message of the commit, which the person can change. There is one
// commit for each folder and each area (see writtenIn in server.mjs): with more than one, each has its own button.
function writtenPanel(id) {
  const p = projectOf(id), groups = p?.written ?? [];
  if (!groups.length) return null;
  const count = groups.flatMap((g) => g.files.flatMap((f) => f.changes)).length, alone = groups.length === 1;
  const parts = groups.map((g, i) => {
    const area = g.areas.length > 1 ? areaFor.get(g.id) : null, asks = g.areas.length > 1 && !area, field = 'written-message' + (i || '');
    const run = safely(async () => {
      await post('/api/commit', { project: id, group: g.id, message: document.getElementById(field).value });
      await load();
      notify(t('notice.committed'));
    });
    return { asks, run, body: [changes(g.files),
      g.areas.length > 1 && el('dl', {}, fact(t('written.area'), choice({ id: 'written-area' + (i || ''), of: 'written ' + g.id, label: t('written.area'), chosen: area ?? '',
        options: [...(area ? [] : [['', t('written.areaNone'), { disabled: '' }]]), ...g.areas.map((a) => [a, a])], save: (a) => { areaFor.set(g.id, a); draw(); } }))),
      !asks && writing(t('written.message'), { id: field, 'data-draft-of': ['written', g.id, area].join(' ') }, g.message.replace('{area}', area)),
      !alone && !asks && el('p', { class: 'commands' }, link('written-commit' + i, t('written.commit'), run))] };
  });
  return { state: [light('todo'), t('written.state')], name: el('h2', {}, t('written.title', { count })), where: inName(p),
    body: [parts.map((x) => (alone ? x.body : el('section', {}, x.body))), el('p', {}, t('written.stays'))],
    ...(alone && { act: { label: t('written.commit'), hint: parts[0].asks ? t('written.areaFirst') : '', off: parts[0].asks, run: parts[0].run } }) };
}
const nowherePanel = (id) => (projectOf(id) ? null : { state: [t('board.project')], name: el('h2', {}, t('board.unfollowed')), body: [el('div', { class: 'tale' }, el('p', {}, t('board.unfollowedHelp')))],
  act: { label: t('board.toSettings'), run: () => { location.hash = '#/settings'; } } });

export const projectPage = { view, first, panels: { row: rowPanel, nameless: namelessPanel, notes: notesPanel, shelf: shelfPanel, spend: spendPanel, begin: beginPanel, leads: leadsPanel, written: writtenPanel, bring: bringPanel, nowhere: nowherePanel } };
