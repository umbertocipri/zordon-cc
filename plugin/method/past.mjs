// plugin/method/past.mjs: the highest number a proposal of a file ever had, for `method-check --next`. A proposal leaves its
// file once it is built, so the file alone does not say which numbers are used.
//
// The one check that starts a process, git, with no shell and only to read. It also reads the numbers Zordon keeps in the
// person's folder: one given from the page to a proposal that was built at once is in no commit, and its task still has it.

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { zordonHome } from './home.mjs';
import { nearestFolder } from './project.mjs';
import { PAST, highestInPast } from './registers.mjs';

/** Why the highest number cannot be told: `code` is its sentence in the catalogs. */
export class PastUnread extends Error {
  constructor(code, params = {}) { super(code); Object.assign(this, { code, params }); }
}

// Whether a path that leads nowhere goes through a link whose end is gone, as a folder kept on a disk that is not there now: what it
// holds is only out of reach.
function throughBrokenLink(file) {
  let at = file;
  while (!fs.lstatSync(at, { throwIfNoEntry: false }) && path.dirname(at) !== at) at = path.dirname(at);
  return !fs.existsSync(at);
}

// The number Zordon remembers for this file (`numbers` in writes.json, see addEntries in server.mjs), or 0 when there is none: no Zordon
// on this computer, or nothing written from its page yet. One that is there and cannot be read is not 0: a number would come out twice.
function rememberedByZordon(real) {
  let file = 'writes.json';
  try {
    file = path.join(zordonHome().folder, 'data', 'writes.json');
    // Looked at first: reading a pipe would wait for whoever writes in it.
    if (!fs.statSync(file).isFile()) throw new Error('not a file');
    const kept = JSON.parse(fs.readFileSync(file, 'utf8')), { numbers = {} } = kept;
    if (![kept, numbers].every((x) => typeof x === 'object' && x !== null && !Array.isArray(x))) throw new Error('not in its form');
    const number = Object.hasOwn(numbers, real) ? numbers[real] : 0;
    if (!Number.isInteger(number) || number < 0) throw new Error('not a number');
    return number;
  } catch (e) {
    if (e.code === 'ENOENT' && !throughBrokenLink(file)) return 0;
    throw new PastUnread('cli.memoryUnread', { file });
  }
}

const inRepository = (folder) => {
  for (let at = folder; ; at = path.dirname(at)) {
    if (fs.existsSync(path.join(at, '.git'))) return true;
    if (path.dirname(at) === at) return false;
  }
};

/**
 * @param {string} real  the path of the file of the proposals, the real one when it is there
 * @returns {Promise<number>}  0 when no number is known to be used
 * @throws {PastUnread} when git, or what Zordon remembers, is there and does not tell
 */
export async function highestEver(real) {
  const { folder, name } = await nearestFolder(real), remembered = rememberedByZordon(path.join(folder, name));
  if (!inRepository(folder)) return remembered;
  // A folder of git named in the environment, as inside a hook of git, would be another repository's.
  const { GIT_DIR, GIT_WORK_TREE, GIT_INDEX_FILE, ...env } = process.env;
  const git = async (...args) => (await promisify(execFile)('git', ['--literal-pathspecs', '-C', folder, ...args],
    { encoding: 'utf8', timeout: 10_000, maxBuffer: 64 * 1024 * 1024, env: { ...env, LC_ALL: 'C', GIT_TERMINAL_PROMPT: '0' } })).stdout;
  let past = null;
  try {
    const [common, commit] = (await git('rev-parse', '--git-common-dir', '--revs-only', 'HEAD')).split(/\r?\n/);
    if (!commit) { await git('symbolic-ref', '-q', 'HEAD'); return remembered; } // a branch with no commit yet; of a broken one git refuses to tell the name
    const shallow = path.join(path.resolve(folder, common), 'shallow');
    past = highestInPast(await git(...PAST, name), fs.existsSync(shallow) ? fs.readFileSync(shallow, 'utf8') : '');
  } catch { /* git is not there, or failed, or took too long */ }
  if (past === null) throw new PastUnread('cli.pastUnread');
  return Math.max(past, remembered);
}
