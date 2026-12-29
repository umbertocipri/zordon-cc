// The panel of a task, the same from every page: where the work is, the prompt that takes it on, its plan, what can be
// changed on the spot, its conversations and the prompts set aside. What is missing or does not add up stands beside its
// own field, never in a notice of its own. And the panels of what a task leads to: a review to hand over to Codex, a plan
// left behind.

import { el, expanded } from './dom.mjs';
import { t, noFinalStop, ago, sinceDay, shortDate, dayShort, whenWritten, formatDollars, words } from './words.mjs';
import { state, opensVSCode, projectOf, goalOf, milestonesOf, findTask } from './data.mjs';
import { post, notify, safely, copyText } from './requests.mjs';
import { composing, enterSaves, textUnder } from './drafts.mjs';
import { load } from './load.mjs';
import { draw } from './draw.mjs';
import { saveTask, decide, takeBack } from './saves.mjs';
import {
  waitsOf, waitsShown, readyRestarts, resumeInVSCode, openInVSCode, discard, shownAs, sameShown, putBackInWait, GOAL_STATUS_NAMES, noBatches, oneLine, choiceTexts,
} from './actions.mjs';
import { REGISTERS, tagOf, numbered } from './registers.mjs';
import { light } from './bars.mjs';
import { choose, startWork } from './panel.mjs';
import { fact, about, link, heading, toggle, fold, shortList, choice, dateField, writing, nameField, erase } from './fields.mjs';

// What the person has opened in the panel of the task on screen: the prompt chosen to resume and the one being read, each by
// the offer and the digest of its words, whether "Elimina" is asking, and the batch being dropped, whose reason is asked.
// Another task on screen starts anew.
let here = { of: null, picked: null, reading: null, asking: false, dropping: null };

// ---------- the prompt that takes the work on ----------

// The prompts the main button can work on, the first being the one it works on until the person chooses another. In
// progress, the ones ready to be resumed, the latest first; waiting, stalled, paused or to start, the latest still waiting,
// whatever its age; and the next batch of the plan, with the prompt the plan keeps for it. A task made on the page that has
// nothing to open starts from its own prompt. A done task offers none: it opens its last conversation, and a prompt left
// over stays among the others, the one of the next batch too, when the person called the task done before its plan was. The own
// prompt of a task made on the page has a command of its own whenever it is not offered.
function offersOf(p, f) {
  if (f.status === 'done') return [];
  const restarts = f.status === 'doing' ? readyRestarts(f) : f.restarts.slice(0, 1);
  const offers = restarts.map((r) => ({ id: shownAs(r), title: r.title, when: shortTime(r.ts), text: r.prompt, restart: r, run: resumeInVSCode(p, r), label: 'action.resume' }));
  if (f.nextStep) offers.push(nextBatch(p, f));
  if (!offers.length && f.manual && !canOpen(f)) {
    offers.push({ id: 'start', text: f.startPrompt, run: startWith(p, f, { mode: 'start' }), label: f.conversations ? 'pane.startAgain' : 'pane.start' });
  }
  return offers;
}
const startWith = (p, f, fields) => startWork({ project: p.id, key: f.key, ...fields }, t('notice.started'));
function nextBatch(p, f) {
  const { code, title, digest, prompt } = f.nextStep, batch = [code, title].filter(Boolean).join(' ');
  return { id: 'step-' + digest, title: t('pane.nextBatch', { batch }), text: prompt, batch, run: startWith(p, f, { mode: 'step', digest }), label: 'pane.start' };
}
const canOpen = (f) => Boolean(f.lastConversation) && !f.lastConversation.gone;
const shortTime = (iso) => dayShort(new Date(iso));

// What the main button does. Where VS Code cannot be opened the prompt is copied, and where there is none the panel says where
// to open the conversation again.
function mainButton(p, f, offer) {
  if (offer) {
    return opensVSCode() ? { act: { label: t(offer.label), icon: 'out', run: offer.run } }
      : { act: { label: t('action.copyPrompt'), icon: 'copy', hint: t('pane.paste'), run: copyText(offer.text, t('notice.promptCopied')) } };
  }
  if (!canOpen(f)) return {};
  if (!opensVSCode()) return { note: t('pane.reopen') };
  return { act: { label: t(f.status === 'stalled' ? 'action.resume' : 'pane.open'), icon: 'out', run: openInVSCode(p, f.lastConversation.sessionId) } };
}

// ---------- where the work is ----------

