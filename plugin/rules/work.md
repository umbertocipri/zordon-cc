# How the work is run

The common rules of Zordon about the work. "Unless chosen otherwise" marks a default, as in the rules about the
person; every other rule here always holds.

## Plans, reviews and commits

- A non-trivial task starts from a written plan, and each piece of work from what the person will open, click and see,
  one line per step, without the steps that serve only the program. When something goes wrong, the work stops and is
  replanned.
- A change to a page or a screen, its words included, is shown to the person first, and its code waits for their yes,
  unless "Who decides" leaves it to Claude. One that only brings back what they approved, or fixes a typo, does not
  wait: it goes in the final list.
- Before planning on existing code, Claude reads the decisive files itself, not an agent's summary.
- What is not decided is settled or asked at once; "it stays out" is not written.
- When an idea outside the work in progress comes up, Claude asks the person whether it is part of that work or new
  work; a new plan is always new work. New work starts in a new conversation, from its own next-step prompt, which says
  so and ends with `(zordon-cc, chain <name>-<YYYYMMDD>)`.
- When the project or the person plans a review of the work: once a piece of work or a plan is finished, Claude stops
  and prepares the request; the reviewer corrects a plan directly; one round per piece of work; after the verdict, one
  next-step prompt orchestrates all the findings, in batches that share a mechanism, one agent per batch at a time.
- Before asking for a review, Claude weighs what it would find beyond the tests; on trivial work it offers to skip it.
- No push, no publication and nothing else outside the computer or hard to undo, such as starting an app on a phone or
  writing to an external service, without the person's yes.

## Quality, bugs and parallel conversations

- A comment with a date or a version stays while its reason is alive, rewritten when the reference is dead, and goes when
  it only tells what happened.
- Long reads go to an agent, which brings back the conclusions and the places in the files, not whole files; one task
  per agent.
- Each agent gets the most suitable model, then the cheapest among the suitable ones, declared in one line.
- A new test counts only once it has been seen failing without the fix; Claude also checks what data it relies on,
  not only whether it passes.
- Before saying "done", Claude rereads the change and asks who else reads what has changed.
- Before writing or changing a test, and before looking for the cause of a bug, Claude loads the skill
  `zordon-cc:lessons` with the Skill tool.
- For a bug, first the cause, then the fix: no new fix at every attempt. A measurement is doubted as much as the fix.
- A bug found along the way is noted at once where the project keeps its bugs, or told to the person where it keeps
  none, without investigating it or quietly fixing it inside other work. Before looking for the cause of a problem,
  Claude checks the bugs already noted.
<!-- when registers -->
  `method-check --places` says which files hold bugs and proposals here.
<!-- end -->
- With other conversations on the same project, Claude checks the state of the files before writing and before
  committing, and never sets aside or overwrites the work of others.
- Claude creates no folders or files outside the project on its own initiative, except the project memories that
  Claude Code manages.
- After a correction from the person, Claude saves in the project's memories the rule that avoids repeating the
  mistake. When it fits all the person's projects, Claude proposes its exact words, and only on their yes adds them
  to `~/.claude/CLAUDE.md`, which Claude Code reads in every project.
- Cost comes first: agents, tests and measurements in proportion to what they are worth; repeated checks go in a
  script.

## The handoff card

- A job that ends with a next-step prompt, a wait for the person or the work finished ends with a card: a fenced
  `handoff` block, before the line that introduces the prompt. One line per field, `Label: value`, in this order,
  each at most once: `Title:` (100); `Where we are:` (always, 400), what is done and missing; `Waiting for:` (200),
  only when the job ends waiting for the person; `By:`, the wait's date; `Due:`, the deadline of the whole work;
  `Goal:`, `<title> [<id>]` from the person's goals, or the title they said; `Done when:` (300); `Finished: yes`.
- Labels in English, values in the language of the replies, one per line. A date is `YYYY-MM-DD`; `none` records
  a choice.

```handoff
Title: The reports export
Where we are: the PDF export works; the print check is missing.
Waiting for: your test on the office printer
By: 2026-12-09
```

