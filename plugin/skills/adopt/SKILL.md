---
name: adopt
description: Adopts the method of Zordon in this project, or changes how Claude works in it (who reviews, who commits and the other choices of its manifest), only when the person asks. Three questions, then .claude/method.json, .claude/rules/plans.md and a block proposed for CLAUDE.md, keeping the choices the project has already made.
disable-model-invocation: true
---

# Adopt the method

Adopting the method gives the project the manifest `.claude/method.json`, the rule `.claude/rules/plans.md` and a short
block in `CLAUDE.md`. From then on the skills `/zordon-cc:plan`, `/zordon-cc:close` and `/zordon-cc:review` apply
here, the check after every edit looks at the plans the manifest names, and Zordon reads the plans' headers instead
of estimating.

**Only when asked.** This skill runs only when the person asks for it, by its name or with "Adopt the method" in
Zordon. It is the one skill of the method that works in a project without `.claude/method.json`: creating it is
its purpose. It writes only the files named here, and the person sees the whole diff before anything is committed.

1. Read what is there
2. Three questions
3. The manifest
4. The rule for plans
5. The block for CLAUDE.md
6. The plans already open
7. The end

## 1. Read what is there

Before asking anything, read:
- `.claude/method.json`, here or in the nearest folder above that has one: that manifest is the one that holds here, and
  the one to change, since a second one in this folder would hide it. `method-check --manifest` finds it and says where it
  is. When it answers `in order.`, the project has already adopted the method: show what the manifest holds and ask what to
  change, field by field, or only the six choices of section 3 when the person asked how Claude works here. When it lists
  errors, or says why it cannot be read, show that and fix it with the person, keeping every value that is not in error. A
  choice or a value it does not know may come from a newer
  Zordon, on another computer or of someone else on the project: ask before taking it out, and propose to update Zordon
  here instead.
- `CLAUDE.md`, `.claude/CLAUDE.md`, `CLAUDE.local.md` and `.claude/rules/`: how the project writes plans, closes work,
  reviews and commits today, who reviews, in which language commits are written, and who commits.
- `.claude/rules/zordon.md`: Zordon makes it, with the manifest and the rule for plans, in a project that had no rules of
  its own when it was added. It already says what section 5 proposes, so no block goes in `CLAUDE.md`. While that `CLAUDE.md`
  has lines that begin with "To write:" or "Da scrivere:", it is still to complete: do it here, from what the folder says of the
  project and from what the person answers.
- in a project made of several repositories, the instructions of each one inside, such as `app/CLAUDE.md`: they hold for its code,
  and where they say otherwise than the method they are a conflict like the others. They are read and never changed.
- `.claude/skills/`: the project's own skills for closing and for reviews.
- the folders where the plans live, and the first lines of a few of them.
- `method-check --places`: the files where Zordon reads the bugs and the proposals now; and, where the project keeps them in
  others, those: a list in a folder of its own, one for each app, a section of another document.

**Another plan system stays out.** When the project's plans already start with a `---` block whose first key is not
`format:` (for example `phase:`, `plan:` or `wave:`), or are kept by a tool that manages plans of its own, the method's
header cannot share their files. Stop, tell the person why, and adopt nothing. When they asked only for how Claude works
here, propose to write those choices in the project's `CLAUDE.md` instead: the starting ones give way to it.

**A folder that holds other projects stays out too.** A manifest in the person's home folder would hold for every project: stop,
tell the person, and propose to choose in each. A folder that is not a repository itself, with folders inside that are, each with
its `.git`, can be one project made of several repositories or a folder of projects: ask the person which. When they are
projects of their own, stop and propose to choose in each. When they are one, run `git init` here, leave those folders out of no
`.gitignore`, since Claude's search skips what git ignores, and go on: no plan, review or list is kept inside one of them, so
where one is called `docs` the plans go elsewhere, and the block of section 5 also says that the code is committed in its own
repositories, the plans here, and that nothing is added here with `git add -A`. Any other repository with others inside, as with
a submodule, is one project: go on.

**Conflicts are shown, never settled alone.** For each rule of the project that says otherwise than the method (another
form of commit message, statuses kept in a table, another review folder), show the two side by side and let the person
choose. The project's choices stay: a reviewer already named, the language of commits, who commits, the project's own
closing and review skills, which keep coming first. Those that section 3 has a place for are written in the manifest,
where every conversation gets them and Zordon shows them; the person confirms each one. Text that has nothing to do with the method is never touched, and
nothing is replaced in silence.

## 2. Three questions

One at a time, each with a proposal drawn from what was read:

1. **Where are the plans?** This gives `plans`: one or more patterns relative to the top of the project, with `/`
   between folders and `*` for any piece of a name (`plans/*.md`, `work/plan-*.md`). A `*` never crosses a `/`, and
   `**` is not allowed.
2. **Which areas does the work have, and which of them have a version of their own?** This gives `areas`: for each an
   `id` (lowercase letters, digits and `-`), a `name` shown on the page, and `"app": true` for an area with its own
   version and changelog. The ids are the ones commit scopes will use: when the project's commits already name parts of
   the project, the same names. When a map in the project decides the area of every file and a check refuses commits
   that do not match it, add `"areas_from_paths": true`.
3. **Is the work reviewed, and by whom?** This gives `reviews`:
   - `folder`: the folder of the requests and the feedback, the one the project already uses or a new one. The booking
     command never creates it, so a new folder is created now, with an empty `.gitkeep` so that git keeps it;
   - `from`: the first number in the method's form, `R-1`; in a folder that already holds reviews in another form, the
     number after the highest one there, so the old ones are left as they are;
   - `reviewer`: the id of who reviews, as the person names it, in lowercase letters, digits and `-`; `claude` for a
     Claude agent; `nobody` when the work is not reviewed: the folder is made all the same, for the day one is asked for.

