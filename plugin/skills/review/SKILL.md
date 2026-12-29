---
name: review
description: How a review round runs where .claude/method.json has "reviews", from booking with method-reserve to the request and its prompt, reading the feedback, applying and marking the findings. Load it when finished work or a plan is to be reviewed, or when the reviewer has answered. Not for projects without that manifest.
---

# Review

A review round is two files and one turn for the reviewer: the request, written by the conversation that did the
work, and the feedback, written by the reviewer. Each piece of work goes to the reviewer once; then the findings are
applied and the work moves on.

**Only with the method.** This skill applies in a project whose `.claude/method.json` is valid and has `reviews`.
Without it, the project reviews in its own way, or not at all: leave that as it is, and book nothing. When the project
has a review skill of its own, that one comes first, and this one fills only what it leaves out. When a round is
opened is said by the rules about the work and by the project's own rules; this skill says how.

1. Book the number
2. Write the request
3. Hand over the prompt
4. Read the feedback
5. Apply the findings
6. Cancel a round

## 1. Book the number

From the project, run:

```
method-reserve --type code --plan onboarding --batches D3
```

`--type` is `code` (work done), `plan` (a plan to correct before it is carried out) or `consult` (a document to read,
or a question). `--plan` and `--batches` say which plan and batches the round belongs to, when it belongs to a plan;
`--batches` needs `--plan`. The command prints three lines: the ID, `R-<n>`, then the request and the feedback as
absolute paths. It has created both: the request with `ID:`, the lines of the options and a comment; the feedback with
`<!-- awaiting review -->`.

- **Use that pair, and only that, from the start to the end of the round.** Never choose a number by looking at the
  folder, and never look for "the latest request": two conversations that look at the same moment take the same
  number, and the second request erases the first. The command creates each file in one step of the operating system,
  and whoever arrives second gets the next number.
- **From a worktree** the pair lands in the main working folder of the repository, so that every worktree books in one
  sequence: write the request at the printed path, not in the worktree's copy of the folder. The printed paths are
  then outside the folder you work in, and the prompt names the pair by those absolute paths and says apart where the
  work is (section 2): a path from the top would lead a reviewer opened in the worktree to the worktree's copy of the
  folder, where the request is missing or old and where its feedback would land, while the booked one stays awaiting
  review.
- **If the command refuses, or says the booking is only in part**, stop and tell the person what it printed. Never
  create the files by hand and never delete a booked file: a number, once taken, stays taken.
- **For `Type: plan`**, put the plan in git first, with a commit or at least `git add`: the reviewer corrects the plan
  in its own file, and only git shows what changed.

## 2. Write the request

Read the booked request, then rewrite it whole: the header lines at the top, then the body, then the prompt at the
bottom. A complete request:

````markdown
ID: R-42
Type: code
Plan: onboarding
Batches: D3
Reviewer: claude
Date: 2026-12-02 10:40
Version: 1.4.0   Branch: main

# Batch D3 of onboarding: the welcome email

## What I was asked

The welcome email sent after sign-up, in the person's language, as batch D3 of the plan describes it.

## Files touched

- `src/mail/welcome.js`: the email is composed from the person's language and falls back to English, so that a
  language without a translation never sends an empty email.

## Where I am least sure

The fallback is tested with one missing language only.

## Out of scope

The sign-up form, which another plan changes.

## How to see the work

`git show 4f2a9c1`.

## Choices on which I ask an opinion

1. The email is sent after the first sign-in, not right after sign-up: a mistyped address gets no email.

## Prompt to paste

```text
You are the reviewer of this repository. If it has instructions for reviewers, follow them. Read
reviews/request-R-42.md, ID R-42: a code review of the work in git show 4f2a9c1. Look at whether it really works,
what else it breaks, security, scale and how simple the code is, even if the change is small, and give an opinion
on the choices the request lists. Ask me only what you cannot judge without me. Then write, in the language of
the request, only reviews/feedback-R-42.md, no other file: "Reply to: R-42", then "Outcome: APPROVED",
"FINDINGS" or "CANCELLED", then the findings grouped in batches that share the mechanism, ordered by severity,
each under a heading "### A1 — [HIGH] <title>" with the file and line, what is wrong and why it is a concrete
problem, and last the questions still to decide, each with your recommendation, or "none".
(zordon-cc, review R-42)
```
````

