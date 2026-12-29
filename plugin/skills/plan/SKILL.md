---
name: plan
description: How a plan is written and kept where .claude/method.json names it, with the header that holds every status, the statuses of the plan and of its batches, the next-step section and where each fact lives. Load it before writing a plan, changing its header or starting a batch. Not for projects without that manifest.
---

# Plan

A plan of the method is a Markdown file named by the manifest's `plans` patterns. Its header, at the top, holds every
status; `## Next step`, right after the title, holds the prompt that starts the next conversation. Zordon reads
both, and the check after every edit tells Claude when the header is broken.

**Only with the method.** This skill applies in a project whose `.claude/method.json` is valid. Without it, plans are
written the way the project has always written them: leave that as it is, and add no header. A file the manifest's
`plans` do not name is not a plan of the method. A plan without a header was written before the project adopted the
method: it is not checked, and it gets a header only when the person asks. A plan whose top `---` block belongs to
another system (its first key is not `format:`) stays as it is: two headers cannot share a file. The project's own rules
about plans hold too; this skill gives the form.

**A new plan has a conversation of its own.** It is written in a conversation started for it, from its own prompt: one
that works on two plans stays, in Zordon, under the first. While a plan is being worked on, an idea that needs another
plan goes in the project's proposals, with what was already decided about it and its own next-step prompt, which ends
with `(zordon-cc, chain <name>-<YYYYMMDD>)`; the conversation that starts from that prompt writes the plan. Where the
project has no proposals, the prompt in chat carries what was decided. Small changes to another plan stay allowed.

1. Where each fact lives
2. The header
3. The statuses
4. The next step
5. While working

## 1. Where each fact lives

Each fact has one place, and is written only there:

| fact | place |
|---|---|
| id, title, description, area, "done when" and status of the plan | the header |
| each batch: code, title, phase, dependencies, status, date, version, what it waits for, why it was dropped | its line in the header |
| the prompt for the next conversation | `## Next step`, with a copy in chat |
| a review: what it refers to, who reviews it, its prompt | `request-R-<n>.md` (`/zordon-cc:review`) |
| a batch committed | the line `Batch: <plan id>/<batch>` in the commit message (`/zordon-cc:close`) |

They are not places of state: a table of statuses in the body, "done" written next to a batch's section, a copy of the
status in memories or in a handoff file. The body keeps the decisions, what each batch does and what happened, but
never says whether a batch is done: the header says it. A memory points to the plan instead of copying it. Priority,
goals, due dates and pauses are the person's, kept in Zordon, never in the plan. The person can also change
`done_when` from Zordon's page, close or drop a batch that is not the next step's, say the plan is done once every batch
is closed, and take away a `waiting_for`: Zordon writes it in the plan, and commits only when they ask.

## 2. The header

A block between two `---` lines at the very top, before the `#` title, whose first key is `format: 1`. Each batch is on
one line. A plan while its fifth batch is under way:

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
  - { code: D3, phase: D, title: The welcome email, status: doing, after: [S2] }
  - { code: D4, phase: D, title: The tour of the first project, after: [D3] }
---
# Plan: the onboarding of new users

## Next step

```text
Start batch D3 of the onboarding plan (plans/onboarding.md): the welcome email, in the person's language.
Read: the header, section 2 and the section of D3; the texts as data are explained in S2's.
Where: main, last commit 7c1e0b2; suite 204/204.
Don't touch: the sign-up form, closed in S1.
(zordon-cc, step onboarding/D3)
```
````

The keys of the plan, and no others:

| key | required | form |
|---|---|---|
| `format` | yes | `1` |
| `id` | yes | lowercase letters, digits and `-`, starting with a letter, at most 40: the plan's name outside its file. It never changes, not even when the file or the title does: the step marks name it, and Zordon keeps under it what the person chose for the plan |
| `title` | yes | at most 100 characters |
| `status` | yes | `open`, `done` or `dropped` |
| `description` | no | one line, at most 200 |
| `area` | no | the `id` of an area of the manifest |
| `created` | no | `YYYY-MM-DD` |
| `done_when` | no | at most 300: what must be true for the plan to be done; it lives only here, never repeated in the body |
| `branch` | no | the git branch the plan is carried out on, when it is not the main one |
| `phases` | no | one line per phase, `<code>: <title>` |
| `batches` | no | one line per batch |

A batch: `code` (required, `[A-Z][A-Za-z0-9-]{0,11}`, unique in the plan), `title` (required, at most 100), `phase` (a
code of `phases`), `status`, `date` (`YYYY-MM-DD`), `version` (the version the batch came out with, no spaces), `after`
(codes of this plan, `[S2, D3]`), `waiting_for` (what is needed from the person, at most 200), `reason` (why it was
dropped, at most 200).

