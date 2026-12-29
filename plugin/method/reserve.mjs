// plugin/method/reserve.mjs: books the number of the next review round, R-<n>, and creates its two files: the
// request, which the conversation that booked it then writes whole, and the feedback, which waits for the reviewer.
// bin/method-reserve calls it and prints; the skill `review` says how the round goes on.
//
// Why an exclusive opening. Looking at the folder and then writing are two steps, and between them another
// conversation can do the same: both see the same number free, and the second request erases the first. The request
// is created with `wx` (O_CREAT|O_EXCL): the operating system creates it only when the name is free, in one step, and
// of two processes that try together it lets one win; the other gets EEXIST and tries the next number. The request
// file is the booking: a counter apart would be read, raised and written back, and would reopen the same window.
//
// Where. In the main working folder of the repository, also when called from a worktree: each worktree has its own
// copy of the files, and two copies of the review folder would give the same number twice. The main folder is the
// first entry of `git worktree list`, confirmed by asking git inside it: a working folder of the same repository, and
// its main one. With a git folder kept apart (`--separate-git-dir`, submodules) that entry is the git folder itself,
// and git names the working folder only when its configuration holds it (core.worktree). A folder that git, having
// looked up to the root, says is in no repository books in its own project. Then git is asked once more, inside the
// review folder itself, that it belongs to that same repository (or to none): a repository of its own on the way, in
// the project's path or in reviews.folder, would take the booking into another history. Every other doubt (git
// missing, an error, a timeout, a bare repository, a main folder that git cannot name or that is gone, a repository
// nested on the way) stops the booking: never another folder in its place.
//
// What it touches. It reads the invoking project's manifest through project.mjs; in the review folder it lists the
// names and creates two files. Every piece of the path from the root to the review folder must be a real folder, never
// a link. An existing request or feedback, a link included, holds its number and is neither followed nor replaced. A
// missing folder is not created. Git runs without a shell, with bounded output and time.
//
// Problems are thrown as a Refusal, with the code of their sentence in ./locales and its params, as format.mjs returns
// them: whoever prints composes them in the reader's language.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { checkRequest, isReviewNumber, REVIEW_DIGITS, shorten } from './format.mjs';
import { manifestOf, rootOf } from './project.mjs';

export const ATTEMPTS = 1000; // past these, something is broken (a folder full of numbers), not a race
export const AWAITING = '<!-- awaiting review -->\n';
const GIT_TIMEOUT = 10_000; // milliseconds for one git command
const GIT_OUTPUT = 1024 * 1024; // bytes of its answer
// A number that a name of the review folder holds: every `R-<n>` in it, in a request or a feedback, whichever of the
// two exists, and in any other name (`old-request-R-3.md`). A name that holds a number only wastes it; one missed would
// let it be used twice: so `R-07` holds 7 too. Past REVIEW_DIGITS digits a number is not one the method books
// (isReviewNumber in format.mjs), and holds nothing: taken as the highest, it would stop every booking after it.
const HELD = new RegExp(String.raw`(?<![A-Za-z])R-(\d{1,${REVIEW_DIGITS}})(?!\d)`, 'g');
// What git says when it has looked in the folder and in every one above, and found no repository. Any other "not a git
// repository" is an error like any other: "…: <path>" from a `.git` file that leads to a git folder that is gone,
// "(or any parent up to mount point …)" from a search stopped at a filesystem boundary.
const NO_REPOSITORY = /^fatal: not a git repository \(or any of the parent directories\)/m;
// The lines a booking can start the request with, besides `ID:`.
const FIELDS = { type: 'Type', plan: 'Plan', batches: 'Batches' };
// git with English messages, which tell "in no repository" apart, and with none of the person's GIT_ variables: they
// can point it at another repository (GIT_DIR) or stop its search before the top of the working folder
// (GIT_CEILING_DIRECTORIES), and then a project in a worktree would look outside git and book in itself. It crosses
// filesystems on its way up, so that its "none here nor above" holds up to the root.
const GIT_ENV = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_') && name !== 'LANGUAGE')),
  LC_ALL: 'C',
  GIT_DISCOVERY_ACROSS_FILESYSTEM: '1',
};

/** A booking that did not happen, or happened only in part: `code` is its sentence in the catalogs. */
export class Refusal extends Error {
  constructor(code, params = {}) {
    super(code);
    this.code = code;
    this.params = params;
  }
}

/**
 * The text of a just-booked request: `ID:`, the lines of the given fields ({ type, plan, batches }) and a comment,
 * which must be one line without `-->`. The fields are judged by the review request's own rules (format.mjs).
 * @throws {Refusal}  with the checker's code when a field would not pass it
 */