**The header lines** are in English whatever the language of the project, one per line, in this order:
- `ID:` the booked one, always the first line.
- `Type:` `code`, `plan` or `consult`.
- `Plan:` the `id` from the plan's header; required when `Type: plan`. `Batches:` the codes of the batches the work
  belongs to, separated by commas; only with `Plan:`.
- `Reviewer:` the manifest's `reviews.reviewer`. When the manifest names none, the reviewer that the project's rules
  or the person have chosen; when nobody has chosen, or the manifest's cannot be read, the default of "Who reviews the
  work", a Claude agent, written `claude`. It is an id: lowercase letters, digits and hyphens. When the manifest says
  `nobody` and the person asks for this one review all the same, whoever they name, else `claude`; the manifest stays as
  it is.
- `Date:` the local date and time of writing, `YYYY-MM-DD HH:MM`.
- `Version:` and `Branch:`, on one line or on two: the version of the app the work belongs to, and the branch it is
  on; `—` when there is none.

**The body** is in the language of Claude's replies, and gives the reviewer what it cannot see by itself:
- **What I was asked**: the request in two lines, so that the work is judged against the real goal.
- **Files touched**: each path with what changes and why that choice; grouped by mechanism when they are many.
- **Where I am least sure**: the points to look at for real. Hiding a doubt here is the one way to make the review
  useless.
- **Out of scope**: what not to report, such as debt that was already there or another conversation's work in the
  tree.
- **How to see the work**: the commits (`git show`, a range), or `git status` and `git diff` when it is not committed;
  from a worktree, with the worktree's absolute folder and its branch, since work not committed is only there.
- **Choices on which I ask an opinion**: the least certain of the choices made, by the person or by Claude, each with
  its reason.
- For a plan: the plan's path, not a copy of it; the files it will touch; the invariants at risk; the decisions
  already taken with the person, with their date. No question for the person stays in a plan's request: it is decided
  before the round.

**The prompt** is the last section, `## Prompt to paste`: one `text` block whose last line is `(zordon-cc, review
R-<n>)`, with the booked number. The person pastes it to the reviewer as it is, so it holds what the reviewer needs to
start and points to the request for the rest:
- the request's path and ID, and how to see the work;
- the files the reviewer may write: only the feedback for `code` and `consult`; the plan and the feedback for `plan`.
  Say it every time: a reviewer working in the repository can write anywhere;
- the form of the answer (section 4);
- that the verdict is written in the language of the request: the reviewer does not get the rule that gives Claude its
  language;
- for a plan: correct the plan in its file, ask the person before writing only the choices that "Who decides" leaves to
  them, which the prompt names since the reviewer does not get that rule, and list each change in the feedback under
  `## Changes made to the plan`, one line per change, with where and why;
- for a consult: whether the reviewer discusses with the person first, or writes every doubt as a question, without a
  limit, to be settled later as in section 4.

Files are named in the prompt by their path from the top of the repository, as the reviewer sees them. **When the
printed paths are not under the top of the folder you work in** (`git rev-parse --show-toplevel`), as after booking
from a worktree, the request and the feedback are named by the absolute paths the command printed, exactly, and the
work is named apart: its commits, which every worktree of the repository can show, or, when it is not committed, the
worktree's absolute folder and branch. The example's prompt would then read "Read
/work/shop/reviews/request-R-42.md, ID R-42: a code review of the work in git show 4f2a9c1" and "write only
/work/shop/reviews/feedback-R-42.md". When the project has instructions for its reviewer, the prompt names their
file, since a Claude agent reads by itself only the ones for who builds, and their form of the answer wins.

