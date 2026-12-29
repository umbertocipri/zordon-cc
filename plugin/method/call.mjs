// plugin/method/call.mjs: how the plugin and the server name one tool call without sending its words. Claude Code gives
// a permission request the input of its call and not its id, so the signal carries the SHA-256 of that input
// (signal.mjs) and the server looks for it among the calls in the conversation's file. The two can hold the same input
// with its fields in another order: both sides put them in order first, at every depth.

import crypto from 'node:crypto';

const ordered = (value) => (Array.isArray(value) ? value.map(ordered)
  : value !== null && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((k) => [k, ordered(value[k])]))
    : value);

export const callDigest = (input) => crypto.createHash('sha256').update(JSON.stringify(ordered(input ?? null))).digest('hex');
