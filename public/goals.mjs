// The page of the goals: each with its words and, under it, its milestones by date, one per line, with the bar of its tasks and
// what is missing. And the panels every page opens on them: a goal or a milestone, the tasks to link to it, a new one, those
// reached or dropped. What Today reads of a goal is read here too.

import { el } from './dom.mjs';
import { t, noFinalStop, capitalize, localDay, daysTo, dayShort, dayMonth, shortDate } from './words.mjs';
import { state, goalOf, milestonesOf } from './data.mjs';
import { ServerOff, post, notify, safely } from './requests.mjs';
import { settledText, composing } from './drafts.mjs';
import { load } from './load.mjs';
import { draw } from './draw.mjs';
import { saveGoal } from './saves.mjs';
import { oneLine } from './actions.mjs';
import { light, bar } from './bars.mjs';
import { tagOf, numbered } from './registers.mjs';
import { choose, choosing, isChosen } from './panel.mjs';
import { fact, about, link, heading, shortList, choice, dateField, writing, nameField, erase } from './fields.mjs';

// ---------- what is read of a goal ----------

// The tasks that lead straight to each goal and each milestone, the heaviest first, gone over once for each state read.
let led = { from: null, to: new Map() };
export function tasksTo(id) {
  if (led.from !== state) {
    led = { from: state, to: new Map() };
    for (const p of state.projects) {
      for (const f of p.tasks) {
        if (!f.goal) continue;
        if (!led.to.has(f.goal)) led.to.set(f.goal, []);
        led.to.get(f.goal).push({ p, ref: p.id + '|' + f.key, label: f.label, entry: f.entry, status: f.status, last: f.last, score: f.score });
      }
    }
    for (const list of led.to.values()) list.sort((a, b) => b.score - a.score);
  }
  return led.to.get(id) ?? [];
}
export const isActive = (o) => o.status === 'active';
// Those that lead to a goal, straight or through its milestones. Of a milestone already reached only what was done for it
// counts: what is left open there is wanted no more.
const throughStep = (m) => (isActive(m) ? tasksTo(m.id) : m.status === 'reached' ? tasksTo(m.id).filter((x) => x.status === 'done') : []);
export const tasksToward = (o) => [...tasksTo(o.id), ...milestonesOf(o).flatMap(throughStep)].sort((a, b) => b.score - a.score);
// The first is the one to go on from: the heaviest, and never a paused task while there is another, whatever they weigh.
export const missingIn = (tasks) => tasks.filter((x) => x.status !== 'done').sort((a, b) => (a.status === 'paused') - (b.status === 'paused'));
// A milestone still to be filled: as long as there is one its goal is not finished, though every task is done.
export const emptyStep = (o) => milestonesOf(o).find((m) => isActive(m) && !tasksTo(m.id).length);
// Whether nothing is left to do for it, and only the person's word is missing.
export function isFinished(o) {
  const tasks = tasksToward(o);
  return !missingIn(tasks).length && !emptyStep(o) && (tasks.length > 0 || milestonesOf(o).some((m) => m.status === 'reached'));
}
export const countOf = (tasks) => (tasks.length ? t('aim.count', { count: tasks.length - missingIn(tasks).length, total: tasks.length }) : t('aim.noTask'));

// "31 January", or "31 Jan" (`short`).
export const dayOf = (iso, month = 'short') => (month === 'long' ? dayMonth : dayShort)(localDay(iso));
// "by 31 January", and in Italian "entro l’8 gennaio".
export const byDate = (iso, month = 'long') => t('aim.by', { date: { code: 'time.on', params: { day: localDay(iso).getDate(), date: dayOf(iso, month) } } });
export const isLate = (o) => isActive(o) && Boolean(o.due) && daysTo(o.due) < 0;
export function whenDue(o) {
  const due = o.due ? byDate(o.due) : t('aim.undated');
  return isLate(o) ? t('aim.late', { due }) : due;
}

// With no goal to reach, both pages ask for one, and the panel takes it.
export const askForGoal = (level, help) => el('div', { class: 'next ask' },
  el(level, { class: 'subject' }, choosing(el('button', { id: 'ask-goal' }, el('small', {}, t('focus.noGoal')), el('b', {}, t('focus.ask'))), 'fresh', 'first')), el('p', {}, help));

// ---------- the page ----------

export const rootGoals = () => state.goals.filter((o) => !o.parent).sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));

