# AGENTS.md: how a review is done in this project

Claude Code writes the code and the plans of this project, by `CLAUDE.md` and the rules in `.claude/rules/`. This
file is for who is asked to review them: read `CLAUDE.md` too, which says what must not break. For any other work,
follow `CLAUDE.md` and `.claude/rules/zordon.md`, and leave the rest of this file aside.

## The round

1. Read the request the prompt names, `tasks/review/request-R-<n>.md`: what was asked, the files touched, the points
   the author is least sure of, what is out of scope and the choices on which an opinion is asked.
2. Write the outcome, in the language of the request, in `tasks/review/feedback-R-<n>.md`, and nothing else: no code,
   no test, no commit. Only in a review of a plan (`Type: plan`), correct the plan too, inside its own file.
3. Each piece of work is reviewed once: write each finding so that it can be carried out as it is.

## The feedback

It opens with two lines, `Reply to: R-<n>` and `Outcome:`, which is `APPROVED`, `FINDINGS` or `CANCELLED`. With nothing
to report, `APPROVED` is written all the same: an empty file reads as a review that never ran.

- The findings are grouped in batches: those whose fix goes through the same mechanism, not those in the same file.
  Batches and findings go by severity.
- Each finding has a heading, `### A1 — [HIGH] <title>`, and says the file and the line, what is wrong, and why it is a
  concrete problem: the input or the state that makes it fail.
- Each finding looks for the real cause, not the symptom: which mechanism produces the problem, what else that breaks,
  and the cure there. A fix in the reviewed work that only hides a problem is a finding too. A cause that could not be
  reached is said.
- A fact that can be checked is a finding. A choice with more than one good answer goes under `## To decide`, with the
  options, their pros and cons and a recommendation; with none, write `none` there.
- What could not be tried is said.

## What to look at, every time

1. **It works**: edge cases, missing or empty data, errors, what fails without saying so.
2. **It breaks nothing else**: who else reads what was changed.
3. **Security**: what comes from outside, what is written and where, private data.
4. **Scale**: whether it holds with much more data than today.
5. **Simplicity**: whether it is the smallest change that solves the problem, and easy to read and to change.

The feedback names the five, each with its findings or `ok`: one left out reads as forgotten.