**The strict form.** One value per line; a list is `[a, b]`; each batch is one `- { … }` on its own line; a comment
stands on a line of its own. No tabs, no text over several lines, no anchors or tags. Double quotes, where only `\"` and
`\\` are escapes, go around a value that holds `: ` or ` #`, that starts with a sign other than a letter or a digit, or
that YAML would take for something else than text (`yes`, `no`, `null`, `1.10`, `9:16`). Inside a batch's braces a
comma or a bracket needs quotes too. The check names the line and what to change.

**Codes.** `L1`, `L2`… in a plan without phases. With phases, the phase's letter and a number (`S1`, `D3`), with a
letter that no register of the project uses. `L` is taken by the plans without phases, `B` and `P` by bugs and
proposals, and the project may have taken others for its own series, such as decisions or reviews. Before choosing the
letter of a new phase, read how the project numbers things in its `CLAUDE.md`, its rules and its registers, and leave
out every letter they use: a project that writes its decisions `D12` and its reviews `R40` has taken `D` and `R`. The
letters of the example above are only an example. A code already in a plan keeps its letter even when a register uses
it: commits and reviews name it as it is. A batch split in two takes new codes, one per conversation (`D4-1`, `D4-2`).
Outside its plan a batch is called `<plan id>/<code>`: `onboarding/D3`.

**`branch`.** A plan carried out on a branch, in a worktree, says so with `branch:`, and Zordon reads it from that
worktree, also when the copy in the main folder does not say so, as long as that copy does not go on by itself. A plan
that is only on another branch shows on the page too, from its worktree or, with none, from the branch's last commit,
where it can only be read. Once the branch is back in the main one, `branch` is removed.

## 3. The statuses

The plan is `open`, `done` or `dropped`. A batch:

| status | meaning | with |
|---|---|---|
| `todo` | nobody has started it; the value when `status` is missing | — |
| `doing` | a conversation is working on it | — |
| `done` | finished, and the findings of its review applied | `date`, and `version` when it came out with one |
| `dropped` | no longer to be done, or replaced | `reason` |

- A batch becomes `doing` when its conversation starts on it, and `done` at its closing, before the commit
  (`/zordon-cc:close`).
- "Done but not committed" is not a status: git knows it.
- `waiting_for` says what is needed from the person ("your look at the new email"); while it is there, Zordon
  shows the batch as waiting for them. It is removed once they have answered.
- The plan is `done` only when every batch is `done` or `dropped` and `done_when` is true. When the batches are closed
  and the criterion is not reached, the criterion counts: the plan stays `open`, and Claude proposes the missing batch.

## 4. The next step

`## Next step` is the first `##` section after the `#` title. It holds one `text` block and nothing else, at most 1,000
characters with the mark:
- the first line says what to do: the plan, the batch, the goal;
- `First:`, only when something must be checked before starting;
- `Read:`, what to read, by section when the plan is long;
- `Where:`, the branch or the worktree, the last commit, the state of the tests;
- `Don't touch:`, what stays out;
- the last line is the mark `(zordon-cc, step <plan id>/<batch>)`, naming a batch of this plan still `todo` or
  `doing`. After a review's verdict, while its findings are still to apply, the next step is the next finding, and its
  mark is `(zordon-cc, review R-<n>)` instead (`/zordon-cc:review`); once the last finding is applied, the step mark
  comes back.

The labels are fixed words, in English; the rest is in the language of Claude's replies. The prompt says where things are written
(the plan, the rules, the skills) and copies none of them. It is written before the commit and shown identical in chat.
When every batch is closed the section is removed: there is no step left to point to. When the next step is not clear
(two roads, an order the plan no longer holds), "Who decides" says whether Claude settles it or asks the person before
writing it.

A restart prompt that is not about a plan stays in chat only, in the same form, and ends with `(zordon-cc, chain
<name>)`. The name is short (lowercase letters, digits and `-`, at most 40) and ends with the date of the first restart,
`bugfix-20261201`: it is chosen then and repeated identical in every later restart. A name without the date at the end
ties the conversation to no chain.

## 5. While working

- **The check after every edit.** A `Write` or `Edit` of a plan is checked at once, and a broken header comes back
  with the line and the fact. The edit is already on disk: fix the header right away. A warning, such as something that
  looks like a key, does not block, but is told.
- **What the check does not see**: edits made with Bash or by other tools, and a reviewer's corrections. After them,
  run `method-check <plan>`, which must answer `in order.`
- **No secrets.** Plans and their prompts end up in commits and in other conversations: no keys, tokens or passwords,
  not even as an example.
- **The handoff card.** A job inside a batch ends with the card of the rules about the work. In a plan with a header
  the card leaves out `Title:`, `Done when:` and `Finished:`, which the header holds. When the batch waits for the
  person, `waiting_for` on its line says what, and the card's `Waiting for:` names the batch, with `By:` for the
  date the person gave, or `none`:

```handoff
Where we are: the welcome email is written in both languages and tested; it goes live once its look is approved.
Waiting for: onboarding/D3
By: 2026-12-04
```