// What is missing, under the name of a milestone: the tasks still open by name, the first ones when they are many.
const NAMED = 4;
function whatIsLeft(tasks) {
  if (!tasks.length) return t('aim.choose');
  const open = missingIn(tasks).map((x) => noFinalStop(numbered(x))), count = open.length;
  if (!count) return t('aim.allDone');
  return t('aim.missing', { count, names: count > NAMED + 1 ? t('aim.andMore', { names: open.slice(0, NAMED).join(', '), count: count - NAMED }) : open.join(', ') });
}
function step(o, tasks, { id, name, date, says }) {
  const soon = o.id === state.focus && Boolean(o.parent);
  return el('li', {}, choosing(el('button', { class: soon ? 'step soon' : 'step', id }, date,
    el('span', {}, el('b', { class: soon ? 'title' : 'name' }, name), el('small', {}, says)),
    el('span', { class: 'how' }, bar(tasks, { height: soon ? 22 : 13, room: 250 }), el('small', {}, countOf(tasks)))), 'aim', o.id));
}

// The person's own words inside a sentence: "when" may be in them already. One that begins with a capital letter, a name
// perhaps, stays as it was written and stands after a colon.
function reachedWhen(o) {
  const when = noFinalStop(o.doneWhen).trim().replace(new RegExp(`^${t('aim.when')} `, 'i'), '');
  return when ? t('aim.doneWhen', { when, capital: /^\p{Lu}/u.test(when) }) : t('aim.noDoneWhen');
}

// What is reached or dropped is two words with their number, each opening its list.
const PAST = ['reached', 'dropped'];
const pastLinks = (list, parent) => PAST.map((status) => {
  const count = list.filter((o) => o.status === status).length;
  return count > 0 && choosing(el('button', { id: `past-${parent}-${status}` }, t('aim.past', { status }), ' ', el('b', {}, String(count))), 'past', parent + '|' + status);
});

function goalPart(o) {
  const steps = milestonesOf(o), ahead = steps.filter(isActive), straight = tasksTo(o.id), past = pastLinks(steps, o.id).filter(Boolean);
  return el('section', { class: 'aim' },
    el('header', {}, el('h2', { class: 'subject' }, choosing(el('button', { id: 'aim-' + o.id }, el('small', {}, capitalize(whenDue(o))), el('b', {}, o.title), el('small', {}, reachedWhen(o))), 'aim', o.id)),
      link('add-' + o.id, t('aim.addMilestone'), () => choose('fresh', o.id), 'quiet')),
    el('ol', {},
      ahead.map((m) => step(m, tasksTo(m.id), { id: 'aim-' + m.id, name: m.title, date: m.due ? el('time', { datetime: m.due }, dayOf(m.due)) : el('time', {}, t('milestone.undated')),
        says: (isLate(m) ? t('aim.passed') + ' ' : '') + whatIsLeft(tasksTo(m.id)) })),
      straight.length > 0 && step(o, straight, { id: 'straight-' + o.id, name: t(ahead.length ? 'aim.straight' : 'aim.itsTasks'), date: el('time'), says: ahead.length && !missingIn(straight).length ? t('aim.tasksDone') : whatIsLeft(straight) }),
      !ahead.length && !straight.length && el('li', { class: 'none' }, steps.some((m) => m.status === 'reached') ? t('aim.stepsDone') + '.' : t('aim.noMilestone'))),
    past.length > 0 && el('div', { class: 'past' }, past));
}

function view() {
  const goals = rootGoals(), active = goals.filter(isActive), past = pastLinks(goals, '').filter(Boolean);
  return [
    el('div', { class: 'aims' },
      el('header', { class: 'who' }, el('h1', {}, t('view.goals')), active.length > 0 && link('add-goal', t('aim.addGoal'), () => choose('fresh', ''), 'quiet')),
      active.length ? active.map(goalPart) : askForGoal('h2', t('aim.help'))),
    past.length > 0 && el('footer', { class: 'foot' }, past),
  ];
}

// The milestone due soonest, as in Today; with none, the first goal.
function first() {
  const next = goalOf(state.focus), goal = rootGoals().find(isActive);
  return next?.parent ? { kind: 'aim', key: next.id } : goal ? { kind: 'aim', key: goal.id } : { kind: 'fresh', key: 'first' };
}

// ---------- the panel of a goal or a milestone ----------

let asking = false; // whether "Elimina" is asking, in the panel on screen