const STATES = { waiting: 'pane.waits', stalled: 'pane.stalled', todo: 'pane.todo', doing: 'pane.doing', paused: 'pane.paused', done: 'pane.done' };
function stateOf(f) {
  if (f.status === 'waiting' && f.wait.since) return t('pane.waitsSince', { since: sinceDay(f.wait.since) });
  if (f.status === 'stalled' && f.last) return t('pane.stalledSince', { since: sinceDay(f.last) });
  const ready = readyRestarts(f).length;
  return ready ? t('pane.ready', { count: ready }) : t(STATES[f.status]);
}

const sentence = (text) => text.charAt(0).toUpperCase() + text.slice(1) + (/[.!?…]$/.test(text) ? '' : '.');
function tale(f, offer, reading, aside) {
  if (reading) return el('div', { class: 'tale' }, el('p', { class: 'whole' }, offer.text));
  const fresh = !f.conversations, told = Boolean(f.where || f.wait?.what), last = f.lastConversation;
  return el('div', { class: 'tale' },
    waitsOf(f).map((what) => el('p', {}, what)),
    f.where && el('p', {}, sentence(f.where.text)),
    !told && last && last.title !== f.label && !last.gone && el('p', {}, t('pane.last', { title: noFinalStop(last.title) })),
    // A plan with a batch done has begun, also with no conversation of it here, as one carried on from another computer.
    fresh && (!(f.plan?.done > 0) ? el('p', {}, t(offer && opensVSCode() ? 'pane.notStartedHere' : 'pane.notStarted')) : offer && opensVSCode() && el('p', {}, t('pane.opensNew'))),
    last?.gone && !offer && el('p', {}, t('pane.lastGone')),
    offer?.batch && el('p', {}, t('pane.startsBatch', { batch: noFinalStop(offer.batch) })),
    f.lostRestart && el('p', {}, t('pane.tooLong')),
    f.where && el('small', {}, t('pane.written', { when: whenWritten(f.where.at) })),
    aside.map((x) => el('small', {}, x.text)));
}

// ---------- its plan ----------

