// plugin/method/project.mjs: which project of the method a file belongs to, and reading inside it. The checker
// (bin/method-check) and the check hook (hook.mjs) both decide through here, so they cannot disagree on which files
// are the method's.
//
// The project of a file is the nearest folder with `.claude/method.json`, walking up from the file's real path: a file
// reached through a link that leads out of a project is not that project's business. The manifest is read only from
// inside its project too, since a link could lead anywhere on the disk: when `.claude` or method.json is a link that
// leads out, it is never opened. Why a manifest cannot be used is known only here, so it is said here, as one of its errors
// (manifestOf), and nobody who asks has to guess it. A file is read only up to READ_LIMIT, since plans can weigh megabytes
// and the method reads only their start.
//
// Where a folder stands with the method (methodOf) is asked here too, by the start hook, which gives a project's choices to
// Claude, by Zordon's server, which shows them on its page, and by `method-check --manifest`, which explains to Claude the
// manifest those two found.
//
// Which files hold a project's bugs and proposals (registerPlaces) is said here once, for the hooks, for method-check and for
// the server: its manifest says it, or, in a project with none, its settings on Zordon's page, which are in the person's folder.
//
// Whether the CLAUDE.md Zordon made in a project still has parts to write (unfinishedIn) is asked here by the start hook, which has
// Claude complete it, and by the server, whose page has a button for it.
//
// format.mjs is loaded only once a manifest is found, or files named in those settings: the hook runs at every Write and Edit,
// and most files belong to no project of the method. Nothing here starts a process or uses the network.

import fs from 'node:fs';
import path from 'node:path';
import { readConfig, zordonHome } from './home.mjs';

const MANIFEST = path.join('.claude', 'method.json');
const format = () => import('./format.mjs');

/** The files where a project keeps its bugs and its proposals unless it says otherwise, in its own folder: Zordon's page reads
    and writes them, and the check after every edit looks at them. */
export const REGISTER_FILES = { bug: 'BUGS.md', proposal: 'PROPOSALS.md' };
/** Where it says otherwise: the key of each in its manifest, and in its settings on Zordon's page. */
export const REGISTER_KEYS = { bug: 'bugs', proposal: 'proposals' };
/** Where git is asked for the past of a file: { folder, name }, the nearest folder above it that is there, by its real path, and
    the way down from it. The file's own folder can be gone with the file, or not be there yet: git still knows what was in it. */
export async function nearestFolder(file) {
  for (let folder = path.dirname(file); ; folder = path.dirname(folder)) {
    const real = await fs.promises.realpath(folder).catch(() => null);
    if (real || path.dirname(folder) === folder) return { folder: real ?? folder, name: path.relative(folder, file).split(path.sep).join('/') };
  }
}
/** Whether nothing is in a file of the project, `root` being the project's real folder: for certain only when no folder on the way
    is a link that leads out of it, or nowhere for now, as to a disk that is not connected. Behind one there can be a file with
    numbers already given, and a new one would take them again. */
export async function isFree(root, file) {
  let at = root;
  for (const step of path.relative(root, file).split(path.sep)) {
    at = path.join(at, step);
    try {
      if (!(await fs.promises.lstat(at)).isSymbolicLink()) continue;
      at = await fs.promises.realpath(at);
      if (!inside(root, at)) return false;
    } catch (e) { return e.code === 'ENOENT' && !fs.lstatSync(at, { throwIfNoEntry: false }); }
  }
  return false;
}
export const REGISTER_MAX = 2 * 1024 * 1024; // bytes: a bigger file is refused with its reason, not read

/** The nearest folder at or above `folder`, a real path, that holds the manifest; null when there is none. */
export function rootOf(folder) {
  for (let d = folder; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, MANIFEST))) return d;
    if (path.dirname(d) === d) return null;
  }
}

