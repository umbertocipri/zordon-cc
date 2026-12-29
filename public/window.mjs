// The window: on the left the pages, the projects and the limits, in the centre the page, on the right what is chosen in
// it.

import { $, fitHeight, fadeWhereItGoesOn } from './dom.mjs';
import { state } from './data.mjs';
import { draw } from './draw.mjs';
import { start } from './load.mjs';
import { drawPanel } from './panel.mjs';
import { taskPanel, reviewPanel, behindPanel } from './task.mjs';
import { todayPage } from './today.mjs';
import { goalsPage } from './goals.mjs';
import { projectPage } from './project.mjs';
import { settingsPage } from './settings.mjs';
import { drawGuide } from './guide.mjs';
import { SCREEN_PANELS, drawAlarms, helping, unreadableView, drawUnread, watchForIt } from './screens.mjs';
import { undrawn } from './fields.mjs';
import { listenForEvents } from './notifications.mjs';
import { drawPages, showProject, drawLimits, limitsShown, limitsRead, keepLimitsFresh } from './side.mjs';

// ---------- the pages ----------

// Each page is an object of its own file: `view` draws it, `first` says what it chooses by itself, `panels` draws what only
// it can choose.
const PAGES = { today: todayPage, goals: goalsPage, project: projectPage, settings: settingsPage };
const TITLES = { today: 'view.today', goals: 'view.goals', settings: 'view.settings' };
// A page longer than the window says so with a fade at its end, unless its foot closes it (see window.css).
fadeWhereItGoesOn($('#view'));

// ---------- the look ----------

// The stylesheet follows data-look, which the server writes in the page before it is drawn: here it changes with the
// setting, saved perhaps in another tab. The bar of the browser, which Safari colours as the page, has to be told.
function wear(look = document.documentElement.dataset.look) {
  document.documentElement.dataset.look = look;
  $('meta[name=theme-color]').content = getComputedStyle($('#side')).backgroundColor;
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => wear());
wear();

// ---------- the left column in a narrow window ----------

function openMenu(open) {
  document.body.classList.toggle('menu-open', open);
  $('#menu').setAttribute('aria-expanded', String(open));
}
$('#menu').addEventListener('click', () => openMenu(!document.body.classList.contains('menu-open')));
$('#nearest').addEventListener('click', () => openMenu(true));
// It closes with Esc, which gives the focus back to its button, with a click beside it, and with a page chosen in it.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || !document.body.classList.contains('menu-open')) return;
  if ($('#side').contains(document.activeElement)) $('#menu').focus();
  openMenu(false);
});
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.side, .top button')) openMenu(false); });

// ---------- the address ----------

// Back and Forward change the address, or only what is chosen beside it (see panel.mjs), which the browser says with a
// popstate alone; a link in the page says both. What has been drawn is not drawn twice.
let drawnAt = null;
const place = () => location.hash + JSON.stringify(history.state);
const moved = () => { if (place() !== drawnAt) { openMenu(false); draw(); } };
window.addEventListener('popstate', moved);
window.addEventListener('hashchange', moved);

// ---------- the start ----------

// What the panel can show, by kind (see panel.mjs).
const PANELS = Object.assign({ task: taskPanel, review: reviewPanel, behind: behindPanel }, SCREEN_PANELS, ...Object.values(PAGES).map(({ panels }) => panels));

// The boxes that grow with their text are as tall as it is, once every text is in and whenever they change width.
function fitTexts() { for (const box of document.querySelectorAll('textarea.grows')) fitHeight(box); }
window.addEventListener('resize', fitTexts);
document.fonts.addEventListener('loadingdone', fitTexts);

// While the guide of the first start is open the window under it is empty.
const unlessGuided = (draws) => (route) => (state.settings.guide ? [] : draws(route));
// A page that cannot be drawn says so in its place, and the rest stands: the left column still leads elsewhere.
const orSay = (draws) => (route) => { try { return draws(route); } catch (e) { return undrawn(e, 'h1'); } };
watchForIt();
start({
  views: Object.fromEntries(Object.entries(PAGES).map(([name, { view }]) => [name, unlessGuided(orSay(view))])),
  titles: TITLES,
  unreadable: unlessGuided(unreadableView),
  unread: drawUnread,
  bar: (route) => {
    $('#tip').classList.remove('visible'); // what it named may be gone
    document.body.classList.remove('mute');
    drawAlarms();
    drawPages(route);
    drawLimits();
    drawGuide();
  },
  helping,
  panel: (route) => {
    // Under the guide the panel is empty whatever the address names: Enter would start work nobody sees.
    const { guide } = state.settings, first = (r) => (guide ? null : r.blocked ? { kind: 'mend', key: 'zordon' } : PAGES[r.view].first(r));
    // Over the screen of the conversations only what was chosen there counts, from the lines above it.
    drawPanel(route, { panels: route.blocked ? SCREEN_PANELS : PANELS, first, heeds: !guide && (!route.blocked || Boolean(history.state?.overScreen)) });
    drawnAt = place(); // once what is gone has left the address
  },
  limitsShown, limitsRead,
  measure: fitTexts,
  viewShown: () => { showProject(); $('#view').scrollTop = 0; },
  loaded: () => { wear(state.settings.look); listenForEvents(); },
});
keepLimitsFresh();