const saveStatus = (o) => async (status) => {
  const send = async (x) => { await post('/api/goal', { id: o.id, status: x }); await load(); };
  try {
    await send(status);
    notify(t(o.parent ? 'notice.milestoneStatus' : 'notice.goalStatus', { status }), safely(() => send(o.status)));
    return true;
  } catch (e) { notify(e.message); return false; }
};
// Enter in a name nobody touched sends nothing; a text the server refused is sent again, and so is the one before it.
const isUntouched = (field) => field.value === field.defaultValue && settledText(field) === field.defaultValue;

const taskRow = (x) => el('li', {}, el('button', { class: 'row', id: 'goes-' + x.ref, onclick: () => choose('task', x.ref) }, light(x.status), el('span', {}, tagOf(x.p, x), x.label), el('small', {}, t('pane.status', { status: x.status }))));
const milestoneRow = (m) => el('li', {}, el('button', { class: 'row', id: 'goes-' + m.id, onclick: () => choose('aim', m.id) }, el('span', {}, m.title),
  el('small', {}, isActive(m) ? (m.due ? dayOf(m.due) : t('milestone.undated')) : t('aim.status', { status: m.status }))));

// What goes and what stays, said before deleting: the milestones go with their goal, the tasks never do.
const whatGoes = (steps, tasks) => [steps.length > 0 && t('aim.milestonesGo', { count: steps.length }), tasks.length > 0 && t('aim.tasksStay', { count: tasks.length })];

function aimPanel(id) {
  const o = goalOf(id);
  if (!o) return null;
  if (!isChosen('aim', id)) asking = false;
  const parent = o.parent ? goalOf(o.parent) : null, steps = milestonesOf(o), tasks = tasksTo(id), open = missingIn(tasks), active = isActive(o);
  // Zordon never marks one reached by itself: it offers it, once nothing of it is left to do.
  const reach = { act: { label: t('aim.reach'), hint: t('aim.neverAlone'), run: () => saveStatus(o)('reached') } };
  const pickTasks = () => choose('link', id);
  const button = !active ? {} : isFinished(o) ? reach : !parent ? { act: { label: t('aim.addMilestone'), run: () => choose('fresh', id) } }
    : open.length ? { act: { label: t('aim.openMissing'), run: () => choose('task', open[0].ref) } } : { act: { label: t('aim.pickTasks'), run: pickTasks } };
  const note = isLate(o) ? t(parent ? 'aim.moveMilestone' : 'aim.moveGoal') : active && !o.due && !parent?.due ? t('aim.noClimb') : null;
  const texts = { 'data-draft-of': id }, all = steps.length ? [...tasks, ...steps.flatMap((m) => tasksTo(m.id))] : tasks;
  return {
    state: t(parent ? 'aim.milestone' : 'aim.goal') + (active ? '' : ' ' + t('aim.status', { status: o.status })),
    name: nameField(t(parent ? 'aim.milestoneName' : 'aim.goalName'), { id: 'field-title', ...texts, onchange: (e) => (isUntouched(e.target) ? null : saveGoal(id, { title: oneLine(e.target.value) }, e)) }, o.title),
    where: parent?.title,
    body: [
      parent && el('p', {}, tasks.length ? countOf(tasks) + '.' : t('aim.noneWorks')),
      el('dl', {},
        fact(t('panel.status'), choice({ id: 'field-status', of: id, label: t('panel.status'), chosen: o.status, options: ['active', ...PAST].map((status) => [status, t('aim.status', { status })]), save: saveStatus(o) })),
        fact(t('pane.due'), dateField({ id: 'field-due', of: id, label: t('pane.due'), date: o.due, empty: parent?.due ? t('pane.dueFromGoal', { date: shortDate(parent.due) }) : t('pane.noDate'), save: (due, e) => saveGoal(id, { due }, e) })),
        note && about(note)),
      writing(t('goal.doneWhen'), { id: 'field-done-when', ...texts, placeholder: t('goal.doneWhenPlaceholder'), onchange: (e) => saveGoal(id, { doneWhen: e.target.value }, e) }, o.doneWhen),
      writing(t('goal.why'), { id: 'field-why', ...texts, placeholder: t('goal.whyPlaceholder'), onchange: (e) => saveGoal(id, { why: e.target.value }, e) }, o.why),
      tasks.length > 0 && el('section', {}, heading(t('aim.tasks'), String(tasks.length)), shortList('aim-tasks|' + id, [...open, ...tasks.filter((x) => x.status === 'done')].map(taskRow), 8, 'pane.moreOthers')),
      steps.length > 0 && el('section', {}, heading(t('goal.milestones'), String(steps.length)), el('ul', {}, steps.map(milestoneRow))),
      // One step away also where the main button is another one: a goal with no milestones has tasks of its own.
      active && (parent ? tasks.length > 0 : tasks.length > 0 || !steps.length) && el('p', {}, link('pick-tasks', t(tasks.length ? 'aim.pickOthers' : 'aim.pickTasks'), pickTasks)),
      erase({ id: 'delete', label: t(parent ? 'aim.deleteMilestone' : 'goal.delete'), question: [t(parent ? 'aim.askMilestone' : 'aim.askGoal'), ...whatGoes(steps, all)].filter(Boolean).join(' '), asking,
        ask: (on, focus) => { asking = on; draw(); document.getElementById(focus)?.focus(); },
        yes: safely(async () => {
          await post('/api/goal', { id, delete: true });
          await load();
          notify(t(parent ? 'notice.milestoneDeleted' : 'notice.goalDeleted'));
        }) }),
    ],
    ...button,
  };
}

