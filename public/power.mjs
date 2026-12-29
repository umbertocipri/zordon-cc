// Turning Zordon off from the page. What the page shows afterwards is its own.

import { shared } from './shared.mjs';
import { serverFetch, post, notify, ServerOff } from './requests.mjs';
import { draw } from './draw.mjs';

// Turns off the Zordon that answers now, which may be newer than the one this page was drawn from. It answers once
// everything is saved, so the page says it is off only then, with `drawOff`. No answer at all, to either request, is a
// Zordon that is off too: closed already, or gone after waiting as long as a stop may take.
export async function turnOff(drawOff) {
  if (shared.power !== 'on') return;
  shared.power = 'stopping';
  draw();
  try {
    const { version, data } = await (await serverFetch('/api/version')).json();
    await post('/api/stop', { version, data });
  } catch (e) {
    if (!(e instanceof ServerOff)) {
      shared.power = 'on';
      draw();
      return notify(e.message);
    }
  }
  shared.power = 'off';
  drawOff();
}
