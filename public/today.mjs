// The page of today: the next milestone with its bar and the task to go on from, the milestones after it, what waits for the
// person in every project, when they work and what they finish, and the open tasks, project by project.

import { el, icon, expanded } from './dom.mjs';
import { t, localDay } from './words.mjs';
import { state, goalOf, findTask, readRoute } from './data.mjs';
import { draw } from './draw.mjs';
import { light, bar, withTip } from './bars.mjs';
import { choose, choosing } from './panel.mjs';
import { shortList } from './fields.mjs';
import { tag, tagOf, numbered } from './registers.mjs';
import { shownTitle } from './entry.mjs';
import { waitsOf } from './actions.mjs';
import { tasksTo, tasksToward, missingIn, emptyStep, isFinished, countOf, isLate, dayOf, byDate, whenDue, askForGoal } from './goals.mjs';

// ---------- the next milestone, and those after it ----------

// Two widths change what is drawn, and not only where it stands: how many milestones fit in a line, and how wide the
// large bar is.
const wide = matchMedia('(min-width: 1241px)'), roomy = matchMedia('(min-width: 672px)');
for (const width of [wide, roomy]) width.addEventListener('change', () => { if (readRoute().view === 'today') draw(); });

function nextPart(o) {
  const tasks = tasksToward(o), open = missingIn(tasks), [lack] = open;
  const large = bar(tasks, { height: 23, room: roomy.matches ? 600 : 300, label: countOf(tasks), open: (x) => choose('task', x.ref) });
  // Each piece shows that its task is chosen, as an entry does; the one to go on from lights up with the mouse on the main
  // button, which works on it (see window.css).
  for (const piece of large.querySelectorAll('[data-ref]')) {
    Object.assign(piece.dataset, { choice: 'task ' + piece.dataset.ref, sign: '' });
    piece.classList.toggle('lacks', piece.dataset.ref === lack?.ref);
  }
  return el('div', { class: 'next' },
    el('h1', { class: 'subject' }, choosing(el('button', { id: 'now-next' }, el('small', {}, t(o.parent ? 'now.next' : 'now.goal', { due: whenDue(o) })), el('b', {}, o.title)), 'aim', o.id)),
    el('span', { class: 'count' }, countOf(tasks)), large, needPart(o, tasks, open));
}
// What is missing: the task to go on from, all the tasks still to be chosen, of the milestone that has none for a goal, or
// only the person's word.
function needPart(o, tasks, [lack, ...others]) {
  if (lack) {
    return choosing(el('button', { class: 'need', id: 'now-need' }, light(lack.status), el('small', {}, t('now.missing', { count: others.length + 1 })), el('b', { class: 'name' }, tagOf(lack.p, lack), lack.label),
      el('small', {}, t('pane.status', { status: lack.status }))), 'task', lack.ref);
  }
  if (isFinished(o)) return el('p', { class: 'need free' }, el('b', { class: 'name' }, t(tasks.length ? 'aim.tasksDone' : 'aim.stepsDone')), el('small', {}, t('now.youSay')));
  const empty = emptyStep(o);
  if (empty) return choosing(el('button', { class: 'need free', id: 'now-need' }, el('b', { class: 'name' }, t('aim.choose')), el('small', {}, empty.title)), 'link', empty.id);
  const loose = state.projects.reduce((n, p) => n + p.tasks.filter((f) => f.status !== 'done' && !f.goal).length, 0);
  return choosing(el('button', { class: 'need free', id: 'now-need' }, el('b', { class: 'name' }, t('aim.choose')), loose > 0 && el('small', {}, t('now.loose', { count: loose }))), 'link', o.id);
}

// Up to five, four where there is less room; past that the last place says how many more are in their page.
function laterPart(next) {
  const rest = state.goals.filter((o) => o.parent && o.live && o !== next).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
  if (!rest.length) return null;
  const places = wide.matches ? 5 : 4, more = rest.length > places, seen = more ? rest.slice(0, places - 1) : rest;
  return el('ul', { class: 'later', style: `--n: ${Math.max(4, seen.length + more)}` },
    seen.map((o) => el('li', {}, choosing(el('button', { id: 'now-' + o.id }, el('small', {}, o.due ? dayOf(o.due) : t('aim.undated')), el('b', {}, o.title), bar(tasksTo(o.id), { height: 10, room: 110 }), el('small', {}, countOf(tasksTo(o.id)))), 'aim', o.id))),
    more && el('li', {}, el('a', { class: 'further', id: 'now-further', href: '#/goals' }, el('small', {}, t('now.further')), el('b', {}, t('now.moreMilestones', { count: rest.length - seen.length })), el('small', {}, t('now.inGoals')))));
}

