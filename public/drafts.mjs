// What the person is typing, which a redraw never takes away: the focus and the text it holds, put back in the field that
// comes back, and when a field sends its text.

import { shared } from './shared.mjs';

// Everything is redrawn from the data after each change. What had the focus gets it back (ids are stable),
// with what was being typed in it, so saving one field never interrupts the next.
// The same id can come back for something else: the date of a wait, once a card brings the next wait, or any field of the
// window's panel, which shows one task after the other. Such a field names what it belongs to in data-draft-of, and what
// was typed goes back only into the field of that same thing: put into the next one, leaving the field would save it
// there. The focus does not go there either, or the words typed next would be saved there. A button of the panel belongs to
// what the panel shows: Back from one thing to another would leave the focus on "Discard", of the other.
export const TEXT_FIELD = 'input:not([type=checkbox]):not([type=radio]), textarea';

// ---------- what a field has already sent ----------

// The text a field sent with its latest `change`, whether or not the server took it; until it sends one, what it has to
// say is told from its defaultValue: the text the server has, or the last one it confirmed.
// The browsers do not agree on when they send a `change`. Chrome sends one to a field that a redraw removes, and Safari
// none (B97); none of them does for a text put in a field by a script, as a draft put back is, not even for a key typed in
// it and taken back (B26). So the page does not wait for the browser: it knows what each field sent, and sends the rest
// itself when the field is left, with Enter in a one-line field, and when a redraw takes the field away (see draw).
const sent = new WeakMap(); // field → the text
export const noteSent = (field) => { sent.set(field, field.value); };
export const settledText = (field) => sent.get(field) ?? field.defaultValue;
export const unsent = (field) => Boolean(field?.matches(TEXT_FIELD)) && field.value !== settledText(field);
// Through the field's own handler, which knows its task, also once the field is gone from the page.
export function sendUnsent(field) { if (unsent(field)) field.dispatchEvent(new Event('change')); }

// A text sent while Zordon does not answer is not saved, and does not count as sent. It goes back into its field whenever that
// one is drawn again, and once Zordon answers it is sent again, through the handler of its field, on the page or gone.
const unanswered = new Map(); // what the field belongs to, and its id → { field, id, of, text }
const nameOf = (field) => field.dataset.draftOf + ' ' + field.id;
export const forgetUnanswered = (field) => { unanswered.delete(nameOf(field)); };
export function keepUnanswered(field, text) {
  sent.delete(field);
  unanswered.set(nameOf(field), { field, id: field.id, of: field.dataset.draftOf, text });
  restoreUnanswered();
}
function restoreUnanswered() {
  for (const kept of unanswered.values()) {
    const n = document.getElementById(kept.id);
    if (!n || n === kept.field || n.dataset.draftOf !== kept.of) continue;
    if (n !== document.activeElement) putBack(n, kept);
    if (sent.get(n) === kept.text) sent.delete(n); // drawn again before its request had failed
    kept.field = n;
  }
}
export function sendUnanswered() {
  const all = [...unanswered.values()];
  unanswered.clear();
  // One being typed in again goes as it is left.
  for (const { field, text } of all) if (field !== document.activeElement || field.value === text) field.dispatchEvent(new Event('change'));
}

// The Enter that confirms text from an input method (Japanese, Chinese, Korean...) is not a save. Browsers flag it with
// `isComposing`; Safari sends the one that ends a composition with `isComposing` already false and key code 229.
export const composing = (e) => e.isComposing || e.keyCode === 229;
// Every field that saves by itself (see el): what the browser did not send goes as the field is left. A redraw takes the
// focus from the field as it removes it, which is not leaving it: draw judges that one. Left a moment before a redraw, as by
// a click on another entry, the field may be gone already when its text is sent.
export function sendsWhenLeft(field) {
  field.addEventListener('blur', () => { if (field.isConnected && !shared.replacing) queueMicrotask(() => sendUnsent(field)); });
  // In a one-line field, once the browser has sent its own; in a textarea Enter is a new line, or enterSaves.
  field.addEventListener('keydown', (e) => { if (e.key === 'Enter' && field.localName === 'input' && !composing(e)) setTimeout(() => sendUnsent(field)); });
}

// One-line texts shown in a growing textarea, so long ones wrap: Enter saves instead of starting a new line, and leaves
// the person in the field. Leaving it and coming back makes the browser count the text as sent: after a `change` sent by
// the script alone it would still compare with the text from before the edit, and an edit taken back to that text, then
// the field left, would send nothing. With nothing left to send, the `change` goes all the same: the field's own rule
// judges it, as for a text the server refused, tried again.
export function enterSaves(e) {
  if (e.key !== 'Enter' || composing(e)) return;
  e.preventDefault();
  const n = e.target;
  let seen = false;
  const see = () => { seen = true; };
  n.addEventListener('change', see);
  n.blur();
  n.focus({ preventScroll: true });
  n.removeEventListener('change', see);
  if (!seen) n.dispatchEvent(new Event('change'));
}

