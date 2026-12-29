---
name: lessons
description: Engineering lessons learned from real failures, grouped by task. Load before writing or changing a test, before diagnosing a reported problem, before measuring or judging data, before adding a guard, validation or limit, before planning changes to existing code, when several sessions or agents work on the same project, and before writing a prompt for a model call.
---

# Lessons

Each lesson below comes from a failure that cost real time: tests green for months while checking nothing, work lost
to another session, decisions taken on a wrong measurement. Read the section for the task at hand, not the whole file.
If the project uses a technology listed in `technologies.md`, read that section too.

## Tests that really test

- **See it fail.** Break the line the test guards and watch it turn red before counting the test. Check that the
  broken line actually runs on the test's path, that the file still compiles, and how many tests ran: a mutation that
  breaks the syntax or sits on a branch the test never takes looks exactly like a mutation no test catches.
- **Ask what the test leans on.** Assert a value only the working mechanism can produce, not the shape of the result:
  shape checks pass with the mechanism switched off. A command that returns zero may simply not have run: check the exit
  code and the raw output.
- **Fixtures and fakes as poor as production.** Compare a fixture field by field with what production really produces;
  a richer fixture keeps a dead feature green. A fake of a store with deferred updates must hide writes until they are
  committed, return snapshots and replace objects rather than mutate them.
- **Enter where the user enters.** Test a command through what the click really calls. When a fix carries a new fact
  into a condition, add an end-to-end test whose mutation removes the line that passes the fact: unit tests that hand
  the fact in stay green with the wiring cut. When two functions are always called together, test through both.
- **Pick the right observable.** Identify which actor produced an effect by its output, not by a parameter the
  mutation changes. To prove data is re-read, change it between the two reads. To prove a cost-saving early exit, pass
  an input that throws when read, plus a control where it is read.
- **One rule, one place.** A rule written both in an early filter and in the final check keeps every single mutation
  green: define it once. Two protections kept on purpose against one defect (a fix, and a safety net behind it) are
  tested apart. Mutating only the upstream one stays green because the downstream one catches the error: that shows
  the net works, not that either is useless. Then mutate both (a double mutation): the bad input reaches the result
  unguarded, and the tests must go red on the result itself, not on the net. Each protection stays in production:
  never delete one just to make a test fail.
- **Randomness and time.** After touching a random branch, update every fake that routes by content and run the tests
  several times. Spread small consecutive seeds before using them. An intermittent failure that vanishes gets run 40
  times, on HEAD too: an extra check on top of listing the checks that re-judge a stabilised draw (see «Diagnosing a
  defect»), not a substitute. Never assert absolute times in a parallel suite: measure a ratio, take the minimum of N
  runs, and set the threshold after measuring both the healthy and the broken code.
- **Tests that scan source code.** Assert the set of files scanned, strip comments with a real parser (a regex eats
  code), grant exceptions by exact form and file rather than by prefix, and keep the deliberate break as a test.
- **Async windows.** To test the window between an async check and a send, inject the fault k microtasks after an
  outside anchor, for k = 0..N, and assert the invariant at send time.
- **When an old test turns red** after a new fix, measure on real data which of the two is wrong before touching
  either. When a review asks for a prohibition, apply it, run the whole suite and read what turns red: if it describes
  valid behaviour, narrow the fix.
- **Mocks follow modules.** A wrapper around a function that tests mock at module level goes in its own module: a call
  inside the same file bypasses the mock.
- **Generated behaviour.** Before asserting something that depends on generated output, run the real generators with
  the fake model over many seeds to confirm the case can occur at all; otherwise the test passes on nothing.

## Measuring

- **Measure before the fix, and doubt the instrument.** Write the measurement and its baseline before the cure, and
  question the tool as much as the cure. A keyword classifier chooses what to read; it does not deliver verdicts.
- **Distrust the welcome result.** When a measurement confirms what you hoped, rerun it without looking at the table,
  with the cohort and patterns declared beforehand, and treat every exception as a defect of the measurement.
- **Measure today's code.** Use data produced by the current code; check with `git log` whether the mechanism changed
  inside the window and cut the sample there. Find when a defect began with `git log -S`, not by rereading history.
- **Code says, data shows.** Reading the code tells you what it says; only real data tells you what happened, including
  data nobody asked about. For every guard, ask in which state it never runs.
- **Count effects, not names.** Counting who calls a helper measures the name: other names and mechanisms do the same
  job. A zero is a verdict only once you know what existed when the question was asked.
