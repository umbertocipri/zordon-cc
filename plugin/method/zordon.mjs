// plugin/method/zordon.mjs: where Zordon's own folder is, the one with server.mjs, for the hooks that turn it on and ask
// it for the brief. It is found from where the plugin is itself and never read from a file, so that nothing written
// there can name a program to run.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NAME } from './running.mjs';

const PLUGIN = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');

// The version of the Zordon in a folder, or null when the folder is not one.
function versionIn(folder) {
  try {
    const { name, version } = JSON.parse(fs.readFileSync(path.join(folder, 'plugin', '.claude-plugin', 'plugin.json'), 'utf8'));
    return name === NAME && fs.statSync(path.join(folder, 'server.mjs')).isFile() ? version : null;
  } catch { return null; }
}

/**
 * Zordon's folder and its version, or null when the plugin is alone. The plugin is read in place, inside that folder,
 * when it was added from a folder of this computer. Added from an address, it is a copy in
 * `cache/<marketplace>/<plugin>/<version>/`, and Zordon is the whole repository, in `marketplaces/<marketplace>/`.
 * @returns {{ folder: string, version: string } | null}
 */
export function zordonFolder(plugin = PLUGIN) {
  const marketplace = path.join(plugin, '..', '..'), cache = path.dirname(marketplace);
  const places = [path.join(plugin, '..'),
    ...(path.basename(cache) === 'cache' ? [path.join(cache, '..', 'marketplaces', path.basename(marketplace))] : [])];
  for (const folder of places) {
    const version = versionIn(folder);
    if (version) return { folder, version };
  }
  return null;
}