// ---------- which tasks lead to it ----------

// What is ticked in the list on screen, and why the server refused a task; `sending` while they are on their way. It lives
// until it is sent, or left by choosing something else.
let ticks = { of: null, on: new Set(), refused: new Map(), sending: false };
const refOf = (p, f) => p.id + '|' + f.key;

// One request for each task, in order, and the page is read again once, after the last. A task refused stays ticked, with
// the reason beside it.
const linkTasks = (o) => safely(async () => {
  if (ticks.sending) return;
  const mine = ticks, refs = [...mine.on];
  mine.sending = true;
  mine.refused.clear();
  draw();
  for (const ref of refs) {
    const i = ref.indexOf('|');
    try { await post('/api/task', { project: ref.slice(0, i), key: ref.slice(i + 1), goal: o.id }); mine.on.delete(ref); } catch (e) { mine.refused.set(ref, e); }
  }
  mine.sending = false;
  const left = mine.refused.size;
  try { await load(); } catch (e) { draw(); throw e; }
  if (left) return notify(t('aim.notLinked', { count: left }));
  if (isChosen('link', o.id)) choose('aim', o.id);
  notify(t('aim.linked', { count: refs.length, goal: noFinalStop(o.title) }));
});

function linkPanel(id) {
  const o = goalOf(id);
  if (!o) return null;
  if (ticks.of !== id || (!isChosen('link', id) && !ticks.sending)) ticks = { of: id, on: new Set(), refused: new Map(), sending: false };
  const { on, refused, sending } = ticks;
  const row = (p, f) => {
    const ref = refOf(p, f), now = f.goal && goalOf(f.goal);
    return el('li', {}, el('label', { class: 'row' },
      el('input', { type: 'checkbox', id: 'tick-' + ref, checked: on.has(ref) ? '' : null, disabled: sending, onchange: (e) => { if (e.target.checked) on.add(ref); else { on.delete(ref); refused.delete(ref); } draw(); } }),
      el('span', {}, tagOf(p, f), f.label, now && el('small', {}, t('aim.leadsTo', { goal: noFinalStop(now.title) })), refused.has(ref) && el('small', { class: 'wrong' }, refused.get(ref).message)),
      el('small', {}, t('pane.status', { status: f.status }))));
  };
  // The ones that lead nowhere come first: they are what is looked for.
  const lists = state.projects.map((p) => ({ p, tasks: p.tasks.filter((f) => f.status !== 'done' && f.goal !== id).sort((a, b) => Boolean(a.goal) - Boolean(b.goal)) })).filter((x) => x.tasks.length);
  // A task that went meanwhile, or was finished, takes its tick with it: nobody could take that away.
  const listed = new Set(lists.flatMap(({ p, tasks }) => tasks.map((f) => refOf(p, f))));
  if (!sending) for (const ref of on) if (!listed.has(ref)) { on.delete(ref); refused.delete(ref); }
  const count = on.size;
  return {
    state: t('aim.pickTasks'),
    name: el('h2', {}, o.title),
    where: t('aim.which'),
    body: lists.length ? lists.map(({ p, tasks }) => el('section', { class: 'ticks' }, heading(p.name), el('ul', {}, tasks.map((f) => row(p, f))))) : el('p', {}, t('aim.noneOpen')),
    ...(lists.length && { act: { label: count ? t('aim.link', { count }) : t('aim.pickOne'), hint: t('aim.moves'), off: !count || sending, run: linkTasks(o) } }),
  };
}

// ---------- a new goal, a new milestone ----------

