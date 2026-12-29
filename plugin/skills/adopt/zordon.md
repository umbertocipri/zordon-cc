# How this project is kept

Zordon made this file, with the ones it names, when the project was added. They are the project's own: change them as
the project needs.

- **Bugs** are in `BUGS.md`, and **proposals**, the ideas with no plan yet, in `PROPOSALS.md`, unless `.claude/method.json` names other
  files for them: `method-check --places` says which. A bug is noted there as soon as it is found, even a small one, before looking for its
  cause, in the form the file's header gives (`/zordon-cc:note`); before looking into a reported problem, that file is read first.
  A proposal is written in the form its header gives too, and leaves the file once it is built.
- **Plans** are `docs/plan-<name>.md`, each with the method's header (`/zordon-cc:plan`): the status of the plan and of
  its batches is written there and nowhere else, neither in the body nor in memories, which point to the plan.
- **A batch** is closed with `/zordon-cc:close`: the header, `## Next step`, `method-check --close`, then the commit.
- **A commit message** is `type(scope): text`, and the scope names the areas touched, by their ids in
  `.claude/method.json`. The commit that closes a batch carries `Batch: <plan id>/<batch>` among its final lines.
- **The version** is the number of the first entry of `CHANGELOG.md`; where the project keeps it in a file of its own
  too, such as `package.json`, the two are equal. A commit that changes what the project does raises it and writes its
  entry, in the same commit; one that changes only documents raises nothing.
- **How Claude works here**, such as who reviews the work and who commits, is chosen in `.claude/method.json`: Zordon
  shows it in Settings, and `/zordon-cc:adopt` changes it.
- **Reviews** follow `/zordon-cc:review`, in `tasks/review/`, and their numbers are booked with `method-reserve`.
  `AGENTS.md` says how the reviewer works.
- **Words**: `docs/glossary.md` gives each term of the project one meaning. A new term enters there before it is used,
  and the chat, the documents and the product use the same one.
- A next-step prompt that is not about a plan ends with `(zordon-cc, chain <name>-<YYYYMMDD>)`: the name and the date of
  the first one are chosen then and repeated identical.
- The files Zordon made that git does not know yet go in the project's first commit.