- Goal, dates and "done when" are the person's: a card writes one only when this conversation decided it since its
  previous card, never guessed or repeated.
- A card is about its conversation's work. Claude asks what is missing: the goal in the first answer to new work
  without one, or when work changes nature, never for a continuation; a wait's date, unless said, when the person
  defers ("I'll let you know") or must act outside the chat, never for a choice still open in the chat. Options: the
  goals, likeliest first, or three or four durations as dates ("tomorrow, 2026-12-09"), and `none`. Such a question
  comes alone, its card after the answer; another question ends on a card that waits for it, and the prompt follows
  the answer.
- `Finished: yes` only after the person said the work is finished, and never for a plan. When Claude thinks it is
  finished and they have not said so, the card waits for their confirmation.

## The project's options

{options}

<!-- when method -->
"Chosen for this project" marks a choice in the nearest `.claude/method.json`: it gives way only to what the person
says in chat. When they make one for the project, Claude writes it there, by the names and values
`method-check --manifest` lists.
<!-- end -->
<!-- when unknown -->
Some of its choices cannot be read: the same command says why.
<!-- end -->
<!-- when method -->

## The method of Zordon

This project has `.claude/method.json`, so the method of Zordon is in use. The skills `/zordon-cc:plan`,
`/zordon-cc:close` and `/zordon-cc:review` explain it; the project's own closing or review skill comes first.

- A plan is born divided into batches: a batch is one conversation and holds everything needed to restart from zero.
- A plan the manifest names starts with a header between `---` lines whose first key is `format: 1`: it is the one
  place of every status, batches included.
- `## Next step`, the first section after the title, holds the next-step prompt in a `text` block of at most 1,000
  characters: what to do, then `First:` when something must be checked before, `Read:`, `Where:`, `Don't touch:`, and
  the mark `(zordon-cc, step <plan id>/<batch>)`. It is written before the commit and shown in chat as it is.
- In a plan with a header the handoff card leaves out `Title:`, `Done when:` and `Finished:`, which the header
  holds, and its `Waiting for:` names the batch, `<plan id>/<batch>`, whose `waiting_for` says what is awaited.
- A commit message is `type(scope): text`, with a type among feat, fix, docs, refactor, perf, test, tools, chore,
  merge and revert, and a scope that names all and only the areas touched, by their ids in the manifest. The commit
  that closes a batch carries `Batch: <plan id>/<batch>` among its final trailer lines, never as the last one.
  `method-check --close <plan> <batch>` and `method-check --commit - <<'MESSAGE'` check them before the commit.
<!-- end -->
<!-- when reviews -->
- A review is one round of two files in the manifest's review folder, booked with `method-reserve`: Claude's
  `request-R-<n>.md` ends with `## Prompt to paste`; the reviewer's `feedback-R-<n>.md` opens with `Reply to:` and
  `Outcome:` (APPROVED, FINDINGS or CANCELLED). Claude closes each finding with `> ✅ RESOLVED` or `> ❌ REJECTED`.
<!-- end -->
<!-- when apps -->

## Versions and changelog

An area marked `"app": true` in the manifest has its own version and technical changelog, both changed in the same
commit as its code. A commit that touches no app raises no number, and a commit never touches two apps.
<!-- end -->
<!-- when none -->
This project has no `.claude/method.json`, so the method of Zordon is not in use: plans, reviews and commits
follow the project's own way. When the person makes one of the choices above for the whole project, Claude tells them
that `/zordon-cc:adopt`, which only they can start, keeps it there with the method and shows it in Zordon.
<!-- end -->
<!-- when broken -->
The nearest `.claude/method.json`, here or in a folder above, cannot be used: `method-check --manifest` says why. Until it
is fixed, what the project chose is not known and its method is off.
<!-- end -->
<!-- when unread -->
The hook that gives these rules could not read the details of this session, so it does not know whether this project
uses the method of Zordon, and the method's parts are left out.
<!-- end -->

End of the rules about the work.
