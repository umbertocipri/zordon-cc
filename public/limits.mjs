// Asking for the limits of the plans, apart from the rest of the data.

import { page } from './draw.mjs';
import { post, notify } from './requests.mjs';
import { drawnLoad } from './load.mjs';

// The limits, asked for once each load has drawn the last reading, and only while they are shown (limitsShown): not under
// the guide of the first start (decision 8, R-59 B1). `again`: each minute while the page is in sight. The server reads Claude's again from Anthropic only when that is due, and answers
// once done, so the page never waits for them. The page then takes the answer (limitsRead). Only the latest request's
// answer counts, and only for the load it was asked for: an older one, as an off arriving after a newer load turned the
// plan back on or one in the language before a change, is dropped, and a newer load whose turn it held asks once it is
// back (R-59 B2). retry: Riprova, which lifts the stop of a Mac that did not let it read.
let asked = null, askedFor = 0; // the request under way; the load the last one was asked for
export function askLimits({ retry = false, again = false } = {}) {
  if (!page.limitsShown()) return;
  if (!retry && (asked || (askedFor === drawnLoad && !again))) return;
  const forLoad = askedFor = drawnLoad;
  const request = asked = post('/api/claude-limits', retry ? { retry: true } : {}).then((answer) => {
    if (asked === request && drawnLoad === forLoad) page.limitsRead(answer); // else not the answer for what is on screen
  }).catch((e) => { if (retry) notify(e.message); }).finally(() => {
    if (asked !== request) return;
    asked = null;
    askLimits(); // a load drawn meanwhile, whose request this one held back
  });
}