- **Look at the whole batch.** Redundancy, monotony and dropped fields exist only across samples. A mechanism that
  chooses among alternatives is measured on combinations, not one point at a time; one that lists what exists to avoid
  repeats is tested at a large N before tuning. Before taking a modulo of a non-cryptographic hash to make a choice,
  mix the hash with a finalizer that folds the high bits into the low ones: the modulo reads only the low bits, and
  mixing more input into the hash leaves them as weak as before, so several choices derived from it stay correlated even
  when each looks varied alone. This is the output step; spreading small consecutive seeds is the input step.
- **Numbers that lie quietly.** Recompute a printed percentage from the amounts beside it. Leaving an uncertain input
  out counts it as zero, the surest wrong assumption: use a declared hypothesis instead. Use the same quantity to
  select, adjust and verify a threshold, and test that it is reachable.
- **Validate as the consumer reads.** To check something another program will read, imitate that program, not a regex
  over the text. A checker that caps the differences it prints is not a full report: read the real diff.
- **Clean conditions.** Background load generators stop with a `trap` on exit, and machine load is checked before any
  timing is trusted. Sizes on screen are measured in device units with a script; "not visible" is said only after
  scanning the whole frame.
- **Judging many model outputs.** Use blind readers calibrated on a human-judged sample, never reveal the judged
  attribute before the votes, and look for repeated formulas, not repeated words.
- **Measure what the guard allows.** When a mechanism works on the difference between two items, measure only pairs
  the permitting guard really lets through: it may make them identical by construction.

## Diagnosing a defect

- **The defect log first.** Before diagnosing a reported problem, search the defect log for the symptom and the
  suspected files, closed entries included: the cause may already be written there.
- **Which path made the data.** Before blaming a mechanism, find which code path produced the data, and for outputs
  built from several model calls, which call wrote the faulty part and with what input.
- **Reading is a hypothesis.** A defect deduced from code is reproduced by changing one variable; if it does not
  appear, guard the unwritten invariant that prevents it.
- **Final state is not history.** Saved data shows the end state, not how it arose. A perfectly regular pattern may be
  the hand of the person who produced it: ask before calling it systematic.
- **Compare the layers.** When a user reports an inconsistency, compare the raw output, the structured data and what is
  displayed: the display layer is often the one lying.
- **Check what the thing really is.** Before fixing the poverty of a level, open the code that builds, validates and
  draws it: no measurement questions the name of what it measures.
- **Separate causes before curing.** For a defect only the user can perceive, first run a test that separates the big
  causes; after two failed cures, stop and isolate.
- **Silent degradation.** Find who writes each field that has a soft fallback, and check that named external models
  and endpoints still exist: comments and tests can describe behaviour that never existed. An invisible element gets its
  counts instrumented before anyone concludes the data is empty.
- **Defects through a model.** Probe with the real model outside the suite, with negative controls, judging each
  candidate several times. Before blaming a tool, verify with a fingerprint that you read the file actually sent.
- **A cure that stabilises a draw.** When a cure makes a random value stable across retries, list every check that
  re-judges that value before calling it done, including values the model cannot correct. If one rejects the value,
  every retry repeats the same rejection and can never succeed: a probabilistic way out has become a dead end. An
  intermittent failure seen after such a cure, even one gone at the next run, is caused by the cure until proven
  otherwise.
- **Use the project's own commands.** Run the linter through the project script: a single-file run uses another
  configuration and reports false errors.

## Guards, validation and limits

- **Block errors, warn on choices.** A legitimate user choice gets a warning with its measured cost, not a block.
  Before shipping a gate, run it on real correct outputs and count what it rejects.
- **Gate on the work, not the type.** Continuous work (a ticker, a poll) is gated on whether the job started and
  finished; a type predicate has no exit.
- **Simulate instead of listing.** A guard that compares attribute lists forgets the second step of a gesture: simulate
  the resulting state and reject the whole set if it breaks a property. Authorized actions that go through the same
  intercepted API re-enter the guard: write beneath it.
- **New subject, reread every rule.** When a mechanism gains a second kind of subject, reread each rule asking whether
  the new subject has the fact it depends on.
- **Ask the relation, not the copy.** A field copied from a parent survives the removal of the link.
- **Caps have a direction.** A limit on a growing list says which side it drops (keep the newest for avoid-repeat
  lists); the cut lives in a pure function whose direction is tested, and a source contract proves it is called.
- **One value, one meaning.** A value that says two things (-1, null, 0) makes the guard decorative; a boolean that
  answers two questions is wrong both ways. Split them.
- **Explicit lists, not prefixes.** Selecting by name prefix catches strangers; use an explicit list tied to its source
  by a test.
- **Code enforces, prompts ask.** A property that must hold (uniqueness, for instance) is enforced in code, and its
  fallback is tested with a crowded catalog.
- **Every outcome reaches the waiter.** Reject or return a status, never swallow; reset loading state in `finally`; an
  injected callback is asserted, not optional-called, or a silent no-op looks like success.
