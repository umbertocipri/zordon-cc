---
name: close
description: How a batch of a plan is closed where .claude/method.json exists, with the header and the next step, method-check --close, the version and changelog, the commit message with its Batch line and method-check --commit, and the prompt shown in chat. Load it before committing the work of a batch. A closing skill of the project's own comes first. Not for projects without that manifest.
---

# Close a batch

Closing a batch puts three facts into one commit: the batch is `done` in the plan's header, `## Next step` points to
what comes next, and the commit message names the batch with its `Batch:` line. Zordon reads all three; what is
missing shows there as work not closed.

**Only with the method.** This skill applies in a project whose `.claude/method.json` is valid. Without it, work is
closed and committed the way the project does it. When the project has a closing skill of its own, that one comes
first, and this one fills only what it leaves out. When to commit is said by the rules about the work ("Who commits")
and by the project's own rules; this skill says how.

1. Before closing
2. The header
3. The next step
4. The closing check
5. Version and changelog
6. The commit message
7. The commit
8. The prompt in chat

## 1. Before closing

A batch closes when its work is finished: the tests green, and the review round over, every finding marked, or skipped
by the person's choice (`/zordon-cc:review`). Stop without closing, and tell the person, when a question that
"Who decides" leaves to them is still open, in the conversation or in the review's feedback, or when the tests or the
project's checks are not green. A finding that was rejected does not wait for them: the final list says why.

## 2. The header

On the batch's line: `status: done`, `date:` the local date of the closing, and `version:` the version the work came out
with, when the project has one. `waiting_for` stays only when the batch waits for the person (a look, a decision), and
goes once they answer. A batch that ends with nothing more to do, but not as planned, is `dropped` with its `reason`.

The plan becomes `done` only when every batch is closed and `done_when` is true. When the batches are closed and the
criterion is not reached, the plan stays `open` and Claude proposes the missing batch to the person.

## 3. The next step

`## Next step` is rewritten for the batch that comes next, in the form `/zordon-cc:plan` gives (section 4), and its
mark names that batch. While the findings of a review are still to apply, the batch is not closed: the next step is
the next finding, with the review's mark, `(zordon-cc, review R-<n>)` (`/zordon-cc:review`). When every batch is closed
the section is removed. When the next step is not obvious, "Who decides" says whether Claude
settles it or asks the person first.

The plan of `/zordon-cc:plan` once D3 is closed:

````markdown
---
format: 1
id: onboarding
title: The onboarding of new users
description: From sign-up to the first project, in the person's language, with a welcome email.
area: web
status: open
created: 2026-11-24
done_when: A new user signs up, gets the welcome email in their language and creates a first project without help.
phases:
  S: Signing up
  D: The first day
batches:
  - { code: S1, phase: S, title: The sign-up form, status: done, date: 2026-11-26, version: 1.2.0 }
  - { code: S2, phase: S, title: "Languages: the texts as data", status: done, date: 2026-11-28, version: 1.3.0 }
  - { code: D1, phase: D, title: The welcome screen, status: done, date: 2026-11-30, version: 1.3.1 }
  - { code: D2, phase: D, title: The sample project, status: dropped, reason: the welcome screen already shows one }
  - { code: D3, phase: D, title: The welcome email, status: done, date: 2026-12-02, version: 1.4.0, after: [S2] }
  - { code: D4, phase: D, title: The tour of the first project, after: [D3] }
---
# Plan: the onboarding of new users

## Next step

```text
Start batch D4 of the onboarding plan (plans/onboarding.md): the tour of the first project, the last batch.
First: if the welcome email of D3 is not yet live, ask the person and stop.
Read: the header, section 2 and the section of D4.
Where: main, the commit that closes D3; suite 212/212.
Don't touch: src/mail/, closed in D3.
(zordon-cc, step onboarding/D4)
```
````

## 4. The closing check

```
method-check --close plans/onboarding.md D3
```

It checks the whole plan, then the batch: `done`, with its `date`, and a `## Next step` while other batches are open,
none once every batch is closed, not even a review's. It says what is missing; when nothing is, it prints the line for
the commit, `Batch: onboarding/D3`. Fix and run it again until it prints that line.

## 5. Version and changelog

Where the manifest marks an area `"app": true`, the version and the technical changelog of that app change in the same
commit as its code, in the files and the form the project uses. A commit that touches no app raises no number. A commit
never touches two apps: the work is split into two commits, each with its own version and changelog. A changelog for
the app's users, when the project keeps one, takes an entry only for a change people notice while using the app,
written in plain words.

## 6. The commit message

