// The panels of the bugs, of the proposals and of the quick notes still to register: what an entry says, what does not add
// up beside what it is about, and the conversation that takes it on; and that of the lists the person already has elsewhere.

import { el, expanded } from './dom.mjs';
import { t, capitalize, dayMonth, localDay, whenWritten } from './words.mjs';
import { opensVSCode, projectOf } from './data.mjs';
import { post, notify, safely, copyText } from './requests.mjs';
import { load } from './load.mjs';
import { draw } from './draw.mjs';
import { saveField, takeBack } from './saves.mjs';
import { oneLine } from './actions.mjs';
import { REGISTERS, BUG_STATUSES, SEVERITIES, tag, registerProblem, rowRef, findRow, readEntry, readBoth, writesHere, filesToChoose, notWritten } from './registers.mjs';
import { partsOf, partName, prose } from './prose.mjs';
import { light } from './bars.mjs';
import { choose, isChosen, startWork } from './panel.mjs';
import { fact, link, toggle, nameField, erase } from './fields.mjs';
import { taskPanel } from './task.mjs';

// The words of each kind.
const KINDS = {
  bug: { light: 'bug', toRegister: 'item.bugToRegister', noteHelp: 'item.bugNoteHelp', noteHere: 'item.bugNoteHere', all: 'item.bugsToRegister', allHelp: 'item.bugsHelp', allHere: 'item.bugsHere', first: 'item.bugsFirst',
    registerAll: 'item.registerBugs', registerSome: 'item.registerSomeBugs', gone: 'item.bugGone', main: 'What I saw', hint: 'item.bugHint', checkHint: 'item.bugCheckHint' },
  proposal: { light: 'idea', toRegister: 'item.proposalToRegister', noteHelp: 'item.proposalNoteHelp', noteHere: 'item.proposalNoteHere', all: 'item.proposalsToRegister', allHelp: 'item.proposalsHelp', allHere: 'item.proposalsHere',
    first: 'item.proposalsFirst', registerAll: 'item.registerProposals', registerSome: 'item.registerSomeProposals', gone: 'item.proposalGone', main: 'What',
    hint: 'item.proposalHint', checkHint: 'item.proposalCheckHint' },
};
// What an entry's own prompt, or the note it was born from, ties nothing for; and why its prompt is not the one that opens.
const PROMPT_TIES = { chainShared: 'item.chainShared', taskTaken: 'item.promptTaken' };
const NOTE_TIES = { noteShared: 'item.noteShared', noteUnknown: 'item.noteUnknown', taskTaken: 'item.noteTaken' };
const OWN_PROMPTS = { noBlock: 'item.promptNoBlock', tooLong: 'item.promptTooLong', noMark: 'item.promptNoMark', notChain: 'item.promptNotChain' };

// A title is one line of the file: its code marks are not for who reads it here.
export const shownTitle = (x) => x.title.replaceAll('`', '') || t('item.untitled');
// Where a row is read: in the file, before anything can be done with it.
export const toFix = (x) => Boolean(x.problem || x.duplicate);

const aside = (...text) => el('p', { class: 'about' }, text);
const inProject = (p) => el('a', { href: '#/p/' + p.id }, p.name);
const doneTask = (p, x) => x.doneTask && link('entry-done-task', t('entry.doneTaskLink'), () => choose('task', p.id + '|' + x.doneTask));
// An entry that cannot start: no button, and why. `said`: the same in two words.
const stopped = (p, kind, x, said, ...body) => ({ state: [x.number != null ? tag(kind, x) : light(KINDS[kind].light), said], name: el('h2', {}, shownTitle(x)), where: inProject(p),
  body: [el('div', { class: 'prose' }, body), x.problem === 'closed' && x.doneTask && el('p', { class: 'commands' }, doneTask(p, x))] });

// The note, or the proposal, whose button to delete it is asking.
let asking = null;
const asks = (of) => (on, focus) => { asking = on ? of : null; draw(); document.getElementById(focus)?.focus(); };
// Writes notes in their register with a click, and says so, with how it is taken back. `which` names the file too, where the
// project has more than one.
const register = (p, kind, which) => safely(async () => {
  const { numbers, undo, file } = await post('/api/entry', { project: p.id, kind, ...which });
  await load();
  notify(numbers.length > 1 ? t('notice.writtenAll', { count: numbers.length, file }) : t('notice.written', { ref: REGISTERS[kind].letter + numbers[0], file }), takeBack(undo));
});

// ---------- an entry ----------

// The entries shown until now, by their address: one that goes while the panel is open keeps its number and its title there.
const known = new Map();