// ---------- what waits for the person ----------

// A serious bug still open asks for the person, unless its work goes on: its task is under way, waits for them, and is then
// among those that wait, or was set aside by them. One whose task is done and which the file keeps open is there. A row
// marked closed is not: only the file is to be put right. Its key is the one its row has in the page of its project: the
// second row of a number that two share says so. A row without a number has no key, and leads to that page.
const UNDER_WAY = ['doing', 'waiting', 'paused'];
function seriousBugs() {
  return state.projects.flatMap((p) => {
    const seen = new Map(), statuses = new Map(p.tasks.map((f) => [f.key, f.status]));
    return (p.registers?.bug?.rows ?? []).flatMap((x) => {
      const nth = seen.get(x.number) ?? 0;
      seen.set(x.number, nth + 1);
      if (x.severity !== 'HIGH' || x.problem === 'closed' || (x.task && UNDER_WAY.includes(statuses.get(x.task)))) return [];
      return [{ p, x, key: x.number == null ? null : `${p.id}|bug:${x.number}${nth ? '#' + nth : ''}` }];
    });
  });
}
// Every review to hand over, those of a task that waits included, which the server's list keeps inside the wait: each where
// that list has it.
function reviewsInOrder() {
  const place = new Map();
  state.agenda.forEach((v, i) => { for (const id of v.kind === 'review' ? [v.sessionId] : (v.reviews ?? []).map((r) => r.sessionId)) if (!place.has(id)) place.set(id, i); });
  return state.projects.flatMap((p) => p.reviews.map((r) => ({ p, r }))).sort((a, b) => (place.get(a.r.sessionId) ?? Infinity) - (place.get(b.r.sessionId) ?? Infinity));
}

const row = (id, mark, name, under, end) => el('button', { class: 'row', id }, mark, el('span', {}, name, under && el('small', {}, under)), el('small', {}, end));
const taskRow = (place, { p, f }, { under, end = p.name, kind = 'task' } = {}) => choosing(row(`${place}-${p.id}|${f.key}`, light(f.status), [tagOf(p, f), f.label], under, end), kind, p.id + '|' + f.key);
function bugRow({ p, x, key }, i) {
  const name = [x.number != null && tag('bug', x), shownTitle(x)];
  return key ? choosing(row('now-' + key, null, name, null, p.name), 'row', key) : el('a', { class: 'row', id: `now-bug-${p.id}-${i}`, href: '#/p/' + p.id }, el('span', {}, name), el('small', {}, p.name));
}
const reviewRow = ({ p, r }) => choosing(row('now-review-' + r.sessionId, light('review'), r.id ? t('pane.review', { ref: r.id }) : r.title, null, p.name), 'review', p.id + '|' + r.sessionId);
// Why a goal or a milestone is there. One with a date still ahead has no open task: they are all done, or set aside, or one
// of its milestones has none yet, or there is none at all.
function whyFix(o) {
  if (isLate(o) || !o.due) return isLate(o) ? 'late' : 'undated';
  const tasks = tasksToward(o);
  return isFinished(o) ? 'done' : missingIn(tasks).length ? 'paused' : tasks.length ? 'empty' : 'none';
}
const aimRow = (o) => choosing(row('now-fix-' + o.id, el('i', { class: 'no-light' }), o.title, null, t('now.fix', { why: whyFix(o) })), 'aim', o.id);
// A deadline within two days, as the server counts one that is near, or passed.
const isNear = (f) => f.days != null && f.days <= 2;
const hasPassed = (f) => f.days < 0 && t('aim.passed');
const soonest = (list) => list.map((x) => x.f).filter(isNear).sort((a, b) => a.days - b.days)[0];

// What is chosen in Impostazioni, and nothing else here would ever ask for: a first project to follow, and the language, which
// until it is chosen is the browser's for the page and English for Claude Code's summary.
const toSettings = (id, name, under) => Object.assign(row(id, el('i', { class: 'no-light' }), t(name), t(under), t('view.settings')), { onclick: () => { location.hash = '#/settings'; } });

