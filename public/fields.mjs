// The pieces of the panel: what is read, and what is changed where it stands. Every field says what it belongs to (`of`),
// since the same ones come back for the next thing chosen: what is typed for one never goes into the other (see
// drafts.mjs).

import { el, icon, fitHeight, expanded } from './dom.mjs';
import { t, dayMonth, localDay } from './words.mjs';
import { enterSaves, settledText, noteSent } from './drafts.mjs';
import { draw } from './draw.mjs';

// ---------- what is read ----------

export const fact = (name, ...value) => [el('dt', {}, name), el('dd', {}, value)];
// A note under a value: it is about that value, and begins on the left as its name does.
export const about = (...text) => el('dd', { class: 'about' }, text);
export const link = (id, label, onclick, kind = '') => el('button', { class: `link ${kind}`.trim(), id, onclick }, label);
export const heading = (text, note) => el('h3', {}, text, note != null && el('small', {}, note));

// What the person opens and closes in the panel stays so through every redraw.
export const toggle = (key) => () => { if (!expanded.delete(key)) expanded.add(key); draw(); };
// A line that opens what is under it.
export const fold = (key, name, inside) => [
  el('button', { class: 'row fold', id: key, 'aria-expanded': String(expanded.has(key)), onclick: toggle(key) }, icon('fold'), el('span', {}, name)),
  expanded.has(key) && el('div', { class: 'inside' }, inside())];
// A long list stops on whole entries and says how many are left; one entry left over is shown. Gives the entries to draw,
// and the button that shows the others.
export function cutAt(key, entries, length, others) {
  const all = expanded.has(key), cut = entries.length > length + 1;
  return [cut && !all ? entries.slice(0, length) : entries,
    cut && el('button', { class: 'more', id: key, 'aria-expanded': String(all), onclick: toggle(key) }, all ? t('pane.fewer') : t(others, { count: entries.length - length }))];
}
export function shortList(key, rows, length, others) {
  const [first, more] = cutAt(key, rows, length, others);
  return [el('ul', {}, first), more];
}

// In place of what cannot be drawn, as for a file written by hand that lacks a part.
export const undrawn = (error, title) => { reportError(error); return [el(title, {}, t('undrawn.title')), el('p', { class: 'lead' }, t('undrawn.said'))]; };

// ---------- what is changed where it stands ----------

const value = (said, control) => el('span', { class: 'value' }, said, icon('fold'), control);

// A value chosen from a list. The system's own list lies, transparent, over the words: it opens and is read out as every
// browser does it. Refused, the choice goes back to what it was: `save` gives false.
export function choice({ id, of, label, chosen, options, save }) {
  const said = el('span', {}, options.find(([v]) => v === chosen)?.[1].trim());
  const list = el('select', { id, 'data-draft-of': of, 'aria-label': label, onchange: async () => {
    said.textContent = list.selectedOptions[0].textContent.trim();
    if (await save(list.value) === false) draw();
  } }, options.map(([v, text, attrs]) => el('option', { value: v, selected: v === chosen ? '' : null, ...attrs }, text)));
  return value(said, list);
}

// A date, written over the system's own field, which lies transparent over the words and opens its calendar. The words
// follow the field, not only the server: they are written again at every change of it, a draft put back included. While it
// is typed from the keyboard the field itself shows, and it is saved once it is left: a year half typed is a date too, for
// the browser, and each key would save one. Left with a part missing, it is no date and no choice of having none, though the
// browser gives the same empty text for both: the date from before comes back. With no `save` it is one field of a form,
// which reads it as it is sent, and there is no button to clear it. `empty`: what an empty date reads; `never`: nobody ever
// decided it, and "no date" is an answer.
export function dateField({ id, of, label, date, empty = t('pane.noDate'), never = false, save }) {
  let typing = false;
  const said = el('span', {}), box = value(said);
  const type = (on) => { typing = on; box.classList.toggle('typing', on); };
  const write = () => { said.textContent = field.value ? dayMonth(localDay(field.value)) : empty; field.classList.toggle('empty', !field.value); };
  const field = el('input', { type: 'date', id, 'data-draft-of': of, 'aria-label': label, value: date || null, oninput: write,
    onclick: () => { try { if (!typing) field.showPicker(); } catch { /* the field works without it */ } },
    onkeydown: (e) => { if (e.key === 'Enter') type(false); else if (/^(\d|Arrow.*|Backspace|Delete)$/.test(e.key)) type(true); },
    onblur: () => { if (field.isConnected) type(false); },
    onchange: (e) => {
      if (!save || (typing && field.isConnected)) return false;
      if (!field.validity.badInput) return save(field.value, e);
      field.value = field.defaultValue;
      noteSent(field);
      write();
      return false;
    } });
  box.append(field);
  write();
  return [box, save && (date || never) && el('button', { class: 'quiet', id: id + '-none', onclick: () => save('') }, t(date ? 'pane.clear' : 'pane.noDate'))];
}

// A text of any length, in a box that grows with it.
export const writing = (label, attrs, text) => el('div', { class: 'part' }, el('label', { for: attrs.id }, label),
  el('textarea', { class: 'grows', rows: 2, oninput: (e) => fitHeight(e.target), ...attrs }, text));
// The name of what is chosen, changed where it stands: Enter saves it, Esc puts back the one before and does only that.
export const nameField = (label, attrs, text) => el('h2', {}, el('textarea', { class: ['grows', text.length > 44 && 'long'].filter(Boolean).join(' '), rows: 1,
  'aria-label': label, title: t('pane.rename'), oninput: (e) => fitHeight(e.target), onkeydown: (e) => {
    if (e.key !== 'Escape') return enterSaves(e);
    e.preventDefault();
    e.target.value = settledText(e.target);
    fitHeight(e.target);
    e.target.blur();
  }, ...attrs }, text));

// Deleting asks where it was pressed, and says what stays. `asking`: the key of what is being asked about; `does`: the words
// of the answer that does it.
export const erase = ({ id, label, question, does = t('action.delete'), yes, asking, ask }) => el('div', { class: 'part leave' }, asking
  ? [el('p', {}, question), el('p', { class: 'commands' }, link(id + '-yes', does, yes, 'risk'), link(id + '-no', t('pane.cancel'), () => ask(false, id)))]
  : link(id, label, () => ask(true, id + '-no'), 'quiet'));
