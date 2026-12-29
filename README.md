# Zordon | Command Center

**See where all your Claude Code projects stand, what is waiting for you, and how to pick each one up again.**

You give Zordon your goals and their dates, and it puts the work of all your projects in order around them. It is two things that work together:

- **A page on your own computer**, the Command Center. It reads the conversations Claude Code saves on disk and turns them
  into tasks, project by project: what is in progress, where each task stopped, the prompt to resume it, and what matters
  most for the goals you set.
- **A plugin for Claude Code**, which brings the page with it. It turns Zordon on when you start a conversation, tells
  Claude your goals, and gives Claude rules on how to talk and work with you. When a job ends, Claude writes a card that
  says where it stands and what it needs from you, and the page shows it. In the projects that use them, it also keeps
  plans and reviews in order. See [What the plugin does](#what-the-plugin-does).

Zordon calls no model, needs no account, and has no packages to install.

![Today: the next milestone, what waits for you, the open tasks of each project and, on the right, the task chosen with its plan and the button that resumes it](public/zordon.png)

## Why I built it

With Claude Code I could suddenly build many things at once. Keeping hold of them was another matter:

- **Work got lost.** Months later I found a piece of a plan I had never built, and only because of a bug.
- **Every restart was by hand.** I asked Claude for a prompt, pasted it into a new conversation and read everything again. It
  covered one job, never the whole project.
- **Everything looked equally urgent.** A lot was under way, and nothing told me what came first, or what I was doing it for.
- **The endless list made me anxious.** Hiding the old work was no cure: I wanted to miss nothing, and still know where to look.

So I built Zordon around what was missing: where I want to get.

## Your goals lead the work

- You write where you want to get and by when, with the milestones on the way.
- Each task, in any project, can lead to one of them. The closer the date, the higher the task.
- The page opens on the next milestone: how much is done, and what is still missing.
- Claude knows your goals too. When new work starts it asks you which one it is for, and the task keeps the answer.

![The goals: each with its milestones, their dates, the tasks still to do and how many are done](public/zordon-goals.png)

## Install

You need [Claude Code](https://code.claude.com) 2.1.275 or later and [Node.js](https://nodejs.org) 24 or later. In a terminal:

```sh
claude plugin install zordon-cc --marketplace https://github.com/umbertocipri/zordon-cc.git
```

Then start a conversation: Zordon turns itself on, and Claude tells you the address of your page. The first time, the page asks
you a few things, such as the projects to follow and your first goal.

In the VS Code panel, with no terminal, type `/plugins`, add the address in that command under Marketplaces and install the
plugin. To use the page without the plugin, [start it from a clone](GUIDE.md#start).

It has been tried on macOS. It is written for Windows and Linux too, where [nobody has tried it yet](GUIDE.md#macos-and-other-systems).

## What you see

**Today**, in the picture above: the next milestone and what is left to reach it, what waits for you across all your
projects, and how much of your Claude and Codex plan limits you have used.

**Each project**: what is in progress, what waits for you, and your notes, bugs and proposals. A task opens beside, with its
plan, its conversations and one button that resumes it in VS Code, or copies the prompt.

![The page of a project, in the dark look: the tasks in progress, what waits for you, and the notes, the bugs and the proposals still to start](public/zordon-project.png)

Nothing is hidden or closed because time passes, and Zordon keeps a summary of the conversations Claude Code deletes after 30
days. The page speaks English and Italian, and has a light look and a dark one.

## What the plugin does

- **Turns Zordon on** when a conversation starts, and tells you and Claude where things stand.
- **Gives Claude common rules**: how it talks with you, how it makes proposals, how it runs the work. You choose the main ones in
  Settings, and what you say in the conversation wins.
- **Has each job end with a card**: where it stands, what it waits for, which goal it is for. The page shows it.
- **Tells you when a task waits for you**, with a notification, if you turn them on and the page is open.
- **Keeps bugs, proposals, plans and reviews in one form**, and checks them as Claude writes them. Plans divided into batches and
  reviews are for the projects that use the method: Zordon sets it up in a new project you add, and in one with rules of
  its own you ask for it with `/zordon-cc:adopt`.

## Your data

- What Zordon saves stays on your computer, in `~/.zordon`. Nobody else receives it, whoever makes Zordon included.
- There is **one network request**, to Anthropic, to read your Claude plan limits. It uses the login Claude Code saved on your
  computer, and you can turn it off in Settings.
- When you add a project, Zordon creates [the files it is missing](GUIDE.md#what-zordon-creates-in-a-project) and changes none that
  is there. After that it writes in a project only when you click on that very thing. It never pushes.
- On a computer with more accounts, the others can open the page while Zordon is on.

The whole story is in [Your data](GUIDE.md#your-data).

## Update and remove

```sh
claude plugin marketplace update zordon-cc
claude plugin update zordon-cc@zordon-cc
```

To remove it, turn Zordon off in Settings, then run `claude plugin uninstall zordon-cc@zordon-cc`. Your data stays in `~/.zordon`
until you delete that folder. [All the steps](GUIDE.md#version-changes-turning-it-off).

## Something wrong?

Open an issue at <https://github.com/umbertocipri/zordon-cc/issues>. Say which system you are on, the version
(`claude plugin list` shows it), what you clicked and what you saw. Issues are public: leave out prompts and pictures of
work you want to keep private.

## More

- [The guide](GUIDE.md): every part of the page and of the plugin, in detail.
- [The changelog](CHANGELOG.md): what changes in each version.

## License

Licensed under either of

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE) or <https://www.apache.org/licenses/LICENSE-2.0>)
- MIT license ([LICENSE-MIT](LICENSE-MIT) or <https://opensource.org/licenses/MIT>)

at your option.

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in the work by you, as
defined in the Apache-2.0 license, shall be dual licensed as above, without any additional terms or conditions.

The font in `public/fonts/`, Geologica, is not covered by the licenses above: it is under the SIL Open Font License 1.1,
whose text is beside it ([geologica-OFL.txt](public/fonts/geologica-OFL.txt)).
