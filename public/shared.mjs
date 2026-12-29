// What more than one file of the page changes, in one object. A file cannot assign a variable it imports: the browser
// says "Assignment to constant variable", and only once that line runs, on a click no one may try for weeks. A field of an
// imported object it can. What one file alone changes stays a variable of that file, which the others read.
export const shared = {
  // Whether Zordon is on: 'on', 'stopping' while it turns off from here (see turnOff), then 'off', for good: the page
  // asks it for nothing more, until it is loaded again.
  power: 'on',
  away: false, // whether nobody answers, until the window hears from Zordon again (see screens.mjs)
  discovered: null, // folders from /api/discover, read when a view needs them
  // Why they could not be read, { code, message }, null when they were; the code is the system's, and is missing when it was
  // the server that failed or did not answer.
  unreadableFolders: null,
  // When a redraw removes the field that has the focus, Chrome sends it a `change` if it was typed in since its last one,
  // before the person has pressed Enter or left it. Its handler would save the text half typed, as the person's
  // decision; so while draw replaces the view and the panel, this says so, and every `change` is dropped (see el): draw
  // sends what the field held once it knows that the field did not come back.
  replacing: false,
};

// small view choices that must survive a refresh; goOnUnreadable: "Go on anyway" pressed on the screen of conversations
// that cannot be read (see unreadableView), until the page is loaded again or they can be read; notificationTried: the
// first notification was just sent (see setNotifications); notificationsFail: this browser says it can show them, and
// refused the first one
export const ui = { goOnUnreadable: false, notificationTried: false, notificationsFail: false };