// Its batches by name, each with whether it is done, under way or still to do. The ones to do are what the person looks
// for: a long plan shows those first, in the header's order, and the whole list on request.
const BATCHES_SHOWN = 8;
const BATCH_LIGHTS = { done: 'done', doing: 'doing', dropped: 'paused' };
const batchStatus = (b) => (b.waits ? t('pane.status', { status: 'waiting' }) : t('pane.batchStatus', { status: b.status }));
// What a click can write in the plan beside a batch still open: that the person has answered what it waits for, that it is
// done, or that it is left, with the reason, asked under it. The one the plan's next step names is Claude's to close, as the next
// step is then another, and the list says so. Not where Zordon does not write, as without git. What a click writes in a plan goes
// with the copy of it on the screen, and with what the screen said there, or the server refuses it: either can be another by then.
const canWrite = (p, f) => Boolean(f.planAt && p.git);
function batchRow(p, f, b) {
  const row = (status) => el('li', { class: 'row' }, light(b.waits ? 'waiting' : BATCH_LIGHTS[b.status] ?? 'todo'), el('span', {}, b.code && el('b', {}, b.code), b.code && ' ', b.title), el('small', {}, status));
  if (!canWrite(p, f) || !b.code || b.status === 'done' || b.status === 'dropped') return row(batchStatus(b));
  const of = `batch ${p.id}|${f.key}|${b.code}`, id = 'batch-' + b.code, close = (status) => [status, t('pane.batchStatus', { status })];
  const write = async (status, reason) => {
    try {
      const { undo } = await post('/api/batch', { project: p.id, key: f.key, planAt: f.planAt, code: b.code, status, was: b.print, ...(reason && { reason }) });
      here.dropping = null;
      await load();
      notify(t('notice.batch', { status, batch: b.code }), takeBack(undo));
      return true;
    } catch (e) { notify(e.message); return false; }
  };
  const drops = (on) => { here.dropping = on ? b.code : null; draw(); document.getElementById(on ? 'batch-why' : id)?.focus(); };
  const list = row(choice({ id, of, label: b.title ?? b.code, chosen: '=', save: (status) => (status === 'dropped' ? drops(true) : write(status)), options: [['=', batchStatus(b), { disabled: '' }],
    ...(b.waits ? [['answered', t('batch.answered')]] : []), ...(b.next ? [['done', t('batch.next'), { disabled: '' }]] : [close('done'), close('dropped')])] }));
  if (here.dropping !== b.code) return list;
  const drop = () => { const reason = document.getElementById('batch-why').value.trim(); if (reason) write('dropped', reason); };
  return [list, el('li', { class: 'part why' }, el('label', { for: 'batch-why' }, t('batch.why', { batch: b.code })), el('input', { class: 'field', id: 'batch-why', maxlength: 200, autocomplete: 'off', 'data-draft-of': of,
    onkeydown: (e) => { if (e.key === 'Enter' && !e.repeat && !composing(e)) { e.preventDefault(); drop(); } } }), commands(link('batch-drop', t('batch.drop'), drop), link('batch-keep', t('pane.cancel'), () => drops(false), 'quiet')))];
}
// The reviews of the task, each with the batches of the plan its request names, { batches, says }: the one booked and still being
// written, the one whose findings are being applied, with the first of its groups still open, which is the work now, and the
// ones to give to the reviewer. Each stands under the batches it is about, where the person looks for what happens to a batch;
// one that names none, or none in sight, stands above them all, as it is about the plan. The ones to give that name no batch
// stay among the facts, in one line: a project that asks for many reviews of a plan would fill the list with them.
function reviewsOf(p, f) {
  // What each says is made anew for every place it is drawn in: a review of two batches stands under both, and one button
  // put in two places stays in the last alone, leaving an empty line under the first (R-88 B1). Under a batch the button
  // carries the batch in its id, which a page holds once.
  const r = f.round, to = (x) => (code) => link(['review', x.sessionId, code].filter(Boolean).join('-'), t('pane.reviewToGive', { ref: x.id }), () => choose('review', p.id + '|' + x.sessionId));
  return [...f.writing.map((w) => ({ batches: w.batches, says: () => t('pane.reviewWriting', { ref: w.ref }) })),
    ...(r ? [{ batches: r.batches, says: () => [t('pane.reviewApplied', { ref: r.ref, count: r.done, total: r.total }), ' ', r.next.title ? t('card.roundNext', { code: r.next.code, title: r.next.title }) : t('card.roundNextCode', { code: r.next.code }), '.'] }] : []),
    ...p.reviews.filter((x) => x.key === f.key && underBatches(x)).map((x) => ({ batches: x.batches, says: to(x) }))];
}
const underBatches = (r) => Boolean(r.id && r.batches.length);
// Whether the task's reviews stand in its plan, under their batches, or among its facts, where a task with no batch to
// show has them.
const reviewsInPlan = (f) => f.plan?.batches?.length > 0;
const under = (reviews, b) => reviews.filter((r) => b.code && r.batches.includes(b.code)).map((r) => el('li', { class: 'of-batch' }, el('small', {}, r.says(b.code))));
// Under the name of each part the plan divides them in, with how many of its batches are done: every part is named, also one whose
// batches are not in sight, so that a long plan says how far it is. Those of no part come first.
function byPhase(p, f, shown, reviews) {
  const row = (b) => [batchRow(p, f, b), under(reviews, b)];
  const { phases, batches: all } = f.plan, of = (code) => shown.filter((b) => b.phase === code).map(row);
  if (!phases.length) return shown.map(row);
  return [of(null), phases.map(({ code, title }) => {
    const its = all.filter((b) => b.phase === code && b.status !== 'dropped');
    return [el('li', { class: 'group' }, el('h4', {}, title), its.length > 0 && el('small', {}, t('pane.batches', { count: its.filter((b) => b.status === 'done').length, total: its.length }))), of(code)];
  })];
}
function batches(p, f, key, all) {
  const reviews = reviewsOf(p, f), reviewed = (b) => reviews.some((r) => r.batches.includes(b.code));
  // Of the plan as a whole, or of a batch not in sight: above the list.
  const list = (shown) => [reviews.filter((r) => !r.batches.some((c) => shown.some((b) => b.code === c))).map((r) => el('small', { class: 'of-plan' }, r.says())),
    el('ul', { class: 'batches' }, byPhase(p, f, shown, reviews))];
  if (all.length <= BATCHES_SHOWN + 1) return list(all);
  // A batch under review is looked for as one still to do is, also when it is done.
  const left = [...all.filter((b) => b.waits), ...all.filter((b) => !b.waits && (reviewed(b) || (b.status !== 'done' && b.status !== 'dropped')))], open = expanded.has(key);
  return [list(open ? all : (left.length ? left : all).slice(0, BATCHES_SHOWN)),
    el('button', { class: 'more', id: key, 'aria-expanded': String(open), onclick: toggle(key) }, open ? t('pane.fewer') : t('pane.allBatches', { count: all.length }))];
}
function planPart(p, f, of, offer) {
  if (!f.file && !f.plan) return null;
  const plan = f.plan, codes = words.list(f.check.map((c) => c.code));
  // A plan with the method's header is expected to have batches: with none to count, it says why.
  const count = plan?.total > 0 ? t('pane.batches', { count: plan.done, total: plan.total }) : plan?.header && f.status !== 'done' ? noBatches(f) : null;
  return el('section', { class: 'plan-part' },
    heading(t('pane.plan'), count),
    plan?.batches?.length > 0 && batches(p, f, 'batches|' + of, plan.batches),
    f.subtitle && f.subtitle !== f.label && el('small', {}, f.subtitle),
    f.file && el('small', {}, f.file),
    // Where the plan is when it is not in the project's folder, what the person does to go on with it, and what cannot be done from here.
    // The invitation to start the next batch stands only when the button below is the one that starts it (`batch`, see
    // nextBatch): a prompt that resumes a conversation has another button, which changes no branch (R-88 C1).
    plan?.on && [t(!plan.on.folder ? 'pane.onBranch' : plan.on.outside ? 'pane.inOtherFolder' : 'pane.inWorktree', plan.on),
      !plan.on.folder && offer?.batch && t('pane.onBranchGo'), (!plan.on.folder || plan.on.outside) && t('pane.onBranchRead')].filter(Boolean).map((text, i) => el('small', { class: i ? 'on-branch-more' : 'on-branch' }, text)),
    f.check.length > 0 && el('small', { title: f.check.map((c) => t('check.item', { code: c.code, title: c.title, when: ago(c.ts) })).join('\n') },
      t('check.text', { codes, count: f.check.length }), ' ', link('check-copy', t('action.copyRequest'), copyText(f.checkRequest, t('notice.requestCopied', { project: p.name })))));
}
// What its plan says of the task: that it closed it, or that it is finished, or dropped, while a prompt still waits.
function planSays(f) {
  if (!f.plan) return null;
  if (f.plan.dropped) return t(f.closedByPlan ? 'plan.closedDropped' : 'pane.planDropped');
  if (f.closedByPlan) return t('plan.closedByPlan', { why: f.plan.why });
  return f.plan.finished ? t('pane.planFinished', { why: f.plan.why }) : null;
}

