# Changelog

What changes in Zordon, newest first. One number covers the whole app, the server, the page and the Claude Code
plugin, and it lives in `plugin/.claude-plugin/plugin.json`. The middle number rises for something new you can use,
the last one for a fix or a change nobody sees.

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
