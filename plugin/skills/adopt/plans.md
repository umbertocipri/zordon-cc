---
paths:
  - "plans/*.md"
---

# Plans

The files these paths name are plans of the method of Zordon, declared in `.claude/method.json`.

- A plan starts with a header between `---` lines whose first key is `format: 1`: the one place of every status.
- The plan is `open`, `done` or `dropped`; a batch is `todo`, `doing`, `done` with its `date`, or `dropped` with its `reason`.
- `## Next step`, the first section after the title, holds the next-step prompt, ending with `(zordon-cc, step <plan id>/<batch>)`, or with `(zordon-cc, review R-<n>)` while the findings of a review are applied.
- The body holds no table of statuses, no "done" next to a batch and no secret: plans end up in commits.
- How a plan is written: `/zordon-cc:plan`. How a batch is closed: `/zordon-cc:close`.