// ---------- what can be changed ----------

// Goals with their milestones under them; a reached or dropped one stays in the list, so an old link still shows. A goal
// nobody was asked about reads so, and cannot be chosen: "none" is then a choice, which the page saves.
function goalOptions(f) {
  const closed = (o) => (o.status === 'active' ? '' : ` (${t(GOAL_STATUS_NAMES[o.status]).toLowerCase()})`);
  const roots = state.goals.filter((o) => !o.parent).sort((a, b) => (a.status !== 'active') - (b.status !== 'active'));
  return [...(f.goalNeverAsked ? [['?', t('pane.neverAsked'), { disabled: '' }]] : []), ['', t('pane.noGoal')],
    ...roots.flatMap((o) => [[o.id, noFinalStop(o.title) + closed(o)], ...milestonesOf(o).map((m) => [m.id, ' ' + noFinalStop(m.title) + closed(m)])])];
}
// The date the task takes when it has none of its own, and whose it is.
function inheritedDue(f) {
  if (f.due || !f.effectiveDue) return t('pane.noDate');
  const o = goalOf(f.goal), code = o?.parent && o.due === f.effectiveDue ? 'pane.dueFromMilestone' : 'pane.dueFromGoal';
  return t(code, { date: shortDate(f.effectiveDue) });
}
// Each status with the word of the page; a wait or a stop is no status to choose, and is in the list only while it is the
// task's. One chosen by the person says so, and the list then has the way back. One that says nothing is the task's own, found by
// Zordon: to keep it the list has one more line, "stays in progress", since picking the option already selected is no change
// for the browser.
const CHOOSABLE = ['todo', 'doing', 'paused', 'done'], AUTO = '*', ITSELF = '=';
const statusBy = (f) => (f.statusChosen || !CHOOSABLE.includes(f.status) ? f.status : ITSELF);
function statusOptions(f) {
  const name = (v) => t('pane.status', { status: v });
  const line = (v) => [v, v !== f.status ? name(v) : t(f.statusChosen ? 'pane.byYou' : 'pane.stays', { value: name(v) })];
  return [...(f.statusChosen ? [] : [[statusBy(f), name(f.status), { disabled: '' }]]), ...CHOOSABLE.map(line), ...(f.statusChosen ? [[AUTO, t('pane.auto')]] : [])];
}
function areaOptions(p, f) {
  const all = [...p.areas.map((a) => [a.id, a.name]), ['', t('pane.noArea')]], now = all.find(([v]) => v === f.area) ?? all.at(-1);
  const line = (one) => (one !== now ? one : [now[0], t(f.areaChosen ? 'pane.areaByYou' : now[0] ? 'pane.areaStays' : 'pane.noAreaStays', { value: now[1] })]);
  if (f.areaChosen) return [...all.map(line), [AUTO, t('pane.autoArea')]];
  return [[ITSELF, now[1], { disabled: '' }], ...all.map(line)];
}