Then run `method-check <request>`: it must answer `in order.`

## 3. Hand over the prompt

Show the prompt in chat, in a `text` block identical to the one in the request, and stop: the person pastes it to the
reviewer. Saying "the request is written" is not enough.

## 4. Read the feedback

The feedback opens with two lines:

```
Reply to: R-42
Outcome: FINDINGS
```

`Outcome:` is `APPROVED`, `FINDINGS` or `CANCELLED`. A finding is a heading `### <letter><number> — [HIGH|MEDIUM|LOW]
<title>`, for example `### A1 — [HIGH] The total ignores the discount`; findings that share a mechanism are grouped
under `## Batch A — <the mechanism>`. The rest of the text is in the language of the request.

- Read the feedback **of the booked number**, at the printed path, never the latest in the folder. When `Reply to:` is missing or names
  another ID, these are the findings of another round: stop and tell the person.
- `APPROVED`: nothing to apply, and the work goes on to its closing. `CANCELLED`: the round is over, for the reason
  written there.
- **Verify each finding on the real code** before applying it: the reviewer did not see the conversation, and can
  miss the target. A wrong finding is not carried out: it is marked so (section 5), and the final list says why.
- **For `Type: plan`, the plan has changed.** Compare `git diff <plan>` with `## Changes made to the plan`: when they
  do not tell the same story, stop and tell the person. Then run `method-check <plan>`, since the check after an edit
  does not see the reviewer's edits. A change that looks wrong is treated like a finding: explain it to the person,
  never undo it in silence.
- **The questions the reviewer leaves** follow "Who decides", like every other choice. Those it leaves to the person go
  to them, one at a time, with the reviewer's options and Claude's own position. Claude settles the rest and lists them
  at the end, one line each, with the reason. Each decision is written under its question, with its date and who took
  it. For a plan that section also records the decisions already taken with the person, and those are carried out.
- When the project's instructions ask the reviewer for a closing line or section and it is missing, tell the person:
  the person decides whether the round is enough, and Claude does not fill the gap by reviewing its own work.

## 5. Apply the findings

- **Batches, applied by one orchestration.** A batch is findings whose fixes go through the same functions. The test:
  "if the first is closed and then the second opened, does the second rewrite something just written?" If yes, they
  go together; the same file is not enough. The batches are applied in order of severity, one agent per batch and one
  at a time, each starting from the work of the one before: the agent gets the feedback's path and its batch, applies
  it, marks it and closes it, and the next starts only then. Before the next starts, the plan's `## Next step`, when
  the round belongs to a plan, is rewritten to say which batches are done, with their commits, and which are left, and
  committed: with the marks, it is how Zordon shows the person how far the round has got. When a fix breaks another
  batch's tests or brings a new defect, the orchestration stops and tells the person. What an agent writes for the
  person, such as the marks and the plan's next step, is in the language of the verdict.
- **Mark each finding** in the feedback, on a line of its own under its heading, before the next heading:

  ```
  > ✅ RESOLVED — 2026-12-03 — the total applies the discount before the tax — src/cart.js
  > ❌ REJECTED — 2026-12-03 — the discount is already applied by the order service
  ```

  One mark per finding, also inside a batch. Add lines, and never rewrite the reviewer's. A finding without a mark is
  still to do: the feedback is the one memory of the round that outlives the conversation.
- Once the verdict is read and its questions answered, end with one prompt that orchestrates every batch left, in a
  `text` block whose last line is `(zordon-cc, review R-<n>)`. It names the feedback, by the same path as the
  reviewer's prompt, and the batches in their order, and copies nothing else from the feedback.
- The version, the changelog, the commit and the closing of each batch: `/zordon-cc:close`, or the project's own
  closing skill; the commit as "Who commits" says.

## 6. Cancel a round

A round that will not take place is closed in its feedback: `Reply to: R-<n>`, `Outcome: CANCELLED`, and the reason
in one line. Both files stay, so that their number is never used again.