```
feat(web): the welcome email in the person's language

The email is composed in the person's language and falls back to
English, so that a language without a translation never sends an
empty email. Version 1.4.0.

Batch: onboarding/D3
Co-Authored-By: Claude <noreply@anthropic.com>
```

- **The first line** is `type(scope): text`. The type is one of `feat` (a new function), `fix` (a correction), `docs`
  (documents and plans), `refactor`, `perf`, `test`, `tools`, `chore`, `merge`, `revert`. The scope names all and only
  the areas the commit touches, by their ids in the manifest, separated by commas: `docs(web, shared): …`. When the
  project has no map from paths to areas, Claude judges which area each file belongs to; a plan belongs to its `area`.
- **The body**, after a blank line, says what changes and why.
- **The last paragraph** holds the trailer lines, `Key: value`, one per line: `Batch: <plan id>/<batch>` among them,
  before `Co-Authored-By:`, never as the last line.

The message goes into no file: it is given to the check, and then to git, on their standard input. Nothing is left in
the project, and two conversations closing at the same moment never read each other's message. First the check:

```
method-check --commit - <<'MESSAGE'
feat(web): the welcome email in the person's language

The email is composed in the person's language and falls back to
English, so that a language without a translation never sends an
empty email. Version 1.4.0.

Batch: onboarding/D3
Co-Authored-By: Claude <noreply@anthropic.com>
MESSAGE
```

It must answer `the message: in order. Fingerprint: 4e007bfa.`, with eight signs of its own: keep them. When it says
what is wrong, fix the message and check it again. The `Batch:` line is the one `method-check --close` printed, copied
as it is. A message written in a command, between `<<'MESSAGE'` and `MESSAGE`, goes to that command alone, as here:
followed by a pipe, or held in a variable or in `$(…)`, it makes a command Claude Code cannot read before it runs, and
the person is asked a permission each time. One is asked for every write inside the git folder too, so the message
never goes into a file there.

## 7. The commit

- **The commit** takes the message that was checked, word for word, in the same way:

  ```
  git commit --only -F - -- <paths> <<'MESSAGE'
  <the message, as it was checked>
  MESSAGE
  ```

  Git answers with the commit it made, as `[main 4f2a9c1] feat(web): …`. Check the message of that very commit, by its
  number and never as "the latest", since another conversation may have committed meanwhile:
  `git log -1 --format=%B 4f2a9c1 | method-check --commit -`. It must answer with the same fingerprint as the message
  that was checked: the two texts were then the same. When the fingerprint is another, or the message is not in order,
  stop and tell the person, with the number of the commit: never correct a commit with `--amend` here, which would
  rewrite another conversation's commit when one has come after.
- **What goes in**: the files of the batch's work, the plan, the version and the changelog, and nothing else: they are
  the `<paths>`, and `--only` leaves out what others have put in git's index. A new file is added first with
  `git add -- <path>`. Never a file of another conversation, never a file the work did not touch, even when it shows as
  changed.
- **In a project made of several repositories**, with the code in repositories inside this folder, git refuses one commit for
  both, so there are two or more. First the code, in each of those repositories the batch changed, with its version and its
  changelog: `git -C <repository> commit --only -F - -- <paths>`, the paths from that repository's folder, a new file added
  first with `git -C <repository> add -- <path>`, the message by that repository's rules and without the `Batch:` line. Then,
  here, the commit of this section, with the plan and the other files of this folder. When one of the first is refused, stop
  before the last: it would say the batch closed with its code not saved.
- **A proposal that is built** leaves the project's proposals in the very commit that builds it, whether that closes a
  batch or not: taking its entry out is Claude's work, not the person's.
- **A change by Zordon**, made when the person clicks on its page (`done_when`, a status or a `waiting_for` in a plan's
  header, an entry of the registers, a choice in the manifest), is not another conversation's work: in a file of the
  batch it goes into the batch's commit.
- **Stop without committing**, and tell the person, when one of the batch's files is also being changed by another
  conversation, or when git's index is locked (`index.lock`): wait, and never remove the lock.
- **The project's checks count.** Never `--no-verify` unless the person says so. When a check refuses the commit, read
  why, fix, and commit again.
- No push without the person's request.

## 8. The prompt in chat

After the commit, show in chat the handoff card of the rules about the work, then the next-step prompt, in a `text`
block identical to the plan's `## Next step`: the person pastes it into a new conversation. In a plan with a header the
card leaves out `Title:`, `Done when:` and `Finished:`, which the header holds. The card that closes D3:

```handoff
Where we are: D3 is closed: the welcome email goes out in the person's language, with English as the fallback. D4, the tour of the first project, comes next.
```

When the plan is done there is no next step: say so, with what `done_when` asked; the card still says where the work
stands.