// "Annulla" sends back what the server answered to the choice: what it replaced is put back as it was, with its time, so a
// wait or a pause that came before comes back too. Sent as a new choice, it would end them.
const saveStatus = (p, f) => async (status) => {
  try {
    // notInPlan: why its plan, every batch of which is closed, could not be told that it is done.
    const { undo, notInPlan } = await post('/api/task', { project: p.id, key: f.key, planAt: f.planAt, status: status === AUTO ? 'auto' : status, waits: waitsShown(f) });
    await load();
    notify(notInPlan ? t('notice.notInPlan', { why: notInPlan }) : t('notice.taskStatus', { status }), safely(async () => { await post('/api/undo-status', { project: p.id, key: f.key, ...undo }); await load(); }));
    return true;
  } catch (e) { notify(e.message); return false; }
};

// The fields whose joined tasks chose differently leave the others and stand here, until the person keeps one value: it is
// sent back exactly as the server gave it, and the others are dropped. A wait's date goes with the wait it is shown for, and
// a status with the waits shown. A problem a card had with such a field comes here with it.
const FIELDS = { title: 'pane.name', goal: 'pane.goal', due: 'pane.due', by: 'pane.by', readyWhen: 'panel.readyWhen', notes: 'panel.notes',
  priority: 'panel.priority', area: 'panel.area', status: 'panel.status' };
function conflicts(p, f, problems) {
  if (!f.conflicts.length) return null;
  const keep = (field, value) => safely(async () => {
    await post('/api/conflict', { project: p.id, key: f.key, field, value, ...(field === 'by' && { wait: f.wait?.id }), ...(field === 'status' && { waits: waitsShown(f) }) });
    await load();
    notify(t('notice.choiceKept'));
  });
  return el('section', { class: 'settle' }, heading(t('pane.settle')), el('small', {}, t('pane.settleHelp')),
    f.conflicts.map(({ field, values }) => {
      const name = Object.hasOwn(FIELDS, field) ? t(FIELDS[field]) : field, texts = choiceTexts(p, field, values.map((c) => c.value));
      return el('div', { class: 'part' }, el('small', { id: 'conflict-' + field }, name),
        el('ul', { 'aria-labelledby': 'conflict-' + field }, values.map((c, i) => el('li', {},
          // A task made on the page always has a title: an empty one stays in view, with the reason in place of the choice.
          field === 'title' && f.manual && !(typeof c.value === 'string' && c.value.trim())
            ? el('p', { class: 'row' }, el('span', {}, texts[i]), el('small', {}, t('panel.titleNeeded')))
            : el('button', { class: 'row', id: `conflict-${field}-${i}`, onclick: keep(field, c.value) }, el('span', { class: field === 'notes' ? 'whole' : null }, texts[i]),
              el('small', { class: 'does' }, t('panel.keep')))))),
        problems(field).map((x) => el('small', {}, x.text)));
    }));
}

// The review whose findings are being applied: how many of its groups are, and the first still open, which is the work now.
const review = ({ ref, done, total, next }) => [fact(t('pane.review', { ref }), t('pane.applied', { count: done, total })),
  about(next.title ? t('card.roundNext', { code: next.code, title: next.title }) : t('card.roundNextCode', { code: next.code }))];