export function requestText(number, fields, comment) {
  const lines = [`ID: R-${number}`];
  for (const [key, label] of Object.entries(FIELDS)) {
    if (fields[key] === undefined) continue;
    // A line break would start another line of the header: `--plan $'x\nReviewer: y'`.
    if (/[\p{Cc}\p{Cf}]/u.test(fields[key])) throw new Refusal('reserve.control', { option: key });
    lines.push(`${label}: ${fields[key]}`);
  }
  const text = `${lines.join('\n')}\n<!-- ${comment} -->\n`;
  const [first] = checkRequest(text, number).errors;
  if (first) throw new Refusal(first.code, first.params);
  return text;
}

/**
 * Books the next review round of the project that holds `cwd`.
 * @param fields   { type, plan, batches }, the lines the request starts with besides `ID:`
 * @param options  { comment, git, timeout }: the request's comment (requestText); git's command and its time in ms
 * @returns {Promise<{ id, request, feedback }>}  the ID and the two files, as absolute paths
 * @throws {Refusal}
 */
export async function reserve(cwd, fields = {}, { comment = '', ...git } = {}) {
  const project = rootOf(fs.realpathSync(cwd));
  if (!project) throw new Refusal('reserve.notInProject');
  const { manifest } = await manifestOf(project);
  if (!manifest) throw new Refusal('reserve.manifestBroken');
  if (!manifest.reviews) throw new Refusal('reserve.noReviews');
  const from = Number(manifest.reviews.from.slice(2));
  requestText(from, fields, comment); // the fields are judged before git is asked anything
  const { root, sub, common } = bookingRoot(project, git);
  const pieces = [...sub.split(path.sep), ...manifest.reviews.folder.split('/')].filter((n) => n !== '' && n !== '.');
  const folder = reviewFolder(root, pieces);
  sameRepository(folder, root, common, git); // before the folder is read or written
  return bookFrom(folder, nextNumber(folder, from), (n) => requestText(n, fields, comment));
}

/**
 * Where a project books: `root`, a real path, `sub`, the path from it to the project ('' when they are the same), and
 * `common`, the repository's common git folder (null outside git). The root is the main working folder of the project's
 * repository, or the project itself when git says it is in none.
 * @throws {Refusal}  when git cannot say, or names a folder it cannot confirm
 */
export function bookingRoot(project, git = {}) {
  const here = where(project, git);
  if (here === null) return { root: project, sub: '', common: null };
  if (here.failure) throw new Refusal('reserve.git', { why: here.failure });
  const sub = path.relative(here.top, project);
  if (sub.split(path.sep)[0] === '..' || path.isAbsolute(sub)) throw new Refusal('reserve.git', { why: { code: 'reserve.gitAnswer' } });
  // Called from the main working folder itself.
  if (here.gitDir === here.common) return { root: here.top, sub, common: here.common };
  // From a linked worktree: the first entry of the list is the main working folder, or the git folder kept apart…
  const list = run(project, ['worktree', 'list', '--porcelain', '-z'], git);
  if (list.failure) throw new Refusal('reserve.git', { why: list.failure });
  // With -z every attribute ends with a NUL, and an empty one ends the entry.
  const attributes = list.out.split('\0');
  const entry = attributes.slice(0, attributes.indexOf('') === -1 ? attributes.length : attributes.indexOf(''));
  if (!entry[0]?.startsWith('worktree ')) throw new Refusal('reserve.git', { why: { code: 'reserve.gitAnswer' } });
  if (entry.includes('bare')) throw new Refusal('reserve.bare');
  const listed = entry[0].slice('worktree '.length);
  // …so git is asked, inside it, for the top of its working folder; then, inside that, whether it is the main working
  // folder of the same repository.
  const named = where(listed, git);
  if (named?.failure) throw new Refusal('reserve.noMain', { folder: listed, why: named.failure });
  const main = named && where(named.top, git);
  if (main?.failure) throw new Refusal('reserve.noMain', { folder: named.top, why: main.failure });
  if (!main || main.common !== here.common || main.gitDir !== main.common || main.top !== named.top) {
    throw new Refusal('reserve.otherRepository', { folder: named?.top ?? listed });
  }
  return { root: main.top, sub, common: main.common };
}

// The review folder, asked of git from inside: it must be in the working folder `root` of the repository `common` that
// bookingRoot confirmed, or in no repository when that is null. The root's own check does not say it: git answers for
// the nearest repository above a folder, and one nested between the root and the review folder (the project's folder
// made a repository of its own in the main folder, or a folder of reviews.folder) would take the files into another
// history, where nobody working in this one looks for them.
function sameRepository(folder, root, common, git) {
  const there = where(folder, git);
  if (there?.failure) throw new Refusal('reserve.git', { why: there.failure });
  if (there === null && common === null) return;
  if (there === null) throw new Refusal('reserve.git', { why: { code: 'reserve.gitAnswer' } });
  if (there.top !== root) throw new Refusal('reserve.nested', { folder: there.top });
  // A nested repository whose core.worktree gives the root as its working folder: named by its git folder.
  if (there.common !== common) throw new Refusal('reserve.nested', { folder: there.common });
}