// The text the person saw in a field before writing over it. A redraw can bring another from the server under what is being
// typed, which nobody has read: the field that comes back keeps the one of the field it takes the place of, until a save.
const under = new WeakMap(); // field → the text
export const textUnder = (field) => under.get(field) ?? field.defaultValue;
export function noteSaved(field, text) {
  for (const n of [field, document.getElementById(field.id)]) if (n?.dataset.draftOf === field.dataset.draftOf) under.set(n, text);
}

// ---------- through a redraw ----------

const ownerOf = (n) => n.dataset.draftOf ?? n.closest('#panel')?.dataset.of;
export function rememberFocus() {
  const a = document.activeElement;
  if (!a || !a.id || a === document.body) return null;
  const isText = a.matches(TEXT_FIELD);
  return { field: a, id: a.id, of: ownerOf(a), text: isText ? a.value : null, typed: unsent(a),
    start: isText ? a.selectionStart : null, end: isText ? a.selectionEnd : null };
}
// Says whether the field came back for the same thing and took the focus: then it holds what was being typed in it.
// A field that cannot take the focus where it came back, as a goal's title moved into the closed archive, was left.
// What was typed is a text other than the clean one, or any text not sent yet (`typed`): typed since the field's last
// `change`, it is the person's even when it is the clean text again, as an edit taken back while its save travels, whose
// field comes back with the text that save sent.
export function restoreFocus(f) {
  const n = f && document.getElementById(f.id);
  if (!n || ownerOf(n) !== f.of) return false;
  n.focus({ preventScroll: true });
  if (document.activeElement !== n) return false;
  if (f.text != null && (f.typed || f.text !== f.field.defaultValue)) putBack(n, f);
  try { if (f.start != null) n.setSelectionRange(f.start, f.end); } catch { /* dates and numbers have no caret */ }
  return true;
}
// The text goes back with what its field had already sent, so that it is sent once. `input` tells the field what it holds
// now, as typing does: what grows with the text, and the words written over a date, follow it. A date with a part missing has
// no text to put back: the browser gives an empty one, which would become the choice of no date.
function putBack(n, { field, text }) {
  if (field.validity.badInput) return;
  under.set(n, textUnder(field));
  if (sent.has(field)) sent.set(n, sent.get(field));
  if (n.value === text) return;
  n.value = text;
  n.dispatchEvent(new Event('input'));
}

// What is written in a field the person has gone on from, and is not saved: the name of a new goal while its date is being
// chosen (B100), or a text the server refused. It lives in the page until it is sent, corrected, or left by choosing
// something else, whose fields belong to something else. Only the fields that say what they belong to: the others are
// saved one by one.
export const rememberDrafts = () => [...document.querySelectorAll('[data-draft-of]')]
  .filter((n) => n.id && n !== document.activeElement && n.matches(TEXT_FIELD) && n.value !== n.defaultValue)
  .map((field) => ({ field, id: field.id, of: field.dataset.draftOf, text: field.value }));
// `helping`: the panel shows what a line above the page leads to, as how to turn Zordon on again. Who goes there comes back:
// what was written in a form of the panel waits for it.
let aside = [];
export function restoreDrafts(drafts, helping) {
  const all = [...aside, ...drafts];
  aside = [];
  for (const d of all) {
    const n = document.getElementById(d.id);
    if (n && n !== document.activeElement && n.dataset.draftOf === d.of) putBack(n, d);
    else if (!n && helping && !sent.has(d.field)) aside.push(d);
  }
  restoreUnanswered();
  restoreUndone();
}

// The words an Undo has taken out of a file, for the field they were written in, to be put right. That field may be gone from
// the screen by then, one of another project with the same id in its place, or hold another note: they wait until it is there
// and empty, as long as the page stays open.
let undone = []; // [{ field, text }], the oldest first
function restoreUndone() {
  undone = undone.filter((words) => {
    const n = document.getElementById(words.field.id);
    if (!n || n.value || nameOf(n) !== nameOf(words.field)) return true;
    putBack(n, words);
    return false;
  });
}
// When they can go back at once, the field takes the focus too.
export function giveBack(field, text) {
  const words = { field, text };
  undone.push(words);
  restoreUndone();
  if (!undone.includes(words)) document.getElementById(field.id).focus();
}