function facts(p, f, of, has, problems) {
  const said = (field) => problems(field).map((x) => about(x.text)), save = (fields, e) => saveTask(p, f, fields, e);
  const reviews = p.reviews.filter((r) => r.key === f.key), w = f.wait, plan = planSays(f);
  return el('dl', {},
    w && has('by') && [fact(t('pane.by'), dateField({ id: 'field-by', of: `${of}|${w.id}`, label: t('pane.by'), date: w.by, never: w.dateNeverAsked,
      empty: t(w.dateNeverAsked ? 'pane.neverDecided' : 'pane.noDate'), save: (by, e) => decide(p, f, 'by', by, w.dateNeverAsked ? null : w.by, e, { wait: w.id }) })), said('by')],
    has('status') && [fact(t('panel.status'), choice({ id: 'field-status', of, label: t('panel.status'), chosen: statusBy(f), options: statusOptions(f), save: saveStatus(p, f) })),
      f.status === 'waiting' && about(t(!f.wait.batches ? 'pane.waitEnds' : canWrite(p, f) ? 'pane.batchWaitMarks' : 'pane.batchWaitEnds')), plan && about(plan), said('status')],
    has('goal') && [fact(t('pane.goal'), choice({ id: 'field-goal', of, label: t('pane.goal'), chosen: f.goalNeverAsked ? '?' : f.goal || '', options: goalOptions(f), save: (goal) => save({ goal }) })), said('goal')],
    has('due') && [fact(t('pane.due'), dateField({ id: 'field-due', of, label: t('pane.due'), date: f.due, empty: inheritedDue(f), save: (due, e) => save({ due }, e) })), said('due')],
    has('priority') && fact(t('panel.priority'), choice({ id: 'field-priority', of, label: t('panel.priority'), chosen: f.priority,
      options: ['high', 'normal', 'low'].map((v) => [v, t('pane.priority', { priority: v })]), save: (priority) => save({ priority }) })),
    p.areas.length > 0 && has('area') && fact(t('panel.area'), choice({ id: 'field-area', of, label: t('panel.area'), chosen: f.areaChosen ? f.area || '' : ITSELF, options: areaOptions(p, f), save: (area) => save({ area: area === AUTO ? null : area }) })),
    // Its reviews, where its plan has no batch to show them under (see reviewsOf); one to give that names no batch is told here in any case.
    !reviewsInPlan(f) && f.round && review(f.round),
    !reviewsInPlan(f) && f.writing.map((w) => fact(t('pane.review', { ref: w.ref }), t('pane.beingWritten'))),
    reviews.filter((r) => !reviewsInPlan(f) || !underBatches(r)).length > 0 && fact(t('pane.toCodex'), reviews.filter((r) => !reviewsInPlan(f) || !underBatches(r)).map((r) => link('review-' + r.sessionId, r.id || r.title, () => choose('review', p.id + '|' + r.sessionId)))),
    f.usage.token > 0 && fact(t('pane.cost'), f.usage.unpriced.length ? t('pane.costWithout', { dollars: formatDollars(f.usage.dollars), models: words.list(f.usage.unpriced) }) : formatDollars(f.usage.dollars)));
}

// ---------- its conversations, and the prompts set aside ----------

function conversations(p, f, of) {
  if (!f.history.length) return null;
  const rows = f.history.map((s) => {
    const inside = [el('span', {}, s.title), el('small', {}, s.gone ? t('pane.gone', { when: shortTime(s.ts) }) : shortTime(s.ts))];
    return el('li', {}, opensVSCode() && !s.gone ? el('button', { class: 'row', id: 'open-' + s.sessionId, onclick: openInVSCode(p, s.sessionId) }, inside) : el('p', { class: 'row' }, inside));
  });
  return el('section', {}, heading(t('pane.conversations'), String(f.conversations)), shortList('history|' + of, rows, 5, 'pane.others'),
    f.conversations > f.history.length && el('small', {}, t('pane.kept', { count: f.history.length })));
}

// A prompt whose conversation is gone is discarded for good: its text goes from the summary at the next load. Not while
// Claude Code's conversations cannot be read, when every one shows as gone and Zordon lets no words go (B64).
const throwAway = (p, r) => {
  const forGood = r.gone && !state.conversationsUnreadable;
  return discard({ project: p.id, sessionId: r.sessionId, offerId: r.offerId, digest: r.digest }, t(forGood ? 'pane.discardedForGood' : 'pane.discarded'), forGood);
};
const commands = (...links) => el('p', { class: 'commands' }, links);
const readingLink = (id, on, onclick) => link(id, t(on ? 'pane.shut' : 'panel.readPrompt'), onclick);

// Why Zordon closed a prompt by itself, each kind of reason with its sentence, and, for a paste or a start, the sentence
// when its conversation is not known. count: how many cards, or starts of its batch, putting it back takes back.
const CLOSED_WHY = { paste: ['why.paste', 'why.pasteElsewhere'], batch: ['why.batch', 'why.batchElsewhere'], card: ['why.card'], replaced: ['why.replaced'],
  quiet: ['why.quiet'], legacy: ['why.legacy'] };