// The kinds in the plan's order; inside each, the server's by weight. `one` draws an entry of its list; `soon` is the task whose
// deadline the line says while the list is shut, and `late` that it has passed, where the name of the kind does not say it.
function kindsOfWork() {
  const inAgenda = (kind) => state.agenda.filter((v) => v.kind === kind).map((v) => findTask(v.project + '|' + v.key)).filter(Boolean);
  const stalled = state.projects.flatMap((p) => p.tasks.filter((f) => f.status === 'stalled').map((f) => ({ p, f })))
    .sort((a, b) => b.f.score - a.f.score || (b.f.last || '').localeCompare(a.f.last || ''));
  const waits = inAgenda('waiting'), first = soonest(waits), dates = inAgenda('due'), aims = state.agenda.filter((v) => v.kind.startsWith('goal-')).map((v) => goalOf(v.goal)).filter(Boolean);
  // A task ready to be resumed, or stalled, whose deadline is near or has passed is one thing to do: it stands once, among the
  // deadlines, which come first, and says there how it is.
  const ready = inAgenda('restart'), once = (list) => list.filter((x) => !dates.some((y) => y.f === x.f));
  const howItIs = (f) => (f.status === 'stalled' ? t('now.isStalled') : ready.some((x) => x.f === f) && t('now.isReady'));
  return [
    { id: 'now-follow', list: state.projects.length ? [] : [null], one: () => toSettings('now-follow', 'now.follow', 'now.followWhy') },
    { id: 'now-bugs', name: 'now.bugs', list: seriousBugs(), one: bugRow },
    { id: 'now-waits', name: 'now.waits', list: waits, soon: first, late: first && hasPassed(first), one: (x) => taskRow('now-waits', x, { under: [...waitsOf(x.f), isNear(x.f) && hasPassed(x.f)].filter(Boolean).join(' '),
      ...(isNear(x.f) && { end: byDate(x.f.effectiveDue, 'short') }) }) },
    { id: 'now-dates', name: dates.every((x) => x.f.days < 0) ? 'now.datesPassed' : dates.some((x) => x.f.days < 0) ? 'now.datesBoth' : 'now.dates', list: dates, soon: soonest(dates),
      one: (x) => taskRow('now-dates', x, { under: [howItIs(x.f), hasPassed(x.f)].filter(Boolean).join(' '), end: byDate(x.f.effectiveDue, 'short') }) },
    { id: 'now-reviews', name: 'now.reviews', list: reviewsInOrder(), one: reviewRow, others: 'pane.others' },
    { id: 'now-behind', name: 'now.plans', list: inAgenda('plan'), one: (x) => taskRow('now-behind', x, { kind: 'behind', under: t('now.behind') }) },
    { id: 'now-ready', name: 'now.ready', list: once(ready), one: (x) => taskRow('now-ready', x) },
    { id: 'now-aims', name: aims.every((o) => o.parent) ? 'now.milestones' : aims.some((o) => o.parent) ? 'now.aims' : 'now.goals', list: aims, one: aimRow },
    { id: 'now-stalled', name: 'now.stalled', list: once(stalled), one: (x) => taskRow('now-stalled', x) },
    { id: 'now-language', list: state.settings.languageSaved ? [] : [null], one: () => toSettings('now-language', 'now.language', 'now.languageWhy') },
  ].filter((k) => k.list.length);
}

// A kind with one thing is that thing, chosen at once; with more it opens its list below, one kind at a time.
const LISTED = 8;
function turnPart() {
  const kinds = kindsOfWork();
  if (!kinds.length) return el('p', { class: 'none' }, t('now.nothing'));
  const flip = (id) => () => { const open = expanded.has(id); for (const k of kinds) expanded.delete(k.id); if (!open) expanded.add(id); draw(); };
  return el('ul', {}, kinds.map(({ id, name, list, one, soon, late, others = 'pane.moreOthers' }) => el('li', {}, list.length === 1 ? one(list[0], 0) : [
    el('button', { class: 'row fold', id, 'aria-expanded': String(expanded.has(id)), onclick: flip(id) }, icon('fold'), el('span', {}, t(name, { count: list.length }), late && !expanded.has(id) && el('small', {}, late)),
      soon && !expanded.has(id) && el('small', {}, byDate(soon.effectiveDue, 'short'))),
    expanded.has(id) && el('div', { class: 'opened' }, shortList(id + '-all', list.map((x, i) => el('li', {}, one(x, i))), LISTED, others))])));
}

// ---------- when the person works, and what they finish ----------

