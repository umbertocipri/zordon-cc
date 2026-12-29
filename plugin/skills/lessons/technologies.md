# Lessons tied to a technology

Read only the sections for technologies the project uses.

## JavaScript

- A default parameter value applies to `undefined`, not to `null`: for data from far away use `??` or optional
  chaining, and switch to an object argument past two optional ones.

## React

- State updates are asynchronous: when an action needs a value the user just edited, pass it explicitly into one
  operation instead of setting state and reading it back.
- `flushSync` is not a guarantee: React skips it during render or commit, and production drops the warning.
- In an async handler, other non-awaited functions may spread stale closure state over yours: read the latest state
  from a ref refreshed at every render.
- Test components that remember finished work in a ref inside `<StrictMode>`: the double mount keeps the ref while
  cleanup undoes the work.
- A selector passed to a store hook may run at every frame: equality on its output saves the render, not the work.
- A derived array with a new identity makes identity-comparing libraries rebuild everything: weigh cost times
  frequency.
- A `finally` inside a component can make the hooks lint rule abandon the whole file; an "unused disable directive"
  warning is the only sign.

## React Flow

- Never derive from `getNodes()`/`getEdges()` right after `setNodes`: the store updates at the next render. Pass the
  fresh data explicitly, and test with a store that lags one write.
- A flag set by a library's start callback is not cleared by its stop callback on aborted gestures: clear it on
  `pointerup`, `pointercancel` and `blur`.
- A 3D canvas inside a zoomed node measures the zoom too: set the resize offset size and render on demand.

## Browser and build tools

- Count a page's console events from inside the page, installed before its scripts; protocol events include the
  previous load.
- A flood of identical errors may be re-printed by the reporting channel itself: find who re-prints, cut that loop.
- Touch thresholds written in page pixels shrink when a web page is scaled down to a phone viewport: test with a
  simulated phone and finger tremor, and express thresholds in real finger pixels.

## git

- A pre-commit check reads a snapshot of the index, not the working tree: git commits the index.
- Before treating uncommitted lines as another session's work, look for their origin in history; commit what you
  leave behind separately.

## zsh

- An unquoted variable is not split into words: a file list passed that way runs one file and gives a false green.
  Use `${=VAR}` or `xargs`, and check how many files ran.

## Python

- Mutation runs use `-B` and delete `__pycache__` every round: same-size mutations written within one second reuse
  stale bytecode.

## Supabase

- Functions run by triggers on the auth users table catch every exception and only warn: a propagated error blocks
  login with an opaque message.
- Edge functions called from the browser with a manual Bearer header verify the token inside, with platform JWT
  verification off: the CORS preflight carries no auth header.

## React Native, Expo and NativeWind

- Unicode emoji inside `Text` may render as placeholders on iOS: use a vector icon set.
- With NativeWind, a function-form style on `Pressable` may drop `backgroundColor`: put the background on an inner
  `View`.

## CSS layout

- A grid tuned for N columns that does not fit at a middle breakpoint gets an intermediate level with half the
  columns, not a collapse to one.

## Video and motion

- Judge a video's colour by decoding known grey patches in the real players (browser and native), not by the encoder
  or the specification.
- Motion that must look real uses a physical model or continuous velocity; plot the velocity curve before shipping.
