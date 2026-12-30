// plugin/method/start.mjs: the start hook. Claude Code runs it when a session starts, resumes, is cleared, forked or
// compacted (hooks/hooks.json, SessionStart with no matcher), three times: `start.mjs person` gives the common rules about
// the person, `start.mjs work` those about the work, and `start.mjs project` what is still to complete in the project's
// CLAUDE.md, or nothing. Each process gives a context of its own, and Claude Code passes each one whole only up to 10,000
// characters: start.test.mjs keeps each block well under that.
//
// The input is the session as JSON on stdin; only its `cwd` is used, to find the project (rules.mjs). The person's name and
// how they chose that Claude talks come from their settings (talk.mjs). The answer is one JSON on stdout. It always exits 0,
// starts no process and uses no network. A failure of its own is one line of context, never silence: a start hook never
// stops a session, so nothing else would tell that the rules are missing.

// The input of SessionStart is a few hundred bytes.
const INPUT_LIMIT = 1024 * 1024;

const context = (text) => ({ hookSpecificOutput: { hookEventName: 'SessionStart', additionalContext: text } });
// Text for a message about a failure: no control or format characters, short.
const plain = (text) => [...String(text).replace(/[\p{Cc}\p{Cf}]/gu, '?')].slice(0, 300).join('');

// The input, or null when it is over the cap. Past the cap the rest is still read and dropped, so that Claude Code is
// never left writing into a closed pipe.
async function readInput() {
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size <= INPUT_LIMIT) chunks.push(chunk);
  }
  return size <= INPUT_LIMIT ? Buffer.concat(chunks).toString('utf8') : null;
}

// The person's name and choices as they saved them in Zordon; none when they cannot be read, and then the rules have their
// defaults and do not speak of the name. What is wrong with the settings is said when Zordon turns on (turn-on.mjs).
async function savedTalk() {
  try {
    const [{ readConfig, zordonHome }, { talkOf }] = await Promise.all([import('./home.mjs'), import('./talk.mjs')]);
    return talkOf(readConfig(zordonHome().configFile));
  } catch { return {}; }
}

async function answer() {
  const block = process.argv[2];
  const input = await readInput().catch(() => null); // an input that breaks off is as one that could not be read
  // Loaded here and not imported at the top, so that even a broken rules.mjs ends in a line of context.
  const { BLOCKS, compose, composeUnfinished, situationOf, unfinishedOf } = await import('./rules.mjs');
  if (block === 'project') {
    const text = composeUnfinished(unfinishedOf(input));
    return text ? context(text) : {};
  }
  if (!BLOCKS.includes(block)) {
    return context(`The start hook of Zordon was given "${plain(block ?? '')}" instead of person, work or project, so one block of its common rules is missing.`);
  }
  return context(compose(block, block === 'work' ? await situationOf(input) : await savedTalk()));
}

answer().catch((e) => context(`The common rules of Zordon about the ${plain(process.argv[2] ?? '')} did not load: ${plain(e?.message)}.`))
  .then((out) => process.stdout.write(JSON.stringify(out)));
