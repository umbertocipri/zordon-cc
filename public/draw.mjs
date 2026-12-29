// Drawing the page again from the data. What is drawn, the views, the panel and what stays around them, is given by
// window.mjs as it starts (see drawWith): this file keeps what holds for all of them, first of all what is being typed.

import { shared, ui } from './shared.mjs';
import { $ } from './dom.mjs';
import { t } from './words.mjs';
import { state, projectOf, readRoute } from './data.mjs';
import { rememberFocus, restoreFocus, rememberDrafts, restoreDrafts, sendUnsent } from './drafts.mjs';
import { askLimits } from './limits.mjs';

// The parts of the page, which gives them as it starts (see start), since it imports draw and draw cannot import it:
// - views: what draws each view, by its name in the address; titles: the codes of their names, for the tab's title;
// - unreadable: what draws the screen in place of any view while Claude Code's conversations cannot be read;
// - bar(route): draws what stays around the views;
// - helping(): whether the panel shows what a line above the page leads to (see restoreDrafts);
// - panel(route): draws the panel beside the page; while the screen of the conversations covers the page, the route says
//   `blocked` and names nothing. It takes no focus: that stays where it was, on the entry just chosen for instance;
// - limitsShown(): whether the limits of the plans are on screen, to be asked for; limitsRead(answer): takes what the
//   server answers (see askLimits);
// - unread(unanswered): draws what there is to say when the first reading fails, whether anyone answered or not;
// - measure(): places what only a measure can place, once every text is in;
// - viewShown(): brings the bar to the view, once another one is on screen;
// - loaded(): runs once each load is drawn (see readAndDraw).
export let page = null;
export const drawWith = (parts) => { page = parts; };

export let shown = null; // the address of the view on screen, which tells a new view from a refresh

const FULL_NAME = 'Zordon | Command Center'; // the product and its page, after the view's name in the tab's title

// The screen of conversations that cannot be read takes the view and the panel away without the person leaving the
// field being typed in: what it holds is kept here (with the address it was typed at), sent nowhere, and goes back
// into the same field at the first drawing past the screen, Try again or Go on anyway, if the address is still the
// same and the field is of the same thing, which the address does not always name. Gone to another address meanwhile, the
// person has left the field: what it held is sent once, as leaving it does, through the field's own handler, which knows
// its task; it never goes into a field of another task, whose fields have the same ids.
let outageDraft = null; // { …focus, hash }, as rememberFocus gives it
export function draw() {
  if (!state || shared.power === 'off') return; // turned off, the page keeps the screen that says so (see drawOff)
  const r = readRoute();
  const focus = rememberFocus(), drafts = rememberDrafts();
  const newView = r.base !== shown;

  // While Claude Code's conversations cannot be read, a screen says how to fix it in place of the view and its panel,
  // whose board is not up to date, until the person goes on anyway. A task's address stays, and opens once it goes.
  if (!state.conversationsUnreadable) ui.goOnUnreadable = false;
  const blocked = Boolean(state.conversationsUnreadable) && !ui.goOnUnreadable;
  shared.replacing = true;
  try {
    page.bar(r);
    $('#view').replaceChildren(...[blocked ? page.unreadable() : page.views[r.view](r)].flat(Infinity).filter(Boolean));
    page.panel(blocked ? { ...r, task: null, row: null, panel: null, blocked } : r);
  } finally { shared.replacing = false; } // a drawing that fails must not silence every later `change`
  askLimits();

  // A hashchange draws at once, the screen still up or not: the draft is saved as the person goes, with any refusal said
  // by the field's own handler.
  if (outageDraft && outageDraft.hash !== location.hash) { const { field } = outageDraft; outageDraft = null; sendUnsent(field); }
  const kept = blocked ? null : outageDraft;
  if (!blocked) outageDraft = null;
  const again = Boolean(kept) && restoreFocus(kept); // the field being typed in is back
  if (kept && !again) sendUnsent(kept.field);
  const back = !again && restoreFocus(focus);
  if (!blocked) {
    const helping = page.helping();
    restoreDrafts(helping && !back && focus?.field.dataset.draftOf ? [...drafts, focus] : drafts, helping);
  }
  // Measured once every text is in, the one being typed included: a long title put back by restoreFocus into a box
  // measured for the short title saved would be cut.
  page.measure();
  if (newView) { window.scrollTo(0, 0); page.viewShown(); } // in a narrow window it is the whole page that scrolls

  const p = r.view === 'project' && projectOf(r.project);
  const view = p ? p.name : page.titles[r.view] ? t(page.titles[r.view]) : null;
  document.title = view ? `${view} · ${FULL_NAME}` : FULL_NAME;
  shown = r.base;
  // Back for the same thing, the field holds what was typed, and Enter or leaving it saves it. Gone, or back where it
  // cannot take the focus, the field was left, as Esc or Back closing the panel leave it: what it had not sent is sent
  // from here, once, in every browser (see drafts.mjs). A wait's date whose next wait came meanwhile is sent too: with the
  // wait it was typed for, it is refused.
  if (back) return;
  // Taken away by the screen, the field was not left: what it holds waits in outageDraft, for the person leaving the
  // address or for the screen to go.
  if (blocked) {
    if (focus?.text != null && !focus.field.isConnected) outageDraft = { ...focus, hash: location.hash };
    return;
  }
  sendUnsent(focus?.field);
}