// What git says of a folder: its git folder, the repository's common git folder and the top of its working folder, as
// real paths. `{ failure }` when git does not say it; null when git says that the folder is in no repository.
function where(folder, git) {
  const r = run(folder, ['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir', '--show-toplevel'], git);
  if (r.notRepository) return null;
  if (r.failure) return r;
  const lines = r.out.split('\n').filter((l) => l !== '');
  // An older git prints an option it does not know as it is: four lines, the first not a path.
  if (lines.length !== 3 || !lines.every((l) => path.isAbsolute(l))) return { failure: { code: 'reserve.gitAnswer' } };
  try {
    const [gitDir, common, top] = lines.map((l) => fs.realpathSync(l));
    return { gitDir, common, top };
  } catch (e) {
    return { failure: e.code ?? e.message };
  }
}

// One git command in `folder`, without a shell. `failure` is a piece of sentence or git's first line, cleaned.
function run(folder, args, { git = 'git', timeout = GIT_TIMEOUT } = {}) {
  try {
    const out = execFileSync(git, ['-C', folder, ...args], {
      env: GIT_ENV, encoding: 'utf8', timeout, maxBuffer: GIT_OUTPUT, stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { out };
  } catch (e) {
    if (e.code === 'ENOENT') return { failure: { code: 'reserve.gitMissing' } };
    if (e.code === 'ETIMEDOUT') return { failure: { code: 'reserve.gitTimeout', params: { seconds: timeout / 1000 } } };
    const stderr = String(e.stderr ?? '');
    const first = stderr.split('\n').find((l) => l.trim() !== '') ?? e.code ?? `exit ${e.status}`;
    return { failure: shorten(first, 200), notRepository: e.status === 128 && NO_REPOSITORY.test(stderr) };
  }
}

// The review folder, walked from the root one piece at a time: each must be a real folder, never a link, so that
// nothing is created outside the root.
function reviewFolder(root, pieces) {
  let folder = root;
  for (const piece of pieces) {
    folder = path.join(folder, piece);
    let stat;
    try {
      stat = fs.lstatSync(folder);
    } catch (e) {
      if (e.code === 'ENOENT') throw new Refusal('reserve.noFolder', { folder });
      throw e;
    }
    if (stat.isSymbolicLink()) throw new Refusal('reserve.link', { folder });
    if (!stat.isDirectory()) throw new Refusal('reserve.noFolder', { folder });
  }
  return folder;
}

/** The number after the highest that the names of the folder hold, never below `from`. */
export function nextNumber(folder, from) {
  let highest = 0;
  for (const name of fs.readdirSync(folder)) {
    for (const [, digits] of name.matchAll(HELD)) highest = Math.max(highest, Number(digits));
  }
  return Math.max(highest + 1, from);
}

/**
 * Books the first free number from `first` on, and creates its two files. `first` may be stale by the time it gets
 * here, when another conversation booked in between: that is the case this exists for. The exclusive opening fails
 * with EEXIST and the next number is tried, without touching the other's file. A number the server could not link to
 * its review (isReviewNumber) is never booked.
 * @param text  (number) => the text of the request
 * @throws {Refusal}  'reserve.incomplete' when the request was created and the feedback was not
 */
export function bookFrom(folder, first, text) {
  for (let n = first; n < first + ATTEMPTS; n++) {
    if (!isReviewNumber(n)) throw new Refusal('reserve.number', { number: n, digits: REVIEW_DIGITS });
    const request = path.join(folder, `request-R-${n}.md`);
    const feedback = path.join(folder, `feedback-R-${n}.md`);
    if (taken(feedback)) continue; // a feedback without its request still holds its number
    const body = text(n);
    const fd = openNew(request);
    if (fd === null) continue;
    // The request is ours: whatever goes wrong from here leaves it in place, and is told with both paths.
    try {
      write(fd, body);
      const other = openNew(feedback);
      if (other === null) throw new Refusal('reserve.exists');
      write(other, AWAITING);
    } catch (e) {
      const why = e instanceof Refusal ? { code: e.code, params: e.params } : e.code ?? e.message;
      throw new Refusal('reserve.incomplete', { number: n, request, feedback, why });
    }
    return { id: `R-${n}`, request, feedback };
  }
  throw new Refusal('reserve.full', { count: ATTEMPTS, from: first });
}

// Opens a file that must not exist yet, in one step of the operating system: null when the name is taken, by a file
// or by a link, even one that leads nowhere, which is never followed.
function openNew(file) {
  try {
    return fs.openSync(file, 'wx');
  } catch (e) {
    if (e.code === 'EEXIST') return null;
    throw e;
  }
}

function write(fd, text) {
  try {
    fs.writeFileSync(fd, text);
  } finally {
    fs.closeSync(fd);
  }
}

// Whether a name is taken, by anything, a link included. Only "no such file" is free: a name that cannot be looked
// at (permissions, the disk) may hold a number, and taking it for free would reuse it.
function taken(file) {
  try {
    fs.lstatSync(file);
    return true;
  } catch (e) {
    if (e.code === 'ENOENT') return false;
    throw e;
  }
}
