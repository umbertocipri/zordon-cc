# Changelog

What changes in Zordon, newest first. One number covers the whole app, the server, the page and the Claude Code
plugin, and it lives in `plugin/.claude-plugin/plugin.json`. The middle number rises for something new you can use,
the last one for a fix or a change nobody sees.

## [0.49.0] - 2026-12-30

### Added

- **"Complete with Claude"**, under each project you add and in its settings, for as long as its `CLAUDE.md` has parts to write:
  it opens a conversation that reads the project, writes the file and asks you only what it does not find. Without VS Code the
  button copies the prompt. It works without the plugin too.

## [0.48.1] - 2026-12-30

### Fixed

- The `CLAUDE.md` that Zordon makes in a new project no longer stays with parts to write. Until it is complete, every
  conversation there tells Claude so: after what you ask, it writes what the folder already says and asks you the rest, one
  question at a time. A question you leave open stays written in the file, and the next conversation takes it up. Projects already
  prepared get it too.
- In a project made of several repositories, the instructions a repository inside already has are read. Where they say otherwise
  than Zordon's, Claude shows you the two and asks which holds, and never changes them. `/zordon-cc:adopt` does the same.

## [0.48.0] - 2026-12-29

### Added

- When a folder has more than four repositories inside, the question whether they are one project names three and says how many
  more there are: press that number to see the others before you answer. The row that tells a no does the same.

## [0.47.0] - 2026-12-29

### Added

- **A no can be changed.** When you said that the repositories inside a folder are different projects, the settings of that project
  say so, and "Change your answer" asks again. Before, the only way was to stop following the folder and add it again.

## [0.46.2] - 2026-12-29

### Fixed

- In a project made of several repositories, the closing skill says how a batch is closed when its code is in a repository inside
  the folder: first the commit of the code there, then the one of the plan in the folder. Git refused the single commit it asked
  for.

## [0.46.1] - 2026-12-29

### Fixed

- Saying that the repositories inside a folder are one project never writes in one of them. Where one has the name of a place
  Zordon would use, as `docs`, it stops, says which, and `/zordon-cc:adopt` chooses another place with you.
- The answer holds for the question you saw. If a repository came inside meanwhile, or the folder is gone, Zordon says so and
  asks again, and it says that the project is ready only when it is.
- The repositories of a project are counted also where the folder outside ignores them. In a project you never said is made of
  several, a repository inside is one file to save, as before 0.46.0.

## [0.46.0] - 2026-12-29

### Added

- **A project made of several repositories is one project, if you say so.** When you follow a folder with repositories inside, as
  an app with its site and its server, Zordon asks whether they are one project. With a yes it prepares the folder whole, with
  plans and reviews in common, and writes nothing in the repositories inside. Before, it took them for different projects by
  itself, and gave the folder only the files for bugs and proposals. A folder you already follow gets the question too.
- `/zordon-cc:adopt` asks the same thing, where it stopped.

### Changed

- The files to save and the commits to push of the repositories inside a project are counted with its own. Before, each of those
  repositories was one file to save, whatever was in it.

## [0.45.9] - 2026-12-29

### Changed

- **The README says why Zordon was built, and how your goals lead the work**, right after its first picture.

## [0.45.8] - 2026-12-29

### Changed

- The picture of the page of a project, in the README, shows the dark look.

## [0.45.7] - 2026-12-29

### Changed

- **A README you read in a few minutes.** It says what Zordon is, how to install it, what you see, what the plugin does and what
  happens to your data. Every detail is in a guide of its own, `GUIDE.md`.
- **Two more pictures**, the page of a project and the goals, beside the one of Today.

### Removed

- From the guide, two notes for whoever updated from a version before the first public one.

## [0.45.6] - 2026-12-29

### Changed

- **The README says from its first lines that Zordon is a page and a plugin for Claude Code**, what each one does, and that
  one command installs both.

## [0.45.5] - 2026-12-29

The first public version. The numbers before it are those of the weeks in which Zordon was built and used in private.

### Added

- **A page on your own computer** that says where all your Claude Code projects stand: what is in progress, what waits
  for you, where each task stopped, and the prompt to pick it up again. It reads the conversations Claude Code saves on
  disk and the plans of your projects, calls no model and needs no account.
- **Goals and milestones with their dates**, which put the tasks in order. Nothing is closed or hidden because time
  passes.
- **The page of a project**, with its plans and their batches, and its notes, bugs and proposals. Zordon writes in a
  project's files only when you click on that very thing, and commits nothing without a click of its own.
- **A plugin for Claude Code** that turns Zordon on by itself, tells Claude your goals at the start of a conversation, and
  has it end its work with a card that says where things are and what it needs from you.
- **A method for the projects that want it**: plans divided into batches, reviews and commit messages with one form, and
  the checks that keep it. A project you add gets the files it is missing, and those it has stay as they are.
- **A notification** when a task waits for you, and how much you have used of your Claude and Codex plan limits.
- **English and Italian**, a light look and a dark one.

Tried on macOS only. It is written for Windows and Linux too, where nobody has tried it yet.
