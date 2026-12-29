// The notifications: a task that waits for the person.

import { shared, ui } from './shared.mjs';
import { t } from './words.mjs';
import { state, projectOf, taskHref } from './data.mjs';
import { post, notify, safely } from './requests.mjs';
import { draw } from './draw.mjs';
import { load, loadShown } from './load.mjs';

// The server says when a conversation has stopped and nobody has answered for 2 minutes (GET /api/events, see tellDue in
// server.mjs), and the page notifies it through the browser. One tab alone listens, the one that holds a lock the tabs
// share: with a stream per tab each wait would be notified once per tab, and six tabs would take every connection a
// browser allows to one site. When that tab closes, the next one takes over.
export const canNotify = () => 'Notification' in window && 'locks' in navigator;
export const mayNotify = () => canNotify() && Notification.permission === 'granted';
export let stopListening = null; // lets go of the lock, or of the wait for it, and of the stream; null when this tab wants neither
export function listenForEvents() {
  const wanted = shared.power !== 'off' && state.settings.taskNotifications && mayNotify();
  if (wanted === Boolean(stopListening)) return;
  if (!wanted) return stopListening();
  const over = new AbortController();
  stopListening = () => { stopListening = null; over.abort(); };
  navigator.locks.request('zordon-events', { signal: over.signal }, () => new Promise((release) => {
    const events = new EventSource('/api/events');
    events.addEventListener('message', (e) => showNotification(JSON.parse(e.data)));
    // The browser opens the stream again by itself when the server restarts. When it gives up instead, the lock goes to
    // another tab, and this one asks for it again at its next load.
    events.addEventListener('error', () => { if (events.readyState === EventSource.CLOSED) stopListening?.(); });
    over.signal.addEventListener('abort', () => { events.close(); release(); });
  })).catch(() => {}); // let go while it waited for its turn
}

// What each kind of event says; a permission asked for one of these two tools is a question of its own.
const EVENT_TEXTS = { waiting: 'agenda.waiting', restart: 'notify.restart', otherWork: 'notify.otherWork', permission: 'notify.permission', stopped: 'notify.stopped', error: 'notify.error' };
const QUESTION_TEXTS = new Map([['AskUserQuestion', 'notify.question'], ['ExitPlanMode', 'notify.plan']]);
function showNotification({ kind, project, key, session, title, what, tool }) {
  const text = t(QUESTION_TEXTS.get(tool) ?? EVENT_TEXTS[kind], { what, tool });
  const name = projectOf(project)?.name ?? project; // a project followed since this tab's last load has only its id here
  // The project comes first: macOS cuts a long text at its end (B90).
  const n = new Notification(title || name, { body: `${name} · ${what ? text : text.replace(/:\s*$/, '.')}` });
  n.addEventListener('click', () => { n.close(); openEvent({ project, key, session }); });
}
// The click opens the task the board shows now: by its key or, if tasks joined meanwhile, the one that holds the
// conversation. A conversation in no task opens its project.
const openEvent = safely(async ({ project, key, session }) => {
  window.focus();
  await loadShown();
  const tasks = projectOf(project)?.tasks ?? [];
  const f = tasks.find((x) => x.key === key) ?? tasks.find((x) => x.history.some((s) => s.sessionId === session));
  location.hash = f ? taskHref(project, f.key) : '#/p/' + project;
});

// Shows a notification of trial, saying `text`. Some browsers say they can show them and refuse the first one.
export function tryNotification(text, cannot) {
  try { new Notification('Zordon', { body: text }); } catch {
    ui.notificationsFail = true;
    throw new Error(cannot);
  }
  ui.notificationTried = true;
}

// Turned on, the browser is asked first, inside the click, as some browsers want; then a first notification shows, and
// only then the choice is saved, with whatever is saved along with it (`also`). The page cannot know whether the system
// showed that notification, so Settings asks the person to look (ui.notificationTried). `cannot`: what a browser that
// cannot show them is told.
let notificationClicks = 0;
export async function setNotifications(on, { also = {}, cannot = t('settings.notificationsCannot') } = {}) {
  const click = ++notificationClicks;
  try {
    if (on && await Notification.requestPermission() !== 'granted') throw new Error(t('settings.notificationsRefused'));
    if (click !== notificationClicks) return; // turned off again before the browser had its answer
    if (on) tryNotification(t('notify.on'), cannot);
    await post('/api/settings', { taskNotifications: on, ...also });
    ui.notificationTried = on;
    await load();
  } catch (e) {
    notify(e.message);
    draw(); // the box goes back to what is saved
  }
}