// Whether a real path lies inside a root, compared by path components: `/project-two` is not inside `/project`.
function inside(root, real) {
  const relative = path.relative(root, real);
  return relative !== '' && !path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..';
}

/**
 * A file as its project sees it: `relative` is its path from the root, written with `/`. The manifest is known by its name,
 * as rootOf finds it, before a link is followed or its kind is looked at: what is wrong there is for manifestOf to say.
 * @returns {null | { real, root, relative }}  null when no project of the method holds its real path
 * @throws when there is no file with that name (or it is not a file)
 */
export function locate(file) {
  const named = path.resolve(file);
  if (named.endsWith(path.sep + MANIFEST)) {
    const root = fs.realpathSync(path.resolve(named, '..', '..'));
    if (rootOf(root) === root) return { real: path.join(root, MANIFEST), root, relative: '.claude/method.json' };
  }
  const real = fs.realpathSync(file);
  if (!fs.statSync(real).isFile()) throw new Error(`${file}: not a file`);
  const root = rootOf(path.dirname(real));
  return root && { real, root, relative: path.relative(root, real).split(path.sep).join('/') };
}

/**
 * The files where a project keeps its bugs and its proposals, each { file, area }: its path from the folder of the manifest, or
 * from the project's own with none, with `/`, and the id of the area it is of, or null. The manifest, as readManifest gives it, says
 * them; for a kind it does not name the project's entry in the settings on the page does, which has the same keys, and else it is
 * in its usual file. So a project that adopts the method goes on with the files of its settings. `down` is the way from the folder of
 * the manifest to a project the page shows by itself, as in `apps/web/`: when none of the files named is in there, it has its own
 * besides, and all of them are one series of numbers. A file the manifest gives to one kind is never of the other too.
 * @returns {Promise<{ bug: { file, area }[], proposal: { file, area }[] }>}
 */
