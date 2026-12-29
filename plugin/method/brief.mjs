// plugin/method/brief.mjs: the brief at the start of a conversation. Claude Code runs it at every start, a compaction
// included, so that Claude has the person's goals again (hooks/hooks.json, SessionStart).
//
// It runs `server.mjs --brief` of Zordon's folder in a process of its own, with the hook's input and output: the brief
// reads the data itself, so it arrives with Zordon off too. Its errors are dropped and it always exits 0, since a brief
// that cannot be made must not disturb the conversation; with no Zordon beside the plugin there is no brief.

import { spawn } from 'node:child_process';
import path from 'node:path';
import { zordonFolder } from './zordon.mjs';

const zordon = zordonFolder();
if (zordon) {
  spawn(process.execPath, [path.join(zordon.folder, 'server.mjs'), '--brief'], { stdio: ['inherit', 'inherit', 'ignore'], windowsHide: true })
    .on('error', () => {});
}