## 3. The manifest

```json
{
  "method": 1,
  "plans": ["plans/*.md"],
  "reviews": { "folder": "reviews", "from": "R-1", "reviewer": "claude" },
  "areas": [
    { "id": "web", "name": "Web app", "app": true },
    { "id": "mobile", "name": "Mobile app", "app": true },
    { "id": "shared", "name": "Shared" }
  ]
}
```

The keys are `method` (always `1`), `plans`, `areas`, and `areas_from_paths`, `bugs`, `proposals`, `reviews` and `options`
when they apply; no other. Write the file at `.claude/method.json`, then run `method-check --manifest`: it must answer `in order.`, and under it list the choices below.

**`bugs` and `proposals`** say which files hold them, only where they are not `BUGS.md` and `PROPOSALS.md` at the top of the
project: one or more, each a path that ends in `.md`, with its `area` when it is of one alone, as in
`"bugs": [{ "file": "apps/web/BUGS.md", "area": "web" }, { "file": "docs/BUGS.md" }]`. When section 1 found them
elsewhere, show the person which files and ask whether Zordon is to read them there; when it did not, ask nothing.

A kind that is named has those files and no other: the usual one, if it goes on, is named with them. Zordon reads a list only
in the form of the skill `/zordon-cc:note`. One written in another way is shown to the person as it would become, and is
changed only when they say yes; what it does not say, such as why a proposal is worth building, is asked and never made up.
Before writing either key, tell the person that a Zordon older than 0.42.0 takes a manifest with it for a broken one: it is to
be updated first on every computer that works on this project.

**The choices on how Claude works here are six.** Who reviews is `reviews.reviewer`, the third question of section 2.
**`options`** holds the other five, each by its name and one of its values, as in `"options": { "commits": "asked" }`. A choice that nobody made is left out, and its starting value holds, the first of
each line; it is never written in as if someone had chosen it.
- `commits`, who commits: `alone`, Claude whenever the work needs it; `asked`, Claude only when the person says so.
- `commit-language`, the language of commit messages: `english`; `project`, the one of the earlier commits.
- `comments`, in the code: `explained`, what it does and why, for who is not an expert; `essential`, only the why.
- `old-data`: `real`, never lost when its shape changes; `test`, no code is written for it.
- `scale`: `personal`, one person and their data; `large`, many users and a lot of data.

Asked about these, Claude explains each one in plain words, with what it changes for the person, and asks one at a time.
Before writing `options`, tell the person that a Zordon older than 0.36.0 takes a manifest with that key for a broken
one: it is to be updated first on every computer that works on this project.

## 4. The rule for plans

Copy the model next to this skill, `${CLAUDE_SKILL_DIR}/plans.md`, to `.claude/rules/plans.md`, and put the manifest's
`plans` patterns in its `paths`, one per line, in double quotes. A pattern without `/`, for plans at the top of the
project, is written with a `/` in front (`"/PLAN-*.md"`): in a rule, a name without `/` matches in every folder. The
rule reaches Claude each time a plan is read or written. When the project's rules are written in another language,
translate its sentences and keep the fixed words as they are: keys, statuses, labels, marks and commands. When the
project already has a rule with that name, show both and merge them with the person.

## 5. The block for CLAUDE.md

The plugin gives the method to every session where the manifest is; the block is for whoever works in the repository
without the plugin, and it also carries the mark of the chains, which every restart needs, not only a plan's. Show it,
and write it only when the person says yes, where they say. It is written in the language of `CLAUDE.md`, with the
fixed words as they are; when `CLAUDE.md` already says one of these things in another way, that is a conflict of
section 1. For the manifest above:

```markdown
## The method of Zordon

- The plans are `plans/*.md`, each with the method's header (`/zordon-cc:plan`): the status of the plan and of its
  batches is written there and nowhere else, neither in the body nor in memories, which point to the plan.
- A batch is closed with `/zordon-cc:close`: the header, `## Next step`, `method-check --close`, then the commit.
- A commit message is `type(scope): text`, and the scope names all and only the areas touched, by their ids in
  `.claude/method.json`. A commit never touches two areas marked `"app": true`. The commit that closes a batch carries
  `Batch: <plan id>/<batch>` among its final lines.
- A restart prompt that is not about a plan ends with `(zordon-cc, chain <name>)`: the name, in lowercase with the
  date of the first restart at the end (`bugfix-20261201`), is chosen then and repeated identical.
- Reviews follow `/zordon-cc:review`, and their numbers are booked with `method-reserve`.
```

## 6. The plans already open

Ask whether to give the method's header to the plans still open. For each, propose the header with its batches read
from the body, and let the person confirm each status: old statuses are often wrong, and the header becomes their one
place. The old table of statuses, when there is one, moves to the bottom of the plan under a title that says it is no
longer updated, so nothing is lost. After each plan, run `method-check <plan>`. A plan left without a header stays
outside the method: it is not checked, and Zordon keeps estimating it. Closed plans can get a short header
(`format`, `id`, `title`, `area`, `status: done`, no batches), proposed together in one diff, or be left as they are.

## 7. The end

Show `git status` and the diff of everything written. The person reads it and commits, or says to commit, as "Who
commits" says. The commit message already follows the new form, for example `docs(shared): adopt the method of
Zordon`, with the area that holds the project's common files. The choices just written hold in this conversation too,
from this commit on; the other ones open keep those they started with, and a worktree has them once they are committed
and in its branch. When the project has checks of its own that map
every file to an area, `.claude/method.json` and `.claude/rules/plans.md` need their entries there, in the same commit,
or the commit is refused. Nothing is pushed.