// Why what was written was not added, under the field it is about: the name, the date, or the rest of the form.
const silent = { name: null, due: null, rest: null, unheard: false }; // `unheard`: only that nobody answered
let said = { of: null, ...silent }, adding = false;
// What was said of nobody answering goes with the answer; what was written and ticked stays, to be sent again.
document.addEventListener('answered', () => {
  if (said.unheard) said = { of: said.of, ...silent };
  for (const [ref, e] of ticks.refused) if (e instanceof ServerOff) ticks.refused.delete(ref);
});

// `key`: the goal the milestone is for; '' for a goal; 'first' for the one the page asks for while there is none to reach.
function freshPanel(key) {
  const goal = key && key !== 'first' ? goalOf(key) : null, some = state.goals.some((o) => !o.parent), only = key === 'first' && !some;
  if (key === 'first' ? state.goals.some((o) => !o.parent && isActive(o)) : key && !goal) return null;
  if (said.of !== key || !isChosen('fresh', key)) said = { of: key, ...silent };
  const texts = { 'data-draft-of': 'fresh|' + key }, wrong = (why) => why && el('small', { class: 'wrong', role: 'alert' }, why);
  const add = safely(async () => {
    if (adding) return;
    const [title, due, text] = ['title', 'due', 'text'].map((x) => document.getElementById('fresh-' + x).value);
    const refuse = (where, why, unheard = false) => { said = { of: key, ...silent, [where]: why, unheard }; draw(); const field = { name: 'fresh-title', due: 'fresh-due' }[where]; if (field) document.getElementById(field).focus(); };
    if (!title.trim()) return refuse('name', t(goal ? 'milestone.titleMissing' : 'goal.askMissing'));
    if (document.getElementById('fresh-due').validity.badInput) return refuse('due', t('aim.halfDate'));
    adding = true;
    try {
      const { id } = await post('/api/goal', { title: oneLine(title), due, [goal ? 'doneWhen' : 'why']: text, ...(goal && { parent: key }) });
      await load();
      if (isChosen('fresh', key)) choose('aim', id);
      notify(t(goal ? 'notice.milestoneAdded' : 'notice.goalAdded'));
    } catch (e) { refuse('rest', e.message, e instanceof ServerOff); } finally { adding = false; }
  });
  const enterAdds = (e) => { if (e.key !== 'Enter' || composing(e)) return; e.preventDefault(); if (!e.repeat) add(); };
  return {
    state: t(goal ? 'milestone.new' : only ? 'aim.goal' : 'goals.new'),
    name: el('h2', {}, t(goal ? 'aim.newMilestone' : only ? 'aim.firstGoal' : 'aim.newGoal')),
    where: goal?.title,
    body: [
      el('div', {}, writing(t('aim.name'), { id: 'fresh-title', ...texts, rows: 1, class: 'grows', autocomplete: 'off', placeholder: t(goal ? 'milestone.placeholder' : 'aim.example'), onkeydown: enterAdds }, ''), wrong(said.name)),
      el('div', { class: 'part' }, el('label', { for: 'fresh-due' }, t('pane.due')), dateField({ id: 'fresh-due', of: texts['data-draft-of'], label: t('pane.due'), date: '', empty: t('aim.pickDate') }), wrong(said.due)),
      el('div', {}, writing(t(goal ? 'goal.doneWhen' : 'goal.why'), { id: 'fresh-text', ...texts, placeholder: t(goal ? 'goal.doneWhenPlaceholder' : 'goal.whyPlaceholder') }, ''), wrong(said.rest)),
    ],
    act: { label: t('action.add'), run: add },
  };
}

// ---------- those reached or dropped ----------

function pastPanel(key) {
  const [parent, status] = key.split('|'), goal = parent ? goalOf(parent) : null;
  const list = (goal ? milestonesOf(goal) : parent ? [] : rootGoals()).filter((o) => o.status === status).sort((a, b) => (b.due || '').localeCompare(a.due || ''));
  if (!list.length) return null;
  return {
    state: t(goal ? 'goal.milestones' : 'view.goals'),
    name: el('h2', {}, t('aim.past', { status })),
    where: goal?.title,
    body: [el('p', {}, t('aim.pastHelp')), el('ul', {}, list.map((o) => el('li', {}, el('button', { class: 'row', id: 'goes-' + o.id, onclick: () => choose('aim', o.id) }, el('span', {}, o.title), o.due && el('small', {}, dayOf(o.due))))))],
  };
}

export const goalsPage = { view, first, panels: { aim: aimPanel, link: linkPanel, fresh: freshPanel, past: pastPanel } };
