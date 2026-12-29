// Saving what the person chooses or writes in a field.

import { post, notify, safely, ServerOff } from './requests.mjs';
import { TEXT_FIELD, keepUnanswered, forgetUnanswered, noteSaved } from './drafts.mjs';
import { loadCount, drawnLoad, load } from './load.mjs';

// A text is saved as its field is left, and what leaves it is often a press on a button. Drawn again with the mouse still
// down, the page would take that button away, and the click with it: so the drawing waits for the mouse to be let go, a
// second at most, since a press that ends in a menu of the system is never told to the page.
let press = Promise.resolve(), letGo = null;
document.addEventListener('pointerdown', () => { press = new Promise((done) => { letGo = done; setTimeout(done, 1000); }); }, true);
for (const end of ['pointerup', 'pointercancel']) document.addEventListener(end, () => letGo?.(), true);

// The field that a redraw has put in the place of one whose save was travelling, when it is of the same thing, still holds
// the text sent, and has sent none of its own since: that text is saved there too, or it would stay a draft for good, over
// what the server made of it.
function inItsPlace(field, text) {
  const now = document.getElementById(field.id), of = field.dataset.draftOf;
  return now !== field && of && now?.dataset.draftOf === of && now.value === text && !latestSave.has(now) ? now : null;
}

// Saves what a field holds, then redraws. Typing can go on while the request travels, so the text sent is taken now:
// when the server confirms, only that text becomes clean, and whatever was typed since stays a draft the redraw keeps.
// Only the latest save sent from a field may do it, so an older answer arriving late never marks newer text as saved.
// `change`, from decide, learns until which drawing the value sent stands for what the task will show.
const latestSave = new WeakMap(); // field → its latest save
export async function saveField(e, url, body, change = {}) {
  const field = e?.target?.matches?.(TEXT_FIELD) ? e.target : null;
  const sent = { text: field?.value };
  if (field) { latestSave.set(field, sent); forgetUnanswered(field); }
  try { await post(url, body); } catch (err) {
    change.until = 0; // refused: the task keeps what it had
    if (field && err instanceof ServerOff && latestSave.get(field) === sent) keepUnanswered(field, sent.text);
    throw err;
  }
  change.until = loadCount + 1; // the load below reads the state with it, and its drawing shows it
  if (field) noteSaved(field, sent.text);
  if (field && latestSave.get(field) === sent) {
    field.defaultValue = sent.text;
    const now = inItsPlace(field, sent.text);
    if (now) now.defaultValue = sent.text;
  }
  await press;
  await load();
}

// "Annulla" after something Zordon wrote in a project's file: the file goes back to what it was (see undoWrite in
// server.mjs). None when nothing was written. `then` runs once it has, before the page is read again.
export const takeBack = (undo, then) => undo && safely(async () => { await post('/api/undo-write', { id: undo }); then?.(); await load(); });

export async function saveGoal(id, fields, e) {
  try { await saveField(e, '/api/goal', { id, ...fields }); } catch (err) { notify(err.message); }
}

// Whether the server took it: refused, a list goes back to what it was, while a text stays to be corrected.
export async function saveTask(p, f, fields, e, change) {
  try { await saveField(e, '/api/task', { project: p.id, key: f.key, ...fields }, change); return true; } catch (err) { notify(err.message); return false; }
}
// A fact a handoff card can decide too is saved only when it changes what the task will show. Saved as it was, Enter
// in a field for instance, it would become the user's latest decision: the time of a choice nobody made, which would
// also hide the problem a card had with that field. What the task will show is the latest value the field sent and the
// server did not refuse, until the panel is drawn from a state read after the answer; until then the panel still shows
// the value from before, and an edit taken back to it ("Ready" sent, then "Draft" again) would never be sent. Both are
// compared as the server keeps them: `value` as it is sent, `shown` in the same form, or null when what the panel shows
// is no decision yet (a date never asked: any choice is one). `fields` go along: the wait a date is for, or `was`, the words
// of the plan the person saw under the new ones, which are those sent before when these have not been drawn yet.
const changes = new Map(); // 'project|task|field|wait' → the values sent and not yet drawn: [{ value, until }]
export function decide(p, f, field, value, shown, e, fields = {}) {
  const k = [p.id, f.key, field, fields.wait].join('|');
  const live = (changes.get(k) || []).filter((c) => drawnLoad < c.until);
  changes.set(k, live);
  const last = live.at(-1);
  if (value === (last ? last.value : shown)) return undefined;
  const change = { value, until: Infinity }; // until its answer (see saveField)
  live.push(change);
  return saveTask(p, f, { ...fields, ...(last && 'was' in fields && { was: last.value }), [field]: value }, e, change);
}