function closedWhy({ kind, title, count = 1 }) {
  const [named, elsewhere] = CLOSED_WHY[kind] || [];
  return !named ? '' : title || !elsewhere ? t(named, { title, count }) : t(elsewhere, { count });
}
function otherPrompts(p, f, of, offers) {
  const older = f.restarts.filter((r) => !offers.some((o) => o.restart && sameShown(o.restart, r))), closed = f.closedRestarts || [];
  const step = f.status === 'done' && f.nextStep && nextBatch(p, f), stepRead = step && `prompt|${of}|${step.id}`;
  if (!step && !older.length && !closed.length) return null;
  const title = (r) => el('p', { class: 'row' }, el('span', {}, r.title), el('small', {}, shortTime(r.ts)));
  return el('section', {}, heading(t('pane.otherPrompts')),
    step && el('ul', {}, el('li', {}, el('p', { class: 'row' }, el('span', {}, step.title)), expanded.has(stepRead) && el('p', { class: 'whole' }, step.text),
      commands(opensVSCode() && link('step-start', t(step.label), step.run), readingLink('step-read', expanded.has(stepRead), toggle(stepRead)),
        link('step-copy', t('pane.copy'), copyText(step.text, t('notice.promptCopied')))))),
    older.length > 0 && fold('older|' + of, t(f.status === 'doing' ? 'pane.older' : 'pane.leftPending', { count: older.length }), () => el('ul', {}, older.map((r) => {
      const key = `prompt|${of}|${shownAs(r)}`, open = expanded.has(key);
      return el('li', {}, title(r), open && el('p', { class: 'whole' }, r.prompt), commands(opensVSCode() && link('resume-' + shownAs(r), t('action.resume'), resumeInVSCode(p, r)), readingLink(key, open, toggle(key)),
        link('copy-' + shownAs(r), t('pane.copy'), copyText(r.prompt, t('notice.promptCopied'))), link('discard-' + shownAs(r), t('action.discard'), throwAway(p, r), 'quiet')));
    }))),
    closed.length > 0 && fold('closed|' + of, t('pane.closed', { count: closed.length }), () => shortList('closed-all|' + of, closed.map((r) => el('li', {}, title(r),
      el('small', {}, r.why.map(closedWhy).join(' ')), commands(link('putback-' + shownAs(r), t('action.putBack'), putBackInWait(p, r))))), 5, 'pane.moreOthers')));
}

// ---------- the panel ----------

export function taskPanel(key) {
  const found = findTask(key);
  if (!found) return null;
  const { p, f } = found, of = p.id + '|' + f.key;
  if (here.of !== of) here = { of, picked: null, reading: null, asking: false, dropping: null };
  const offers = offersOf(p, f);
  // A prompt that is offered no more takes its choice with it: back later, it would be chosen again by nobody.
  for (const k of ['picked', 'reading']) if (!offers.some((o) => o.id === here[k])) here[k] = null;
  const offer = offers.find((o) => o.id === here.picked) ?? offers[0], reading = Boolean(offer) && here.reading === offer.id;
  const split = (field) => f.conflicts.some((c) => c.field === field), has = (field) => !split(field);
  // Where a problem of a card is said: under the field it is about, when that field is on screen; else where the panel says
  // where the work is, as for a problem of the words of a card or of the whole card.
  const shown = { by: Boolean(f.wait), status: true, goal: true, due: true, readyWhen: true };
  const problems = (field) => f.cardProblems.filter((x) => x.field === field), aside = f.cardProblems.filter((x) => !shown[x.field]);
  const set = (fields) => () => { Object.assign(here, fields); draw(); };
  const ask = (asking, focus) => { set({ asking })(); document.getElementById(focus)?.focus(); };
  const texts = { 'data-draft-of': of };
  return {
    // The bug or the proposal it was started from, or the kind of the note, still to register, it was born as.
    state: [light(f.status), stateOf(f), tagOf(p, f) ?? (f.kind && el('span', { class: 'tag ' + f.kind }, t(REGISTERS[f.kind].unregistered)))],
    name: nameField(t('pane.name'), { id: 'field-title', ...texts, onchange: (e) => decide(p, f, 'title', oneLine(e.target.value), oneLine(f.label), e) }, f.label),
    where: el('a', { href: '#/p/' + p.id }, p.name),
    body: [
      tale(f, offer, reading, aside),
      offers.length > 1 && el('fieldset', { class: 'which' }, el('legend', {}, t('pane.which')), offers.map((o) => el('label', { class: 'row' },
        el('input', { type: 'radio', name: 'which', id: 'which-' + o.id, checked: o === offer ? '' : null, onchange: set({ picked: o.id, reading: null }) }), el('span', {}, o.title), o.when && el('small', {}, o.when)))),
      (offer || f.manual) && commands(offer && readingLink('read', reading, set({ reading: reading ? null : offer.id })),
        offer && link('copy', t('pane.copy'), copyText(offer.text, t('notice.promptCopied'))),
        // Its own id, as the older ones have: the focus never comes back on the button of the next prompt, which Enter would discard too.
        offer?.restart && link('discard-' + shownAs(offer.restart), t('action.discard'), throwAway(p, offer.restart), 'quiet'),
        f.manual && offer?.id !== 'start' && (opensVSCode() ? link('start', t('pane.newConversation'), startWith(p, f, { mode: 'start' }))
          : link('start', t('pane.copyStart'), copyText(f.startPrompt, t('notice.promptCopied'))))),
      planPart(p, f, of, offer),
      conflicts(p, f, problems),
      facts(p, f, of, has, problems),
      has('readyWhen') && (f.readyFromPlan && !f.planAt ? el('section', { id: 'said-ready' }, heading(t('panel.readyWhen')), el('p', {}, f.readyWhen)) : [writing(t('panel.readyWhen'), { id: 'field-ready', ...texts, placeholder: t('panel.readyWhenPlaceholder'), onkeydown: enterSaves,
        onchange: (e) => decide(p, f, 'readyWhen', e.target.value.trim(), f.readyWhen.trim(), e, { planAt: f.planAt, was: textUnder(e.target) }) }, f.readyWhen), problems('readyWhen').map((x) => el('small', {}, x.text)), f.readyFromPlan && el('small', { class: 'from-plan' }, t('pane.fromPlan'))]),
      has('notes') && writing(t('panel.notes'), { id: 'field-notes', ...texts, placeholder: t('panel.notesPlaceholder'), onchange: (e) => saveTask(p, f, { notes: e.target.value }, e) }, f.notes),
      conversations(p, f, of),
      otherPrompts(p, f, of, offers),
      f.manual && erase({ id: 'delete', label: t('panel.delete'), question: t(f.conversations ? 'pane.deleteKept' : 'pane.deleteAsk'), asking: here.asking, ask, yes: safely(async () => {
        await post('/api/manual-task', { project: p.id, key: f.key, delete: true });
        await load();
        notify(t('notice.taskDeleted'));
      }) }),
    ],
    ...mainButton(p, f, offer),
  };
}