export function rowPanel(key) {
  const found = findRow(key);
  if (found?.f) { // it has become a task: the panel follows the work, and the entry of that task is the one marked
    const task = found.p.id + '|' + found.f.key;
    return { ...taskPanel(task), is: { kind: 'task', key: task } };
  }
  if (found?.note) return notePanel(found);
  if (!found) return gonePanel(key);
  known.set(key, found.entry);
  return { ...entryPanel(found, !isChosen('row', key)), is: { kind: 'row', key: rowRef(found.p, found.ref) } }; // a note's address too, once its file holds it
}

// An entry that is no longer among the open ones, closed or taken away while it was on screen, or named by an old link.
function gonePanel(key) {
  const [, project, kind, number] = /^([^|]+)\|(bug|proposal):(\d+)/.exec(key) ?? [], p = project && projectOf(project), register = p?.registers?.[kind];
  if (!register) return null;
  const x = known.get(key) ?? { number, title: t(REGISTERS[kind].tag, { number }) };
  return register.state !== 'ok' ? stopped(p, kind, x, t('item.unreadable'), el('p', {}, registerProblem(register)))
    : stopped(p, kind, x, t(KINDS[kind].gone), el('p', {}, t('item.goneHelp', { file: register.file })));
}

// A row whose number cannot be read has no address: it is known by its place among those of its register.
export function namelessPanel(key) {
  const [project, kind, i] = key.split('|'), p = projectOf(project), register = p?.registers?.[kind];
  const x = register?.rows?.filter((r) => r.number == null)[Number(i)];
  return x ? stopped(p, kind, x, t('item.noNumber'), el('p', {}, t('item.noNumberHelp', { file: x.file ?? register.file }))) : null;
}

