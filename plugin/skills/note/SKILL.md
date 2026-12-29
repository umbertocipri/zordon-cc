---
name: note
description: How a bug or proposal is written and numbered, in BUGS.md, PROPOSALS.md or the project's own file. Load it before an edit.
---

# Note a bug or a proposal

`BUGS.md` holds what is broken; `PROPOSALS.md`, what could be built and has no plan yet. Zordon's page shows what is in
them: an entry out of form is one the person does not see. The titles of the sections, the statuses, the severities and the
labels in bold stay in English, in every language; the rest is in the language of Claude's replies.

**Which files.** `method-check --places` says them: `BUGS.md` and `PROPOSALS.md` in the project's folder, or the ones the
project names, which can be more than one of a kind, as one for each app. Here `BUGS.md` and `PROPOSALS.md` stand for them all.
With more than one, an entry goes in the file of the part it is about, which the area in brackets tells; when none is of that
part, or two could be, ask the person.

**Where it holds.** In every project that has these files in this form, with or without `.claude/method.json`: Zordon makes
them when the person adds the project. A file with the same name and another form is the project's own, and keeps its form,
unless the person asks to bring it to this one. A project without them keeps its bugs elsewhere, or tells them to the person in
chat: Claude makes by itself only a file the project already names, with the two sections of its kind.

1. The number
2. A new bug
3. A bug that moves on
4. A new proposal
5. The check

## 1. The number

```
method-check --next BUGS.md
method-check --next PROPOSALS.md
```

It prints the number of the next entry, such as `B12` or `P8`, and is run right before writing it. A number is never used
twice in the project: the bugs are one series, in however many files they are, and so are the proposals. The highest one in `PROPOSALS.md` is not enough to know the next, since a proposal leaves the file once it is built:
the command knows the numbers in the file, those in git's past, and those given from Zordon's page. One written and taken
away before any commit, or in a project without git, leaves no trace: when that may have happened, ask the person. When the
command says it cannot tell, do what it says, and do not guess.

Where the other proposals are written `### 7. A title`, the new one is `### 8. A title`.

## 2. A new bug

A bug is written as soon as it is found, even a small one, before looking for its cause. First read the open ones: one
already there gets what is new in its entry, and no second number.

It goes in two places: a row at the end of the table under `## Open`, and an entry at the end of the file. A register with
two bugs, one of them closed:

```markdown
# Bugs

## Open

| # | what | found | status |
|---|---|---|---|
| B2 | The menu closes by itself | 2026-12-05 | **TO INVESTIGATE**, LOW presumed |

## Closed

| # | what | found | status |
|---|---|---|---|
| B1 | The total leaves out the discount | 2026-12-01 | **DONE** (1.4.0), HIGH |

## B1 — The total leaves out the discount — **DONE** (1.4.0), HIGH

**Found on** 2026-12-01

**What I saw.** With a discount of 10% on 50.00, the cart still says 50.00.

**Where.** On the cart's page, trying the discounts; `src/cart/total.js`.

**Pre-existing:** no, since 1.3.0.

**Cause.** The total was read before the discount was applied.

**Fix.** The total is computed from the lines each time. One function, half an hour.

## B2 — The menu closes by itself — **TO INVESTIGATE**, LOW presumed

**Found on** 2026-12-05

**What I saw.** The menu closes while the pointer is still on it, about one time in ten.

**Where.** On the first page, with the window at half width; the file is still to be found.

**Pre-existing:** not measured.
```

- **What I saw** is copied, not summed up: the message, the number, the words on the screen. No cause and no fix yet.
- **Where** says what one was doing and in which file, and whether the bug was seen or only deduced from the code.
- **Pre-existing** says whether it was there before the work in progress: yes, no, or not measured.
- **The severity** answers one question: if it stays, what does the person lose? `HIGH`, `MEDIUM` or `LOW`, with `presumed`
  until someone has confirmed it. A bug the person wrote on Zordon's page has none: whoever investigates it gives it one.
- The row and the title of the entry say the same title and the same status. In a cell a `|` is written `\|`.

## 3. A bug that moves on

| status | when | what is written |
|---|---|---|
| `TO INVESTIGATE` | nobody knows the cause | the entry above |
| `OPEN` | the cause is known | the cause, the fix and what it costs; the severity, without `presumed` |
| `IN PROGRESS` | someone is fixing it | nothing more |
| `DONE` | the fix is in | the version it came out with, or the day: `**DONE** (1.4.0), LOW` |
| `NOT A BUG` | it was meant to be so, or was a mistake | why, so that nobody investigates it again |

The status changes in the row and in the title of the entry, and the day in `**Found on**` is the one of the row. When a bug
becomes `DONE` or `NOT A BUG`, its row moves to the table under `## Closed` in the same edit that changes its status, and is
taken away from the first; the entry stays where it is. A bug is never deleted: code, plans and commits can name it.

## 4. A new proposal

It goes at the end of `## To build`, or of `## To verify` when it is something to check first:

````markdown
# Proposals

## To build

### P8 — A page with the prices
**What:** a page that lists the products with their prices, from the same data as the shop.

**Why:** the person asked for it on 2026-12-05: customers write to ask for the prices.

**To clarify:** whether the prices include the shipping.

**Next step:**

```text
New work: the page with the prices, from proposal P8 of PROPOSALS.md.
First: ask the person what is under "To clarify".
Read: P8; src/shop/products.js.
Where: main.
Don't touch: the cart.
(zordon-cc, chain prices-page-20261205)
```

## To verify
````

- `**What:**` and `**Why:**` are always there, and the why says who asked for it or what showed the need. `**Notes:**`,
  `**Known limits:**` and `**To clarify:**` only when they have something to say.
- `**Next step:**`, alone on its line, holds the prompt that starts the work, when there is one, in a `text` block of at most
  1,000 characters. Its last line is the mark of a chain, whose name ends with the day it is written.
- A heading inside an entry has four `#` or more. With fewer it ends the entry, and Zordon loses those below.
- A proposal the person wrote on Zordon's page says only its title: whoever discusses it writes the why.
- Once it is built, a proposal is taken out of the file, in the commit that builds it (`/zordon-cc:close`).

## 5. The check

Every `Write` and `Edit` of these files is checked at once. The edit is saved in any case, and the check stops nothing: it
says what is wrong in the entries the edit touched, with the line and what to change. Which of it comes from this edit, only
who made it knows.
- **What comes from this edit** is put right at once. In the middle of a change made in two steps, such as an entry whose row
  is still to write, finish the change.
- **What was there before**, as an old entry with no `**Why:**`, stays as it is, and the person is told. Never make up what is
  missing: a reason nobody gave reads like a true one. The person says what to write, or that it stays so.
- **What is said with an "if"** is a line that may be an entry in the wrong place, or something else. Where the "if" is not the
  case, as in an example, leave the line.
- **What is only counted** was out of form before, in entries this edit did not touch. It is not this work.

When the work on a file is over, and after an edit made in another way, such as with a command, run `method-check` on it, as in
`method-check BUGS.md`. It must answer `in order.`, but for what was there before: a change left
in the middle is found there, and nowhere else.

A hidden line such as `<!-- zordon-cc: note a1b2c3d4 -->` ties an entry to the note it was born from on Zordon's page: it
stays where it is.