// A plan left behind by a commit that closed one of its batches: what does not add up, and the request that has Claude put it right.
export function behindPanel(key) {
  const found = findTask(key);
  if (!found?.f.check.length) return null; // the plan has been put right meanwhile
  const { p, f } = found, read = 'behind|' + key, open = expanded.has(read);
  // Tasks on the same plan have one request, the one of Today, with the batches of them all.
  const own = f.check.map((c) => c.code), plan = state.agenda.find((v) => v.kind === 'plan' && v.project === p.id
    && findTask(p.id + '|' + v.key)?.f.file === f.file && own.every((code) => v.codes.includes(code)));
  const codes = plan?.codes ?? own, request = plan?.text ?? f.checkRequest;
  return {
    state: [light(f.status), t('pane.behind')],
    name: el('h2', {}, f.label),
    where: el('a', { href: '#/p/' + p.id }, p.name),
    body: [
      el('div', { class: 'tale' }, open ? el('p', { class: 'whole' }, request) : [el('p', {}, t('check.text', { codes: words.list(codes), count: codes.length })), el('p', {}, t('pane.behindHelp', { project: p.name }))]),
      commands(link('read', t(open ? 'pane.shutRequest' : 'pane.readRequest'), toggle(read))),
      el('dl', {}, fact(t('pane.task'), link('behind-task', t('pane.openTask'), () => choose('task', key))),
        f.plan?.total > 0 && fact(t('pane.plan'), t('pane.batches', { count: f.plan.done, total: f.plan.total })), f.file && about(f.file)),
    ],
    act: { label: t('pane.copyRequest'), icon: 'copy', run: copyText(request, t('notice.requestCopied', { project: p.name })) },
  };
}

// A review request still to be pasted in Codex: `key` is the project and the conversation that wrote it. One with no number
// has the title of its conversation.
export function reviewPanel(key) {
  const i = key.indexOf('|'), p = projectOf(key.slice(0, i)), r = p?.reviews.find((x) => x.sessionId === key.slice(i + 1));
  if (!r) return null;
  const task = p.tasks.find((f) => f.key === r.key), read = 'review|' + key, open = expanded.has(read);
  return {
    state: [light('review'), t('pane.toCodex')],
    name: el('h2', {}, r.id ? t('pane.review', { ref: r.id }) : r.title),
    where: el('a', { href: '#/p/' + p.id }, p.name),
    body: [
      el('div', { class: 'tale' }, el('p', { class: open ? 'whole' : null }, open ? r.prompt : t('pane.reviewHelp'))),
      commands(link('read', t(open ? 'pane.shutText' : 'pane.readText'), toggle(read)), link('discard', t('action.discard'), discard({ sessionId: r.sessionId, kind: 'review' }, t('notice.reviewDiscarded')), 'quiet')),
      el('dl', {}, task && fact(t('pane.task'), link('review-task', numbered(task), () => choose('task', p.id + '|' + task.key))), fact(t('pane.lastTime'), whenWritten(r.ts))),
    ],
    act: { label: t('pane.copyReview'), icon: 'copy', run: copyText(r.prompt, t('notice.reviewCopied')) },
  };
}