const WEEK_ROOM = 14; // how many dashes stand one over the other; past that the fullest week takes them all, and the others follow
function pacePart() {
  const { hours, weeks } = state.rhythm, peak = Math.max(...hours), most = Math.max(...weeks.map((x) => x.done));
  const dashes = (done) => (most > WEEK_ROOM && done ? Math.max(1, Math.round((done * WEEK_ROOM) / most)) : done);
  const monday = (iso) => ({ code: 'now.weekOf', params: { day: localDay(iso).getDate(), date: dayOf(iso, 'long') } });
  if (!peak && !most) return null;
  return el('div', { class: 'pace' },
    peak > 0 && el('section', {}, el('h3', {}, t('now.hours')),
      el('ul', { class: 'hours' }, hours.map((n, hour) => el('li', { style: `--p: ${(n / peak).toFixed(2)}`, title: t('now.hour', { at: { code: 'now.atHour', params: { hour } }, count: n }) }))),
      el('p', { class: 'scale', 'aria-hidden': 'true' }, ['0', '6', '12', '18', '24'].map((n) => el('span', {}, n)))),
    most > 0 && el('section', {}, el('h3', {}, t('now.weeks')),
      el('ul', { class: 'weeks' }, weeks.map(({ from, done }) => el('li', { title: t('now.week', { week: monday(from), count: done }) }, Array.from({ length: dashes(done) }, () => el('i')))))));
}

// ---------- the open tasks ----------

const ORDER = ['waiting', 'doing', 'todo', 'stalled', 'paused'];
let only = null; // the status whose lights alone stay lit, chosen in the legend
function openPart() {
  if (!state.projects.length) return null;
  const all = state.projects.map((p) => ({ p, open: p.tasks.filter((f) => f.status !== 'done').sort((a, b) => ORDER.indexOf(a.status) - ORDER.indexOf(b.status)) }));
  const many = (status) => all.reduce((n, { open }) => n + open.filter((f) => f.status === status).length, 0);
  const counts = ORDER.map((status) => ({ status, count: many(status) })).filter((x) => x.count), lit = counts.some((x) => x.status === only) ? only : null;
  // A light is as wide in every project: as many to a line as the fullest one needs, up to 28.
  const long = Math.min(28, Math.max(12, ...all.map((x) => x.open.length)));
  return el('section', { class: 'open', style: `--n: ${long}` }, el('h2', {}, t('now.open')),
    counts.length > 0 && el('div', { class: 'key' }, counts.map(({ status, count }) => el('button', { id: 'now-only-' + status, 'aria-pressed': String(lit === status), onclick: () => { only = lit === status ? null : status; draw(); } },
      light(status), t('now.many', { status }), el('b', {}, String(count))))),
    all.map(({ p, open }) => projectPart(p, open, lit)));
}
function projectPart(p, open, lit) {
  const { unpushed, uncommitted } = p.git ?? {}, done = p.tasks.length - open.length;
  const rows = (kind) => p.registers?.[kind]?.rows?.filter((x) => !x.task).length ?? 0; // one already started is a task
  const said = (...pairs) => pairs.filter(([count]) => count).map(([count, code]) => t(code, { count })).join(', ');
  const git = said([unpushed, 'now.unpushed'], [uncommitted, 'now.uncommitted']);
  return el('section', { class: 'proj' },
    el('header', {}, el('h3', {}, p.name), el('small', {}, open.length ? said([done, 'now.done'], [rows('bug'), 'now.bugCount'], [rows('proposal'), 'now.proposalCount']) : [t('now.noOpen'), git].filter(Boolean).join(', '))),
    open.length > 0 && el('div', { class: 'lamps' }, open.map((f) => withTip(choosing(el('button', { 'data-sign': '', id: `now-light-${p.id}|${f.key}`, class: lit && f.status !== lit ? 'dim' : null,
      'aria-label': `${numbered(f)}, ${t('pane.status', { status: f.status })}` }, light(f.status)), 'task', p.id + '|' + f.key), numbered(f)))),
    open.length > 0 && git && el('small', {}, git));
}

// ---------- the page ----------

function view() {
  const next = goalOf(state.focus);
  return el('div', { class: 'now' },
    el('section', { class: 'ahead', 'aria-label': t('goal.milestones') }, next ? nextPart(next) : askForGoal('h1', t('now.help')), laterPart(next)),
    el('div', { class: 'halves' },
      el('section', { class: 'turn' }, el('h2', {}, t('agenda.title')), turnPart(), pacePart()),
      openPart()));
}

// What is chosen as the page opens: what the next milestone is missing.
function first() {
  const next = goalOf(state.focus);
  if (!next) return { kind: 'fresh', key: 'first' };
  const [lack] = missingIn(tasksToward(next));
  return lack ? { kind: 'task', key: lack.ref } : isFinished(next) ? { kind: 'aim', key: next.id } : { kind: 'link', key: (emptyStep(next) ?? next).id };
}

export const todayPage = { view, first, panels: {} };