- **A rule for many paths** lives in a shared module protected by a source contract, not inside one handler.
- **A new field crosses three gates:** validators or allow-lists that rebuild objects, every alternative creation
  path, and the prompt that asks for it.
- **Scripts and commits.** Chain a writing script and its commit with `&&`, never `;`.

## Data and state

- **Absent, malformed and empty differ.** Keep them distinguishable, and test the presence of a field, not its
  truthiness.
- **Local copies need an ending.** For data the source of truth does not have yet, decide when an entry is finished
  and who removes it when the source deletes it.
- **New data, old assumptions.** Before enabling a mechanism on a new kind of data, list what it reads and deduces and
  count the real formats on both sides. Before writing into a shared structure, find every reader and what it assumes.
- **Lifetimes.** Two states with different lifetimes (a saved preference, a session selection) are not mutually
  exclusive: resolve them when drawing, do not overwrite the saved one.
- **Assigned versus declared.** When code overrides what a model returned, keep two fields and count the deviations.
- **Visible gap over silent lie.** A fallback that saves a plausible wrong value is read as true forever; a retryable
  gap is cheaper.
- **One source of state** for two parts of the interface that show the same operation. Client caches carry the app
  version in their key.
- **Renames.** Before renaming anything that may be cited, grep the whole repository, not what you edited; after a bulk
  rename, rerun measurements on stored data, which keeps the old name.
- **Prose stays true.** After re-pointing a reference, reread the whole sentence. A comment saying "this cannot be
  done" is a flagged gap, reread when a new caller arrives. A new prohibition means counting its entry paths, the
  operation that replaces it, and the promises still written in comments and tests. An agent editing documents with
  change markers must mark only lines that exist in HEAD.

## Parallel sessions and concurrency

- **Shared working tree.** Check `git status` right before writing and before committing; write with scripts that
  abort when the text to replace does not match; never `git stash` (it shelves everyone's work); verify on a clean copy
  (`git archive HEAD`) and bring changes back as a patch, never by copying over files others touched. Check status before
  running anything that regenerates files from the working tree.
- **Parallel tool calls** never `cd`: they share the working directory. Parallel agents collide through mocked modules
  even when they write different files.
- **Async gaps.** Read the caller after the function returns: an `await` there reopens the window. Read shared state at
  the moment of use, not before a wait.
- **Serialize every writer** to the same place, reuse the existing queue, and guard work in flight with an epoch
  token. Never acquire the same lock inside itself: divert before the wrapper takes it.
- **Ask for every type.** A mechanism about time or shared state (queue, lock, cache) built for one type of entity is
  asked at once for all the others.

## Reading code before acting

- **End to end before proposing.** Before offering options, read the mechanism end to end and confirm the data really
  reaches what you are discussing: a schema that exists is no proof that any code fills it.
- **Read the files yourself.** Before writing plan steps for existing code, read every file the plan touches in full,
  not an agent's summary: summaries drop the details that break plans.
- **What exists, what is missing.** What exists is answered by the code, not the roadmap; what is missing by the
  feature's plan, not by reviews or defect logs.
- **Borrowed functions.** Before reusing a function, reread the question it was written to answer and its fallback
  values.
- **Cite the body.** Quote a recorded decision from its body, not its title or summary.
- **Source readers.** A reader that reports "not found" is suspected first. Test it on the real forms found in the
  repository, including the wrappers a parser adds.
- **Long outputs may be compressed.** Text that must stay identical is copied from file to file by a script, never
  retyped from a tool's output.

## Cost

- **Agents.** Cost is turns times the context carried. Give a judging agent all the data in one message; do mechanical
  checks and renames with scripts.
- **Retry budgets.** Count the calls of one iteration, including what the check calls; nested loops multiply budgets.
  Every retry around a paid call has a bounded worst case.
- **Proportion.** Tooling around an experiment costs less than the experiment. Visual drafts render at the smallest
  size that lets you judge; every image kept in context is paid again at each turn.

## Prompts for model calls

- **Agreeing outputs in one block.** When prose and structured data must agree, ask for one indivisible block and
  compose the prose from what was accepted.
- **Every example is a claim** that the validation accepts it: test it against the gate. Keep thresholds in one
  constant, and make retry notes say what was wrong.
- **Closed vocabularies** are printed as token plus gloss and copied verbatim; bare words are read as language and
  replaced by synonyms.
- **Fixed facts leak.** A fixed fact next to an open field makes the model deduce the field from it.
- **Invalid structure** is retried silently a few times, classified by error code, not message text.
- **Changing model** is a dependency change: list the available models, test each with the real configuration, and
  recheck parameters, prices and token counting. A generic 400 on a schema is bisected on the real endpoint, one
  feature at a time.
