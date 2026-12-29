// plugin/method/signal.mjs: tells Zordon that a conversation stopped, so that it can call the person when nobody answers.
// Claude Code runs it (hooks/hooks.json) when an answer ends (Stop), when an error ends it (StopFailure) and when a
// permission is asked (PermissionRequest), in the background: Claude never waits for it.
//
// The signal says what happened and in which conversation, never what was written: the server reads the words in the
// conversation's own file. So a program that holds the port in Zordon's place learns ids, the name of a tool and the
// digest of its input (call.mjs), and no text. It goes to this computer alone, on the port Zordon is on at (running.mjs),
// which can be another than the one in the settings, changed meanwhile; with none known, on that of the settings
// (home.mjs), and settings that cannot be read, or that name no port that can be used, send nothing.
//
// It prints nothing and always exits 0: with Zordon closed, or older than the signal, there is nobody to tell, which is
// a normal state and not a failure. Claude Code enforces no timeout on a hook in the background, so it ends by itself
// after DEADLINE, whatever it is waiting for: its input, the connection or the answer.

import http from 'node:http';
import { portOf, zordonHome } from './home.mjs';
import { portInUse } from './running.mjs';

const at = new Date().toISOString(); // the moment it started, just after the last line of what ended
const DEADLINE = 2000;
const EVENTS = new Map([['Stop', 'stop'], ['StopFailure', 'error'], ['PermissionRequest', 'permission']]);

// Whether Claude has work of its own under way, a command, a subagent or a wake-up it set, which will take the
// conversation up again without the person; null when Claude Code does not say.
function working({ background_tasks: tasks, session_crons: crons }) {
  const lists = [tasks, crons];
  if (lists.some((list) => Array.isArray(list) && list.length)) return true;
  return lists.every(Array.isArray) ? false : null;
}

// What the signal says of the input of a hook, or null when there is nothing to say.
async function signalOf(input) {
  const event = EVENTS.get(input?.hook_event_name);
  if (!event) return null;
  const signal = { session: input.session_id, event, at };
  if (event === 'permission') {
    const { callDigest } = await import('./call.mjs');
    return { ...signal, tool: input.tool_name, agent: input.agent_id ?? '', call: callDigest(input.tool_input) };
  }
  if (input.agent_id) return null; // a subagent that ends is work of Claude's: its conversation goes on
  return event === 'stop' ? { ...signal, background: working(input) } : signal;
}

async function send() {
  const { folder, configFile } = zordonHome(), port = portInUse(folder) ?? portOf(configFile);
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const signal = await signalOf(JSON.parse(Buffer.concat(chunks).toString('utf8')));
  if (!signal) return;
  const body = JSON.stringify(signal);
  await new Promise((resolve, reject) => {
    // An agent of its own: the shared one can be told by the environment to go through a proxy.
    http.request({ host: '127.0.0.1', port, path: '/api/signal', method: 'POST', agent: false,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) } }, resolve)
      .on('error', reject).end(body);
  });
}

setTimeout(() => process.exit(0), DEADLINE);
send().catch(() => {}).then(() => process.exit(0));