function entryPanel({ p, kind, entry: x, ref }, opening) {
  const register = p.registers[kind], file = x.file ?? register.file, k = KINDS[kind], bug = kind === 'bug';
  // A number two rows share names no single entry, and the server could not tell which text is wanted. They can be in two files.
  if (x.duplicate) {
    const twins = register.rows.filter((r) => r.number === x.number), apart = twins.some((r) => r.file !== x.file);
    return stopped(p, kind, x, t('item.twice'), el('p', {}, apart ? t('item.twiceApart', { number: x.number }) : t('item.twiceHelp', { file, number: x.number })), el('h3', {}, t('item.twins')),
      el('ul', {}, twins.map((r) => el('li', {}, shownTitle(r), apart && el('small', {}, r.file)))));
  }
  if (x.problem === 'closed') return stopped(p, kind, x, t('item.closed'), el('p', {}, t('refusal.bugClosed', { file })));
  const got = readEntry(p, kind, x, opening), entry = got.data?.entry;
  // The board says why a file cannot be read, and what is gone leaves it, at the next load, which readEntry has asked for.
  if (got.data && got.data.state !== 'ok') return stopped(p, kind, x, t('item.unreadable'), el('p', {}, registerProblem(got.data)));
  if (got.data && !entry) return stopped(p, kind, x, t(k.gone), el('p', {}, t('item.goneHelp', { file })));

  // The board's row gives what only its server's build knows, the ties, the note, the task done; all the rest comes from
  // the entry read for the panel once it is here, so that the words shown and what the start sends are of one reading.
  const e = entry ?? x, back = Boolean(x.doneTask), own = !back && entry?.digest ? entry.prompt : null;
  const read = 'entry|' + rowRef(p, ref), reading = Boolean(own) && expanded.has(read), parts = entry?.text ? partsOf(entry.text, own ?? entry.prompt) : [];
  // Words that only say the title again are not said twice: those of an entry written from the page are its title.
  const isTitle = (text) => oneLine(text) === oneLine(e.title), [first] = parts.splice(Math.max(0, parts.findIndex((part) => part.label === k.main)), 1);
  const main = first && !isTitle(first.text) ? first : null, notes = (x.notes ?? []).filter((n) => n.title && !isTitle(n.title));
  // A proposal is renamed and taken away from here, once its text is here: what goes back says of which words it is. One whose
  // text is cut is not taken away: with it would go words nobody has seen here.
  const mine = !bug && Boolean(entry?.print) && !e.problem && Boolean(p.git), of = rowRef(p, ref), change = (fields) => ({ project: p.id, number: x.number, file: got.data.file, print: entry.print, ...fields });
  if (opening) asking = null;
  const start = startWork({ project: p.id, mode: 'entry', kind, number: x.number, ...(own && { digest: entry.digest }) }, t('notice.entryStarted'), { reload: true, refused: () => {
    readBoth(p, kind, x.number); // the file may have changed: the entry and the board are read again
    draw();
  } });
  return {
    state: [tag(kind, x), bug && SEVERITIES[e.severity] && grade(e.severity), !bug ? t(e.section === 'verify' ? 'item.toVerify' : 'item.proposal') : !SEVERITIES[e.severity] ? t(e.toAssess ? 'item.toAssess' : 'item.noSeverity')
      : capitalize(t('item.severity', { severity: t(SEVERITIES[e.severity]), presumed: Boolean(e.presumed) }))],
    // One longer than the page shows would lose its end.
    name: mine && !e.title.endsWith('…') ? nameField(t('item.name'), { id: 'field-title', 'data-draft-of': of, onchange: safely(async (event) => {
      const title = oneLine(event.target.value);
      if (title && title !== e.title) await saveField(event, '/api/proposal', change({ title }));
    }) }, e.title) : el('h2', { class: shownTitle(e).length > 60 ? 'long' : null }, shownTitle(e)),
    where: [inProject(p), x.in && ', ' + x.in, bug && [BUG_STATUSES[e.status] && ', ' + t(BUG_STATUSES[e.status]), e.found && ', ' + t('item.found', { when: { code: 'time.on', params: { day: localDay(e.found).getDate(), date: dayMonth(localDay(e.found)) } } })]],
    body: [
      e.problem && el('div', { class: 'prose' }, aside(t(e.problem === 'severity' ? 'item.severityHelp' : 'entry.problem', { file }))),
      back && el('div', { class: 'prose' }, el('p', {}, t('item.doneHelp', { file })), doneTask(p, x)),
      // The words of every note the entry holds, as the person saved them. Without any, only that the tie does not hold.
      (notes.length > 0 || x.noteTie) && el('div', { class: 'prose' }, notes.length > 0 && el('h3', {}, t('entry.yourNote')), notes.map((n) => el('p', {}, t('item.quoted', { text: n.title }))),
        NOTE_TIES[x.noteTie] && aside(t(NOTE_TIES[x.noteTie]))),
      el('div', { class: 'prose' }, reading ? el('pre', {}, own) : main ? [main.label && el('h3', {}, partName(main.label)), prose(main.text)]
        : !entry && el('p', {}, got.error ?? t('entry.loading'))),
      own && el('p', { class: 'commands' }, link('read', t(reading ? 'pane.shut' : 'panel.readPrompt'), toggle(read)), link('copy', t('pane.copy'), copyText(own, t('notice.promptCopied')))),
      (x.promptTie || e.promptProblem) && el('div', { class: 'prose' }, PROMPT_TIES[x.promptTie] && aside(t(PROMPT_TIES[x.promptTie])), OWN_PROMPTS[e.promptProblem] && aside(t(OWN_PROMPTS[e.promptProblem]))),
      parts.map((part) => el('div', { class: 'prose' }, part.label && el('h3', {}, partName(part.label)), prose(part.text))),
      entry?.cut && aside(t('item.cut', { file }), mine && ' ' + t('refusal.entryCut')),
      mine && !entry.cut && erase({ id: 'delete', label: t('item.remove'), question: t(x.noteGoes ? 'item.removeNoteAsk' : 'item.removeAsk', { file }), does: t('item.removeYes'), asking: asking === of, ask: asks(of), yes: safely(async () => {
        const { undo } = await post('/api/proposal', change({ remove: true }));
        asking = null;
        await load();
        notify(t('notice.removed', { ref: 'P' + x.number, file }), takeBack(undo));
      }) }),
    ],
    // Nothing starts before the entry is here: its own prompt goes with the digest of the words shown.
    ...(!got.error && { act: opensVSCode() ? { label: t('item.inVSCode', { act: t(back ? 'entry.check' : REGISTERS[kind].start) }), icon: 'out', run: start, off: !entry, hint: t(back ? k.checkHint : own ? 'item.ownHint' : k.hint) }
      : { label: t('action.copyPrompt'), icon: 'copy', run: start, off: !entry, hint: t('pane.paste') } }),
  };
}
const GRADES = ['LOW', 'MEDIUM', 'HIGH'];
const grade = (severity) => el('span', { class: 'grade', 'aria-hidden': 'true' }, GRADES.map((_, i) => light(i <= GRADES.indexOf(severity) ? 'bug' : 'rest')));

// ---------- a quick note still to register ----------

