// The data the page shows, and where the page is: the address says it.

export let state = null; // the last /api/state
export const setState = (data) => { state = data; };

// Without the data, when Zordon did not answer from the start, only the browser says which computer it is.
export const onMac = () => (state ? state.settings.platform === 'darwin' : navigator.platform.startsWith('Mac'));
// Whether the computer Zordon runs on can open VS Code: where it cannot, the page offers the prompts to copy.
export const opensVSCode = () => state.settings.vscode;
export const projectOf = (id) => state.projects.find((p) => p.id === id);
// What in a project waits for the person, the number beside its name: reviews to hand over, plans to update, resumes
// ready, tasks waiting for them, each with its reviews.
const WAITING = ['waiting', 'review', 'plan', 'restart'];
export const waitingIn = (p) => state.agenda.filter((v) => v.project === p.id && WAITING.includes(v.kind));
export const goalOf = (id) => state.goals.find((o) => o.id === id);
export const milestonesOf = (o) => state.goals.filter((m) => m.parent === o.id)
  .sort((a, b) => (a.due || '9999').localeCompare(b.due || '9999'));
export function findTask(ref) {
  const i = ref.indexOf('|');
  const p = i > 0 && projectOf(ref.slice(0, i));
  // A plan's task was known by its file's name: an address kept from then, as in the history, still opens it.
  const key = ref.slice(i + 1), f = p && (p.tasks.find((x) => x.key === key) ?? p.tasks.find((x) => !x.manual && x.file === key));
  return f ? { p, f } : null;
}

// Routes live in the hash: #/today, #/goals, #/p/<id>, #/p/<id>/a/<area>, #/settings,
// and any of them can carry ?t=<project|key> to open a task's panel on top, or ?r=<project|row> the panel of a row of
// the bugs or the proposals: bug:<n>, proposal:<n> (bug:<n>#1 for the second row of a number two rows share), or
// note:<key> for a quick note still to register (see rowPanel).
// `panel` names whichever of the two is asked for, so that one opening is told from a redraw of the same.
// The addresses the page had in Italian, kept in bookmarks and in the history, still open the right view and panel.
const OLD_VIEWS = new Map([['oggi', 'today'], ['obiettivi', 'goals'], ['impostazioni', 'settings']]);
export function readRoute() {
  const h = location.hash.replace(/^#/, '') || '/today';
  const [path, query = ''] = h.split('?');
  const parts = path.split('/').filter(Boolean);
  const view = OLD_VIEWS.get(parts[0]) || parts[0];
  const value = (name) => {
    const param = query.split('&').find((x) => x.startsWith(name + '='));
    try { return param ? decodeURIComponent(param.slice(name.length + 1)) : null; } catch { return null; }
  };
  let task = value('t');
  if (task) task = task.replace(/^([^|]*)\|catena:/, '$1|chain:'); // the key of a chain's task, as it was written
  const row = task ? null : value('r');
  const r = { view: 'today', project: null, area: null, task, row, panel: task || (row && 'row:' + row), base: '#/today' };
  if (view === 'goals' || view === 'settings') Object.assign(r, { view, base: '#/' + view });
  else if (view === 'p' && parts[1]) {
    Object.assign(r, { view: 'project', project: parts[1], area: parts[2] === 'a' && parts[3] ? parts[3] : null, base: '#' + path });
  }
  return r;
}
// A task opens on top of whatever view is showing, so its link keeps the current route.
export const taskHref = (project, key) => readRoute().base + '?t=' + encodeURIComponent(project + '|' + key);
