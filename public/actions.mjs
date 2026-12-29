// What the person can do with a task, and how its choices read, wherever the page shows it.

import { t, DAY, noFinalStop, longDate } from './words.mjs';
import { goalOf } from './data.mjs';
import { post, notify, safely } from './requests.mjs';
import { load } from './load.mjs';
import { startWork } from './panel.mjs';

// ---------- the restart prompts and the conversations ----------

// Prompts left more than three days before the task's latest activity have probably been overtaken.
export const readyRestarts = (f) => (f.status === 'doing' ? f.restarts.filter((r) => Date.parse(f.last) - Date.parse(r.ts) < 3 * DAY) : []);

// The prompt is the one shown, by its offer, the conversation it is shown in and the digest of the words shown: the server refuses
// it once that conversation has offered another in its place, or other words under the same offer, rather than open
// words the person has not seen.
export const resumeInVSCode = (p, r) => startWork({ project: p.id, sessionId: r.sessionId, offerId: r.offerId, digest: r.digest, mode: 'new' }, t('notice.resumed'));
export const openInVSCode = (p, sessionId) => startWork({ project: p.id, sessionId, mode: 'open' }, t('notice.opened'));

// Discarding is undone from the notice. Not when it is final: the text of a restart prompt whose
// conversation is gone is dropped from the summary at the next load, so there would be nothing to bring back. While
// Claude Code's conversations cannot be read, every one shows as gone, and Zordon lets no words go: it is not final (B64).
// what: a restart prompt by its offer, { project, sessionId, offerId, digest }, which hides that prompt only, with the
// words shown, or a review by its conversation, { sessionId, kind: 'review' }.
export const discard = (what, message, permanent = false) => safely(async () => {
  await post('/api/discard', what);
  await load();
  if (permanent) return notify(message);
  notify(message, safely(async () => { await post('/api/discard', { ...what, discarded: false }); await load(); }));
});

// A restart prompt shown is known by its offer and the digest of its words: a newer prompt of the same conversation is
// another offer, and a fork's copy with other words is the same offer with other words, shown beside its original in the
// same task. Each is a block with ids of its own, opened by itself (B63). The same offer can show in two projects, as a
// fork made in another folder: what is open is kept by project too.
export const shownAs = (r) => r.offerId + '-' + r.digest;
export const sameShown = (a, b) => a.offerId === b.offerId && a.digest === b.digest;
export const putBackInWait = (p, r) => safely(async () => {
  const offer = { project: p.id, sessionId: r.sessionId, offerId: r.offerId, digest: r.digest };
  const { at } = await post('/api/put-back', { ...offer, check: r.check });
  await load();
  notify(t('notice.restartPutBack'), safely(async () => { await post('/api/put-back', { ...offer, putBack: false, at }); await load(); }));
});

// ---------- words ----------

const STATUS_NAMES = { waiting: 'status.waiting', todo: 'status.todo', doing: 'status.doing', stalled: 'status.stalled',
  paused: 'status.paused', done: 'status.done' };
const PRIORITY_NAMES = { high: 'priority.high', normal: 'priority.normal', low: 'priority.low' };
export const GOAL_STATUS_NAMES = { active: 'goal.active', reached: 'goal.reached', dropped: 'goal.dropped' };
// Why a plan has no batch to count, by the reason the server gives.
const NO_BATCHES = { dropped: 'card.allDropped', none: 'card.noBatchesYet' };
export const noBatches = (f) => t(NO_BATCHES[f.plan?.noBatches] || 'card.noBatches');

// A title is one line, as the brief lists it: a line break pasted into the field becomes a space. The server trims it.
export const oneLine = (text) => text.replace(/\s*[\r\n]+\s*/g, ' ').trim();

// The values kept for a field, in the words of the page. A goal or an area is shown by its name, and two can bear the
// same one: those rows add the id they keep, as a handoff card writes a goal. The other values are their own text.
export function choiceTexts(p, field, values) {
  const texts = values.map((v) => choiceText(p, field, v));
  return texts.map((x, i) => ((field === 'goal' || field === 'area') && typeof values[i] === 'string' && values[i]
    && texts.indexOf(x) !== texts.lastIndexOf(x) ? `${x} [${values[i]}]` : x));
}
// A value kept for a field, in the words of the page. '' is a field left empty, or the status left automatic.
function choiceText(p, field, value) {
  const has = (names) => typeof value === 'string' && Object.hasOwn(names, value);
  if (value === '' || value == null) {
    return t(field === 'status' ? 'panel.choiceAuto' : field === 'goal' ? 'panel.noGoal' : field === 'area' ? 'panel.noArea' : 'panel.choiceEmpty');
  }
  if (typeof value !== 'string') return JSON.stringify(value);
  if (field === 'goal' && goalOf(value)) {
    // A milestone is named with its goal: two goals can each have a "Launch".
    const o = goalOf(value), parent = o.parent && goalOf(o.parent);
    return noFinalStop(o.title) + (parent ? ', ' + t('focus.toward', { goal: noFinalStop(parent.title) }) : '');
  }
  if ((field === 'due' || field === 'by') && /^\d{4}-\d{2}-\d{2}$/.test(value)) return longDate(value);
  if (field === 'status' && has(STATUS_NAMES)) return t(STATUS_NAMES[value]);
  if (field === 'priority' && has(PRIORITY_NAMES)) return t(PRIORITY_NAMES[value]);
  if (field === 'area') return p.areas.find((a) => a.id === value)?.name || value;
  return value;
}

// What the task waits for: a sentence for each batch of its plan that waits, or the one of its card.
export const waitsOf = (f) => (f.wait?.batches ?? [f.wait]).filter((w) => w?.what).map((w) => t('pane.waitsFor', { what: noFinalStop(w.what) }));
// The batches of its plan the page shows waiting, by the ids of their waits: a status chosen passes over these and no other,
// so the server gets them with it (see chooseStatus in server.mjs).
export const waitsShown = (f) => (f.wait?.batches ?? []).filter((w) => w.id).map((w) => w.id);