function notePanel({ p, kind, note }) {
  const k = KINDS[kind], held = p.registers[kind], { file } = held, ready = held.state === 'ok', of = p.id + '|' + note.key, here = writesHere(held), busy = held.write === 'busy', files = filesToChoose(held);
  if (!isChosen('row', rowRef(p, 'note:' + note.key))) asking = null;
  // Where the project has more files, only the person knows which part of it the note is about: a click on one writes it there.
  const choice = (f, i) => el('li', {}, el('button', { class: 'row', id: 'file-' + i, disabled: f.write !== 'ok', onclick: register(p, kind, { key: note.key, file: f.file }) },
    el('span', {}, f.name, f.name !== f.file && el('small', {}, f.file)), el('span', { class: 'does' }, t(f.write === 'ok' ? 'item.writeHere' : 'item.notHere'))));
  const why = (f) => (f.write === 'ok' ? null : f.write === 'busy' ? t('item.busyFile', { file: f.file }) : f.write === 'noGit' ? t('refusal.noGit', { file: f.file }) : registerProblem(f));
  return {
    state: [light(k.light), t(k.toRegister)],
    name: nameField(t('note.text'), { id: 'field-title', 'data-draft-of': of, onchange: safely(async (e) => {
      const title = oneLine(e.target.value);
      if (title !== note.title) await saveField(e, '/api/task', { project: p.id, key: note.key, title });
    }) }, note.title),
    where: inProject(p),
    body: [
      files ? el('section', { class: 'ticks' }, el('h3', {}, t('item.whichFile')), el('ul', {}, files.map(choice)), files.map(why).filter(Boolean).map((text) => el('small', {}, text)), el('small', {}, t('item.whichHelp')))
        : el('div', { class: 'tale' }, el('p', {}, busy ? t('item.busy', { file }) : here ? notWritten.get(of) ?? t(k.noteHere, { file }) : ready ? t(k.noteHelp, { file }) : registerProblem(held)),
        busy && el('p', {}, t('item.busyThen')), !here && !ready && el('p', {}, t('item.noteWaits', { state: held.state }))),
      el('dl', {}, note.created && fact(t('item.noted'), whenWritten(note.created))),
      erase({ id: 'delete', label: t('note.delete'), question: t('item.deleteAsk'), asking: asking === of, ask: asks(of), yes: safely(async () => {
        await post('/api/manual-task', { project: p.id, key: note.key, delete: true });
        await load();
        notify(t('notice.noteDeleted'));
      }) }),
    ],
    ...(files ? {} : here ? { act: { label: t('item.write', { file }), run: register(p, kind, { key: note.key, file }) } } : ready && { act: { label: opensVSCode() ? t(REGISTERS[kind].register) : t('action.copyPrompt'), icon: opensVSCode() ? 'out' : 'copy', hint: t(opensVSCode() ? 'item.opens' : 'pane.paste'),
      run: startWork({ project: p.id, key: note.key, mode: 'start' }, t('notice.started'), { reload: true }) } }),
  };
}

// The notes of a column registered together: by Zordon, with a click, or where it cannot write in one conversation, which writes
// them down and stops there: as many of the oldest as its prompt holds (registerAll, from the server, which writes the prompt).
export function notesPanel(key) {
  const [project, kind] = key.split('|'), p = projectOf(project), held = p?.registers?.[kind], notes = held?.notes ?? [], k = KINDS[kind], here = Boolean(held) && writesHere(held);
  if (!notes.length || (!here && (held.state !== 'ok' || !(held.registerAll > 0)))) return null;
  const takes = held.registerAll, some = !here && takes < notes.length, busy = held.write === 'busy';
  return {
    state: [light(k.light), t('item.yourNotes')],
    name: el('h2', {}, t(k.all, { count: notes.length })),
    where: inProject(p),
    body: [
      el('div', { class: 'tale' }, el('p', {}, busy ? t('item.busyAll', { file: held.file }) : t(here ? k.allHere : k.allHelp, { file: held.file })), some && el('p', {}, t(k.first, { count: takes }))),
      el('ul', {}, notes.map((n) => el('li', {}, el('button', { class: 'row', id: 'note-' + n.key, onclick: () => choose('row', rowRef(p, 'note:' + n.key)) }, el('span', {}, n.title))))),
    ],
    act: here ? { label: t(k.registerAll), run: register(p, kind, { all: true, file: held.file }) } : { label: opensVSCode() ? t(some ? k.registerSome : k.registerAll, { count: takes }) : t('action.copyPrompt'), icon: opensVSCode() ? 'out' : 'copy', hint: t(opensVSCode() ? 'item.opens' : 'pane.paste'),
      run: startWork({ project: p.id, mode: 'register', kind }, t('notice.registerAll'), { reload: true }) },
  };
}

// ---------- the lists the person already has ----------

// Bugs or proposals kept somewhere else in the project, or in a form Zordon does not read: one conversation looks for both and asks
// before it changes anything (see bringPrompt in server.mjs). The key begins with the project; the rest is only where it was asked.
export function bringPanel(key) {
  const p = projectOf(key.split('|')[0]);
  return p && {
    state: t('bring.state'), name: el('h2', {}, t('bring.title')), where: inProject(p),
    body: [el('div', { class: 'tale' }, el('p', {}, t('bring.looks')), el('p', {}, t('bring.asks')))],
    act: { label: opensVSCode() ? t('bring.go') : t('action.copyPrompt'), icon: opensVSCode() ? 'out' : 'copy', hint: t(opensVSCode() ? 'item.opens' : 'pane.paste'),
      run: startWork({ project: p.id, mode: 'bring' }, t('notice.bringStarted')) },
  };
}