export async function registerPlaces(manifest, settings = null, down = '') {
  const places = {}, taken = new Set(), like = (file) => file.normalize().toLowerCase();
  const named = async (source, key, from) => {
    const all = Array.isArray(source?.[key]) ? source[key] : [], { registerProblem } = all.length ? await format() : {};
    return all.filter((x) => typeof x?.file === 'string' && !registerProblem(x.file)).map(({ file, area }) => ({ file: from + file.replace(/^\.\//, ''), area: area ?? null }))
      .filter((x) => !taken.has(like(x.file)));
  };
  const add = (kind, files) => { places[kind] = [...places[kind] ?? [], ...files]; for (const x of files) taken.add(like(x.file)); };
  for (const [kind, key] of Object.entries(REGISTER_KEYS)) add(kind, await named(manifest, key, ''));
  for (const [kind, key] of Object.entries(REGISTER_KEYS)) {
    if (places[kind].some((x) => x.file.startsWith(down))) continue;
    const its = await named(settings, key, down);
    add(kind, its.length ? its : [{ file: down + REGISTER_FILES[kind], area: null }]);
  }
  return places;
}
/** The way down from the folder of a manifest to a project's own, as in `apps/web/`, '' where they are one. */
export const wayDown = (root, real) => path.relative(root, real).split(path.sep).filter(Boolean).map((x) => x + '/').join('');

// The folder a worktree of git was made from, or null when a folder is none: its `.git` is a file that leads into the
// repository's own, `<folder>/.git/worktrees/<name>`.
function madeFrom(folder) {
  try {
    const file = path.join(folder, '.git');
    if (!fs.statSync(file).isFile()) return null; // never opened: a pipe with its name would wait for whoever writes in it
    const [, own] = /^gitdir: (.+?)\r?\n?$/.exec(fs.readFileSync(file, 'utf8')), all = path.dirname(path.resolve(folder, own));
    return path.basename(all) === 'worktrees' && path.basename(path.dirname(all)) === '.git' ? fs.realpathSync(path.join(all, '..', '..')) : null;
  } catch { return null; }
}

// The project of the page a folder is in: { root, project }, or null. Of two, one inside the other, the one that names `file`, when a
// file is asked about, else the nearest. `repository` is the folder
// of git around it, or null: in a worktree of a project the files are where they are in the project. Settings that cannot be read
// say nothing here: the server says what is wrong with them, and refuses to start.
function onThePage(folder, repository, file) {
  let projects;
  try { ({ projects } = readConfig(zordonHome().configFile)); } catch { return null; }
  if (!Array.isArray(projects)) return null;
  const main = repository && madeFrom(repository), found = [];
  for (const project of projects) {
    if (typeof project?.path !== 'string') continue;
    let root;
    try { root = fs.realpathSync(project.path); } catch { continue; }
    const copy = main && (root === main || inside(main, root)) ? path.join(repository, path.relative(main, root)) : null;
    for (const at of [root, copy]) if (at && (at === folder || inside(at, folder))) found.push({ root: at, project });
  }
  const names = ({ root, project }) => Object.values(REGISTER_KEYS).some((key) => Array.isArray(project[key]) && project[key].some((x) => typeof x?.file === 'string' && path.join(root, x.file) === file));
  return found.sort((a, b) => names(b) - names(a) || b.root.length - a.root.length)[0] ?? null;
}

/**
 * Where the project a folder is in keeps its bugs and its proposals. The project is the nearest folder, going up, with a manifest
 * or a repository of git, whose files are those its manifest names, or its settings on the page.
 * @param {string} folder  a real path
 * @param {string | null} file  the file in it that is asked about, if one is
 * @returns {Promise<{ root: string | null, method: boolean, places, named: boolean, own: boolean }>}  root: the folder the places
 *   start from, null when no project is found; method: whether it has a manifest; named: whether any of the files is not the usual
 *   one; own: whether the folder is in a repository inside the project, which the project's places are not about
 */
export async function registersFrom(folder, file = null) {
  const answer = (root, method, places, own = false) => ({ root, method, places, own,
    named: Object.entries(places).some(([kind, files]) => files.length > 1 || files[0].file !== REGISTER_FILES[kind]) });
  for (let d = folder; ; d = path.dirname(d)) {
    const method = fs.existsSync(path.join(d, MANIFEST)), repository = fs.existsSync(path.join(d, '.git')) ? d : null;
    if (!method && !repository && path.dirname(d) !== d) continue;
    const page = onThePage(folder, repository, file);
    if (method) {
      const its = page && (page.root === d || inside(d, page.root)) ? [page.project, wayDown(d, page.root)] : [];
      return answer(d, true, await registerPlaces((await manifestOf(d)).manifest, ...its));
    }
    return Object.values(REGISTER_KEYS).some((key) => Object.hasOwn(page?.project ?? {}, key))
      ? answer(page.root, false, await registerPlaces(null, page.project), repository !== null && inside(page.root, repository))
      : answer(repository, false, await registerPlaces(null));
  }
}

/**
 * A file as one of the registers of its project, or null for every other. They need no manifest: Zordon gives them also to a
 * project that keeps its own ways and has none. Under a manifest, or where the settings on the page name the files, they are those
 * files alone: another with the usual name is an example or a copy. In a repository where nothing names them, one with the usual name
 * further down may be of a project inside another, and counts as one. `name` is the file as a message names it; `root`, the folder
 * the names start from; `method`, whether the project has a manifest; `files`, all those of its kind, whose numbers are one series. That it is in the form of Zordon,
 * and not a list of somebody's own, is for checkedRegister to say. One that is a link out of the project is not read, as the page
 * does not read it.
 * @returns {Promise<null | { kind: 'bug' | 'proposal', real, name, root, method, files: string[] }>}
 * @throws when there is no file with that name
 */
export async function registerAt(file) {
  if (!/\.md$/i.test(file)) return null;
  const real = fs.realpathSync(file), folder = fs.realpathSync(path.dirname(path.resolve(file))), named = path.join(folder, path.basename(file));
  if (!fs.statSync(real).isFile()) return null;
  const { root, method, places, own, named: said } = await registersFrom(folder, named);
  // By the name on the disk, which on many computers is the same file for two names that differ in capitals or in how an
  // accent is written.
  const onDisk = (p) => { try { return fs.realpathSync.native(p); } catch { return null; } }, here = onDisk(named);
  if (root && inside(root, real)) for (const [kind, all] of Object.entries(places)) {
    const files = all.map((x) => path.join(root, x.file)), at = files.findIndex((p) => p === named || onDisk(p) === here);
    if (at !== -1) return { kind, real, name: all[at].file, root, method, files };
  }
  const kind = Object.keys(REGISTER_FILES).find((k) => REGISTER_FILES[k] === path.basename(file));
  if (!kind || method || (said && !own) || !inside(folder, real)) return null;
  return { kind, real, name: root ? path.relative(root, named).split(path.sep).join('/') : path.basename(file), root: root ?? folder, method, files: [named] };
}

/** The text of a register and its check (checkRegister in registers.mjs); the text is null when the file is over REGISTER_MAX,
    which is then its one error, and its form is told by its start. `elsewhere` are the numbers of the open entries in the other
    files of its kind, each with the name of its file. */
export async function checkedRegister({ kind, real, root, files = [] }) {
  const { checkRegister, openNumbers } = await import('./registers.mjs'), elsewhere = new Map();
  for (const file of files) {
    // One that cannot be read is said by the page, and by `--next`: here it only has no number to compare.
    try {
      const other = fs.realpathSync(file);
      if (other === real || !inside(root, other) || !fs.statSync(other).isFile()) continue;
      for (const n of openNumbers(kind, await readStart(other, REGISTER_MAX))) elsewhere.set(n, path.relative(root, file).split(path.sep).join('/'));
    } catch { /* not there */ }
  }
  const text = await readStart(real, REGISTER_MAX), read = { ...checkRegister(kind, text, elsewhere), elsewhere };
  if (fs.statSync(real).size <= REGISTER_MAX) return { text, ...read };
  return { ...read, text: null, readable: false, errors: [{ line: null, code: 'register.tooBig', params: { mb: REGISTER_MAX / 2 ** 20 } }] };
}

/** The first bytes of a file as text, READ_LIMIT of them unless said otherwise. */
export async function readStart(file, limit) {
  limit ??= (await format()).READ_LIMIT;
  const fd = fs.openSync(file, 'r');
  try {
    const buffer = Buffer.alloc(limit);
    return new TextDecoder().decode(buffer.subarray(0, fs.readSync(fd, buffer, 0, buffer.length, 0)));
  } finally {
    fs.closeSync(fd);
  }
}

/**
 * The manifest of a root that rootOf found, read and checked by format.mjs. One that cannot be opened has the reason as its one
 * error, in the form of those format.mjs finds in the text, so that whoever tells the errors tells that too. It never throws.
 * @returns {Promise<{ manifest: object | null, errors }>}
 */
export async function manifestOf(root) {
  const closed = (code, params = {}) => ({ manifest: null, errors: [{ line: null, code, params }] });
  try {
    const real = fs.realpathSync(path.join(root, MANIFEST));
    if (!inside(root, real)) return closed('manifest.outside');
    // Never opened: a pipe with its name would wait for as long as nobody writes into it.
    if (!fs.statSync(real).isFile()) return closed('manifest.notAFile');
    const { readManifest } = await format();
    return readManifest(await readStart(real));
  } catch (e) {
    return ['EACCES', 'EPERM'].includes(e.code) ? closed('manifest.noPermission') : closed('manifest.unreadable', { why: e.code ?? e.message });
  }
}

/**
 * Where a folder stands with the method: `none`, when no manifest is there or above it (a folder that is gone has none);
 * `method`, with the manifest; `broken`, when there is one and it cannot be used, and `errors` say why. `root` is the folder the
 * manifest is in.
 * @returns {Promise<{ situation: 'none' | 'method' | 'broken', root?: string, manifest?: object | null, errors? }>}
 */
export async function methodOf(folder) {
  let root = null;
  try { root = rootOf(fs.realpathSync(folder)); } catch { /* a folder that is gone has no method */ }
  if (!root) return { situation: 'none' };
  const { manifest, errors } = await manifestOf(root);
  return { situation: manifest ? 'method' : 'broken', root, manifest, errors };
}

// What a part still to write begins with, in the CLAUDE.md that Zordon makes: in every language of its page (`files.claude` in
// its catalogs), whatever the one of today is. Claude writes in the same way what waits for the person's answer.
const TO_WRITE = /^[\s>*_-]*(?:To write|Da scrivere):/mi;
// The names of the instructions a repository can have, for Claude or for other agents: in any letters, since on many computers
// CLAUDE.MD is read as CLAUDE.md.
const RULE_NAMES = /^(?:claude|claude\.local|agents)\.md$/i;
/**
 * The CLAUDE.md of the project a folder is in, while it has parts still to write: { root, rules }, or null. Only where Zordon
 * prepared the project, which its rule tells: any other file with those words is somebody's own. `rules` are the instructions of the
 * repositories inside it, each by its path from the root: nobody else looks there, and they can say otherwise than Zordon's.
 * @param {string} folder
 * @returns {{ root: string, rules: string[] } | null}
 */
export function unfinishedIn(folder) {
  let root;
  try { root = rootOf(fs.realpathSync(folder)); } catch { return null; } // a folder that is gone
  if (!root || !fs.existsSync(path.join(root, '.claude', 'rules', 'zordon.md'))) return null;
  const file = path.join(root, 'CLAUDE.md');
  try { if (!fs.statSync(file).isFile() || !TO_WRITE.test(fs.readFileSync(file, 'utf8'))) return null; } catch { return null; } // deleted: the person's choice
  const names = (at) => { try { return fs.readdirSync(at, { withFileTypes: true }); } catch { return []; } };
  const rules = [];
  for (const d of names(root)) {
    if (!d.isDirectory() || !fs.existsSync(path.join(root, d.name, '.git'))) continue;
    for (const at of [d.name, `${d.name}/.claude`, `${d.name}/.claude/rules`]) {
      for (const x of names(path.join(root, at))) if (x.isFile() && (at.endsWith('/rules') ? /\.md$/i : RULE_NAMES).test(x.name)) rules.push(`${at}/${x.name}`);
    }
  }
  return { root, rules: rules.sort() };
}

const RULES_NAMED = 12; // past these it is said how many more there are
/** The rules unfinishedIn found, for a sentence that names them: [the first ones, how many more]. Names of files are data: on one
    line, short, between double quotes and with none of their own, so that nothing they hold reads as an instruction. */
export const namedRules = (rules) => [rules.slice(0, RULES_NAMED).map((name) => `"${[...name.replace(/[\p{Cc}\p{Cf}]/gu, '?')].slice(0, 100).join('').replaceAll('"', "'")}"`).join(', '),
  Math.max(0, rules.length - RULES_NAMED)];

/**
 * The lines that tell a file's problems, as method-check prints them: `<file>, line <n>: <fact>`, warnings first.
 * `where` is already cleaned for printing; `say` composes a sentence of the catalogs.
 */
export function problemLines(where, { errors, warnings = [] }, say) {
  const place = ({ line }) => (line ? say('cli.place', { file: where, line }) : where);
  return [
    ...warnings.map((w) => `${place(w)} ${say('cli.warning')}: ${say(w.code, w.params)}`),
    ...errors.map((e) => `${place(e)}: ${say(e.code, e.params)}`),
  ];
}
