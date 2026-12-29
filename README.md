# Zordon | Command Center

**See where all your Claude Code projects stand, what is waiting for you, and how to pick each one up again.**

Zordon is a page on your own computer, the Command Center. It reads the conversations Claude Code saves on disk and turns
them into tasks, project by project: what is in progress, where each task stopped, the prompt to resume it, and what
matters most for the goals you set.

It calls no model and needs no account: everything comes from the saved conversations, the plan files of your
projects, git and what you decide on the page. It runs on Node.js alone, with no packages to install.

## What it does

![Zordon: on the left the projects and the plan limits, in the centre Today, on the right the task chosen, with its restart prompt](public/zordon.png)

The page is one window in three parts: on the left the pages, your projects and how much you have used of your Claude and
Codex [plan limits](#plan-limits), always in sight; in the centre the page you are on; on the right what you have chosen
in it, with the one button that takes it forward. It has a light look and a dark one, or follows your computer.

- **Today**: the next milestone of your goals and what is left to reach it, what is waiting for you across all your
  projects, the hours at which you work and the tasks finished each week.
- **Tasks**, for each project you follow: built from the project's plan files if it has them, otherwise from the chains
  of conversations. Each task shows its last conversations and the prompt to resume it, and you can give it a
  status, a priority, a due date, a goal, an area and notes. You can also add tasks by hand. A plan with
  the header of [the method](#the-plugin) keeps all of this when its file or its title changes name, and says what it
  needs from you when one of its batches waits. It shows its batches under the parts the plan is divided in, and a plan you left on
  another branch stays in sight, with where it is.
- **The page of a project**: its name and the goals it leads to, each with its date, then what is under way, what waits
  for you, and your notes, bugs and proposals. You choose the goals from your own ones, and the project's tasks stay as
  they are. A bug or a proposal you type there is written at once in the project's own file, with its number, or, where the
  project keeps more than one, in the one you click ([what Zordon writes](#what-zordon-writes-in-a-project)).
- **Goals**, with milestones and due dates. The order of the tasks weighs priority, status and due date together. A
  task without a due date of its own takes its goal's, and climbs as that date comes closer; a goal without a date
  lifts its tasks only a little, less than a high priority does.
- **Reviews waiting**: when a conversation ends with a prompt for a reviewer that names an answer file, the review shows
  until that file has an answer.
- **A notification** when a task waits for you: Claude stopped, asks for a permission or ended with a restart prompt,
  and you have not answered after 2 minutes ([Notifications](#notifications)).
- **A brief** at the start of every Claude Code session in a project you follow: the next milestone, the tasks waiting
  for you and those in progress, the reviews waiting, the limits. Claude receives your live goals, so that it can ask
  which one a piece of work is for.
- **Nothing is closed because time passes.** A task left without conversations for some days is marked "Stalled"
  and joins what waits for you: you choose what to do with it.
- **Nothing is lost when Claude Code cleans up.** Claude Code deletes a conversation 30 days after its last change;
  Zordon keeps a summary of each one, so the tasks and their resume prompts stay.

The page speaks English and Italian.

## What you need

- [Node.js](https://nodejs.org) 24 or later.
- [Claude Code](https://code.claude.com), in the terminal or in VS Code: Zordon reads the conversations it keeps
  in `~/.claude/projects`.
- Optional: git, to show the changes not yet committed or pushed in each project.
- Optional: VS Code with the Claude Code extension, for the buttons that resume a task in VS Code. On Windows and Linux
  they have not been tried yet: see [macOS and other systems](#macos-and-other-systems).

## Start

There are two ways, and one is enough.

**With Claude Code.** Install the [plugin](#the-plugin), which brings the whole of Zordon with it:

```sh
claude plugin install zordon-cc --marketplace https://github.com/umbertocipri/zordon-cc.git
```

In the VS Code panel, without a terminal: see [Install](#install).

Then start a conversation: Zordon turns itself on, and the first time Claude tells you the address of the page.

**From a clone**, with or without the plugin:

```sh
git clone https://github.com/umbertocipri/zordon-cc.git
cd zordon-cc
node server.mjs
```

Then open <http://localhost:4747>. Started this way, Zordon runs until you close that window. On macOS you can
double-click `start.command` instead: it turns Zordon on with no window of its own, opens the page and can be closed.

The first time, the page asks five things, one at a time: your name, with the language and the look; the projects to
follow; whether you want the notifications; what Zordon may do by itself; and your first goal, with its date if it has
one. You can go past each of them. With [the plugin](#the-plugin), Claude calls you by that name at the start of every
message; without a name it does not. Everything can be changed later in Settings, and the goals on their own page. What
you choose and what Zordon keeps are in [a folder of their own](#your-data), `.zordon` in your home folder, which the
first start makes.

### On and off

Where the plugin is on, Zordon turns itself on when a conversation starts, resumes, is cleared or is forked, if it is
not on already. When it is older than the Zordon on the disk, as after an update, the new one takes its place: the old
one first finishes what it is saving. In a terminal your first message waits for this, usually less than a second. It
does nothing in Claude Code on the web, nor on a build machine (where `CI` is set).

Zordon stays on when you close the page, the conversation or VS Code. To turn it off, use "Turn off Zordon" at the bottom
of Settings. It turns on again at the next conversation, unless you switch off "Zordon turns itself on", on the same
page. While it is on it keeps the history of your conversations up to date by itself, also with no page open. Only one Zordon works on your data: a second one says where the first is, and stops.

When Zordon cannot turn on, Claude tells you why in its first answer, and in a terminal you see it at once. If you do not
want it to try, ask Claude to stop it, or write `"autoStart": false` in `config.json` yourself, in the folder of your
data; make the folder and the file if they are not there. What a Zordon with no window says while it runs is in
`server.log`, in the same folder.

### The port

Zordon answers on port 4747. To use another one, set `port` in `config.json` in the folder of your data: Zordon moves
there at the next conversation, or when you start it again. Before the first start, make the folder and the file
yourself, with `{ "port": 4800 }` in it. On macOS and Linux make the folder with `mkdir -m 700 ~/.zordon`, so that the
other accounts of the computer cannot read it: Zordon leaves the permissions of a folder it finds as they are. Then open
the page at the port you chose, here <http://localhost:4800>. With a `port` that is not a whole number from 1 to 65535
Zordon does not start, and says so.

## The brief at the start of a session

The plugin brings it, with Zordon on or off, at every start: a new session, a resumed one, after `/clear` and after a
compaction, so that Claude has your goals again once a long conversation is compacted.

If you added the brief to `~/.claude/settings.json` by hand for an earlier version, a hook that runs `server.mjs
--brief`, remove it where the plugin is on, or you get two.

The brief says something only in the projects you follow, in two parts:

- **For you**, a message: the next milestone, the tasks waiting for you, those in progress, the reviews waiting, the
  limits. The VS Code panel does not show it.
- **For Claude**, your live goals and milestones, the one due soonest first, each with its id and its own due date when
  it has one: a milestone without a date comes where its goal's date puts it. Claude asks which
  of them a new piece of work is for, and names the one you choose in its handoff card. A goal reached or dropped is not
  listed. The list stays within 3,000 characters: when they do not all fit, it keeps those due soonest, each milestone
  under its goal, and says how many it left out. When the project leads to some of your goals, one more line names them,
  so that Claude offers their milestones first, and those goals are kept before the others.

To see it by hand, from the folder of a followed project: `echo '{}' | node /path/to/zordon-cc/server.mjs --brief`.

## Notifications

Turn them on in Settings: the browser asks for its permission, then shows a first one. From then on, when Claude stops
in a project you follow and after 2 minutes you have neither answered nor resumed the work, a notification says which
task it is and what it waits for: your answer to a handoff card, a restart prompt that is ready, also one that starts
other work, a permission, a question, a plan to approve, an error. A click opens the task. A wait that goes on is told
once, and again only if its words change.
An answer shows nothing when its task is paused, when Claude only stops until its own work under way ends, or when its
task is done, unless it leaves a prompt for other work that you have not used.

They need the [plugin](#the-plugin) on in the project, since it is the plugin that tells Zordon when Claude stops, and
the page open, even in a hidden tab. With more than one tab open, one alone notifies. They work through the browser, on
any system; so far they have been tried in Chrome and Safari, on macOS. The computer has to let the browser show them:
if none appears, look for the browser in its notification settings. There you can also choose, on macOS, the style that
stays on the screen instead of disappearing after a few seconds. If they stop coming after hours with the page in the
background, the browser may have put its tab to sleep to save memory: pin Zordon's tab, or leave it out of the browser's
memory saver. If you also use Claude Code's own notifications, you get two for the same wait.

## Plan limits

The left column, on every page, and the brief show how much you have used of the 5-hour and 7-day limits. Codex's are
read from the conversation files Codex keeps on your computer (`~/.codex/sessions`, or `sessions` under `CODEX_HOME` when
it is set), with no network.

Claude Code saves its limits nowhere, so Zordon asks Anthropic for Claude's, with the login Claude Code saved on your
computer: in the Keychain on macOS, where the Mac may ask you once to allow it, and in `~/.claude/.credentials.json`
elsewhere. It asks only while the page is open, once the first questions are answered, and at most once every 5 minutes.
The login goes only to Anthropic, and Zordon never saves, logs or renews it: when it expires, the last reading stays, with
its time, until Claude Code renews the login in its next conversation. The brief never asks: it shows the last reading
saved.
"Claude’s limits" in Settings, on from the start, turns this off, and so does the last of the first questions. The
address Zordon asks is internal to Anthropic and can change; the left column then says why there are no figures, and
everything else works the same. Without Codex, or with Claude's reading off, that part does not appear.

## The plugin

`plugin/` is a Claude Code plugin for the projects you work on with Claude. The page works without it, and what the
plugin gives Claude works with Zordon off.

What it does, in every project where it is on:

- **Zordon on** when a conversation starts, at the version on the disk ([On and off](#on-and-off)), and
  [the brief](#the-brief-at-the-start-of-a-session).
- **Common rules at the start of every session**, and again after a resume, a `/clear`, a fork or a compaction: how
  Claude talks with you (whole sentences, one question at a time, how it proposes and how it reads a request) and how
  the work is run (plans, tests, bugs, parallel sessions, nothing published without asking, and the handoff card
  that ends a job). They arrive as two separate texts, each under the 10,000 characters that Claude Code passes whole.
  Some rules have options. Those about you are in Settings, under "How Claude talks to you": the language, how long the
  answers are, which technical words it explains, whether it calls you by name, where it asks you questions and who
  decides. What you choose there gives way only to what you say in the conversation. Those about a project are its own:
  who reviews the work, who commits and in which language, the comments in the code, whether the data already saved must
  be kept, and who will use what you build. They are in its `.claude/method.json`: you change them in Settings, in the
  panel of the project, under "How Claude works here", or Claude does when you ask. In a project without the method, the
  first choice brings the method there too: start it with the request that panel copies, or with `/zordon-cc:adopt`. What nobody chose gives way to
  whatever you or the project have already said, in the conversation, in `CLAUDE.md` or in Claude's memories.
- **Your own rules, in every project**: what you want from Claude everywhere goes in `~/.claude/CLAUDE.md`, a file Claude Code
  reads at the start of every conversation. In Settings, under "How Claude talks to you", you see the ones you have and copy a message that adds
  one. When you correct Claude on something that holds in all your projects, it proposes the words, and writes them there only if you say yes.
  Zordon only reads that file.
- **One language for what Claude writes for you**: its answers, the plans, the bugs, the proposals, the handoff cards and
  the prompts that start the next conversation. It is the language of Zordon's page, unless you choose another. Claude
  Code names a conversation from its first message, so a prompt in your language gives it a name in your language too.
  Zordon shows the title of the conversation's last handoff card in place of that name, when it has one.
- **The check of the handoff card**, each time Claude ends an answer. An answer without a card costs one start of
  Node and nothing else. A card with an error of form, such as a date that is not a day of the calendar or a field
  written twice, sends Claude back once to write it again, never twice in a row. It checks the form only, not whether
  the goal or the date are the ones you decided. When a card is sent back, and when the check itself fails, Claude
  Code shows "stop hook problem · ctrl+o to see"; ctrl+o says which of the two.
- **The `lessons` skill**, engineering lessons learned from real failures, which Claude loads before writing a test or
  looking for the cause of a bug.
- **The check of the bugs and of the proposals**, after every `Write` and `Edit` of the files where the project keeps
  them. It stops nothing: it tells Claude what is wrong in the entries the edit touched, with the line and what to change, and
  asks when a line may be something else. What was out of form elsewhere is only counted. The skill `note` teaches the form,
  `method-check --places` says which files they are, and `method-check --next` gives the number of a new entry. No manifest is needed. A list in another form is left alone.
- **The method**, only in a project that has a `.claude/method.json`: plans with a header that holds every status,
  checked after every `Write` and `Edit` (a broken one is already saved, and Claude is told to fix it); the skills
  `plan`, `close` and `review`; the commands `method-check` and `method-reserve` on the PATH of Claude's Bash tool. A
  project gets the method when you add it to Zordon ([what it creates](#what-zordon-creates-in-a-project)). One that
  already has rules of its own gets it with `/zordon-cc:adopt`, which runs only when you ask and asks three questions;
  then it writes its files, `CLAUDE.md` only if you say yes, and shows you the whole diff before anything is committed.
  Without the manifest, plans, reviews and commits stay the way the project already does them.

It calls no model. It starts two programs: git, to read, when Claude asks for the number of a new proposal, and Zordon's
server. Before that it can make the folder of your data and `server.log` in it. It talks only to Zordon, on your own computer: when a
conversation starts, it asks who answers on Zordon's port, and asks a Zordon that is older, or whose files are gone, to
turn itself off; when an answer ends, when an error ends it and when Claude asks for a permission, it tells the server
which conversation stopped and when, and whether Claude still has work of its own under way; for a permission, also which
tool, which subagent and a fingerprint of the tool's input. It never sends a word of the conversation, and with Zordon
off nothing is sent. The page's [notifications](#notifications) come from these signals. They go to the port Zordon is on
at.

Its hooks run `node`, so Node.js must be on the PATH that Claude Code sees; for VS Code, the PATH it was started with.

### Install

It is tested with Claude Code 2.1.357, and this one-command install needs 2.1.275 or later. In a terminal, once per
machine:

```sh
claude plugin install zordon-cc --marketplace https://github.com/umbertocipri/zordon-cc.git
```

This adds the marketplace `zordon-cc` and turns the plugin on in every project. To turn it on in one project only,
run the command from that project's folder with `--scope local`. Inside a Claude Code session,
`/plugin marketplace add https://github.com/umbertocipri/zordon-cc.git` and then
`/plugin install zordon-cc@zordon-cc` do the same. The VS Code extension does not put `claude` on the PATH: there,
type `/plugins` in the Claude Code panel, add the address above under Marketplaces, then install the plugin and choose
where.

If you have cloned Zordon, you can add that folder instead:

```sh
claude plugin marketplace add /path/to/zordon-cc
claude plugin install zordon-cc@zordon-cc
```

Claude Code then reads the plugin from that folder at every session start, so a `git pull` there updates it. A Zordon
that is on keeps the page it started with: the new one comes with the next conversation in a project with the plugin,
when the Zordon that is on gives its place to the new one, or once you start it again.

### Update

Installed from GitHub, the plugin is a copy, which Claude Code replaces only when the version number changes. To update:

```sh
claude plugin marketplace update zordon-cc
claude plugin update zordon-cc@zordon-cc
```

The first command fetches the marketplace's new list, the second the new copy; it is used from the next session, or
after `/reload-plugins` in an open one. Both are needed: the second alone does not see a new version. The new
page comes with the next conversation, when the Zordon that is on gives its place to the new one. You can instead turn
on auto-update for the marketplace in `/plugin`, under Marketplaces; it is off by default. It works from the next
interactive session, not the one where you turn it on: in the minutes after the first message of that session, Claude
Code fetches a new version, and the new copy loads at the next start.

### Version, changes, turning it off

- The plugin, the server and the page share one version number, in `plugin/.claude-plugin/plugin.json`; `CHANGELOG.md`
  says what changed in each version.
- `claude plugin list` shows whether it is on. `claude plugin disable zordon-cc@zordon-cc` turns it off and
  `claude plugin uninstall zordon-cc@zordon-cc` removes it; add `--scope local` for an install in one project.
- To remove Zordon whole, in this order: in Settings, switch off "Zordon turns itself on" and turn it off, uninstall the
  plugin, remove what Claude Code downloaded with `claude plugin marketplace remove zordon-cc`, or the folder you cloned,
  and delete the folder of your data if you do not want to keep it. Uninstalling the plugin does not
  turn off a Zordon that is on, which goes on also once its files are gone: its page still opens, so turn it off there,
  in Settings. Or restart the computer, or end the process whose number is the `pid` in `running.json`, in the folder of
  your data.
- By hand, from the folder of a project with the method, `node /path/to/zordon-cc/plugin/bin/method-check <file>`
  checks a plan or a review request, and `node /path/to/zordon-cc/plugin/bin/method-check --commit <message file>`
  a commit message. Without `--commit` a commit message is not checked and passes in silence: the plain form checks
  only the files the manifest names, and the bugs and the proposals in `BUGS.md` or `PROPOSALS.md`, in the project's
  folder, or in the files the project names for them, which it checks with no manifest too. `--places` prints which files
  they are, or what is wrong with a manifest it cannot read, and `--next <file>`, with one of them, the number of its next entry. With `--manifest` in place of the file, from any folder of the project, it finds the `.claude/method.json` that
  holds there and says where it is, what is wrong with it or why it cannot be read, and the choices it can hold. In a
  session, Claude runs it as `method-check`. Its messages are in English, or in Italian with `ZORDON_CC_LANG=it`.

## What Zordon writes in a project

After that first time (below), Zordon writes in a project only when you click on that very thing:

- a bug or a proposal you type on the page of the project, in `BUGS.md` or `PROPOSALS.md` or [in the files where you keep
  yours](#bugs-and-proposals-in-files-of-your-own); a proposal can also be given another name or taken away;
- in a plan with the header of [the method](#the-plugin), when it is ready, that you have answered what a batch was waiting
  for, that a batch is done or dropped, or, once all of them are closed, that the plan is done;
- how Claude works there, in `.claude/method.json`.

It changes only those lines, and a bug, a proposal, a batch or a plan has its "Undo", which puts the file back. It
needs git, and it never writes in a file someone is working on, a conversation or you: what you typed stays on the
page, which says why, until that work is in a commit. Zordon commits nothing by itself: the top of the page says how
many files it has written, and from there you can put them, and only them, in a commit whose message you read first.
Nothing is ever pushed.

### Bugs and proposals in files of your own

Zordon reads and writes them where the project says, one file or more, as one for each app: then the page shows them
together, each with its part, and a new one waits until you click on the file it goes in. You say which files in the Settings
of the project, or, where there is a `.claude/method.json`, it does. What it does not name is where the Settings say, or in
the usual file:

```json
"bugs": [{ "file": "apps/web/bugs.md", "area": "web" }, { "file": "apps/phone/bugs.md", "area": "phone" }],
"proposals": [{ "file": "notes/ideas.md" }]
```

The numbers are one series for all the files of a kind, and none is given while one of them cannot be read. While the
manifest itself cannot be read, what you type waits on the page, which says why.

A list written in another way is one Zordon cannot read. "Already keep them somewhere else?", under an empty
list, opens a conversation where Claude looks for yours and proposes how to bring them over; it changes nothing before you
say yes. A Zordon older than 0.42.0 takes a manifest with these keys for a broken one: update it first on every computer
that works on the project.

## What Zordon creates in a project

When you add a project, Zordon prepares its folder, and the page says so before the click. It makes only what is
missing, never changes a file that is there, and commits nothing.

| File | What it is for |
| --- | --- |
| `CLAUDE.md` | what the project is, who it is for and what must not break: Claude Code reads it at every start, and completes it with you in the first conversation |
| `BUGS.md` | the bugs, which the page of the project shows; where a manifest names other files for them, those |
| `PROPOSALS.md` | the ideas with no plan yet, which the page shows too; the same holds for them |
| `CHANGELOG.md` | the versions, and what each one changes |
| `docs/glossary.md` | the words of the project, each with one meaning |
| `.claude/rules/zordon.md` | tells Claude Code how the project is kept: where each thing goes, how a commit is written |
| `.claude/rules/plans.md` | reaches Claude when it reads or writes a plan |
| `.claude/method.json` | turns the method on, says where plans and reviews are, and keeps the project's choices on how Claude works there |
| `AGENTS.md` | tells who reviews the work, such as Codex, how a review is done; with `CLAUDE.md` there, Claude Code does not read it at the start |
| `tasks/review/` | the place of the reviews |
| `.gitignore` | what never goes in a commit: installed packages, keys, the system's files |

A folder in no git repository becomes one. `CLAUDE.md` and the files for people are in the language of the
page, the others for Claude in English. All of them are the project's: change them as you like. One you delete comes back only if you stop following
the project and add it again.

A project that already has rules of its own (`CLAUDE.md`, `.claude/rules/`, instructions for other agents, another system of
plans) gets only the files for bugs and proposals, and so do your home folder and a folder that holds other projects. The page says why, under the project
in the guide and in its settings.

## Your data

Your projects, your conversations, your plans, your settings and everything Zordon saves stay on your computer. One
request leaves it, described in the last point.

- The server answers only on `127.0.0.1` and only to its own page and its own plugin.
- It does not tell the accounts of one computer apart: while Zordon is on, whoever uses another account on the same
  computer can open it too, see your tasks and change them. On a shared computer, turn Zordon off when you are not using
  it.
- It reads the conversations in `~/.claude/projects`, the plan files of the projects you follow and their git status,
  and Codex's limits in its conversation files.
- In your projects it writes only when you add one, what is not there yet ([what it
  creates](#what-zordon-creates-in-a-project)), and when you click on a bug, a proposal, a plan or a choice ([what it
  writes](#what-zordon-writes-in-a-project)).
- Everything else it writes in `.zordon` in your home folder (`~/.zordon`), on every system: `config.json` (your settings and the
  projects you follow), `data/` (your goals and decisions on the tasks, the summary of the conversations, the restart
  prompts they offered, and caches it can rebuild), `running.json` (the port and the process in use) and `server.log`
  (what a Zordon with no window says, begun again once past 1 MB). The folder is outside
  Zordon's own, so updating, moving or deleting Zordon does not touch it, and when Zordon makes it the other accounts
  of the computer cannot read it. To delete your data, turn Zordon off and delete that folder. To try Zordon on other
  data, set `ZORDON_HOME` to the whole path of another folder, and give it a `config.json` with a port of its own if
  your Zordon is on.
- To keep your work, back up from that folder `config.json`, `data/state.json`,
  `data/conversations.json` and `data/offers.json`: the summary and the prompts are the only copy left of the
  conversations Claude Code has already deleted. Put `state.json`, `conversations.json` and `offers.json` back
  together, never one alone: the prompts are placed in their tasks by the summary, and your choices name the prompts
  the register keeps. A newer Zordon always reads what an older one saved, and carries it forward without losing
  anything. Going back to an older Zordon on data a newer one has already used is not supported: it can show tasks and
  restart prompts that are no longer right. To undo an update, go back to the older Zordon together with a copy of
  these three files taken before the update.
- The only network request goes to Anthropic, `https://api.anthropic.com/api/oauth/usage`, for Claude's plan limits.
  While Claude's limits are on, which is the default, this request sends Anthropic the access token that Claude Code
  saved when you logged in (from the Keychain on macOS, from `~/.claude/.credentials.json` elsewhere). It goes only to
  that address, at most once every 5 minutes while the page is open. Zordon never saves, logs or renews the token. You
  can turn the request off in Settings.

## macOS and other systems

Zordon runs wherever Node.js runs. Only `start.command` is for macOS alone: elsewhere, to turn Zordon on, let the plugin do
it, or start it with `node server.mjs`, and open the address in the browser.

The buttons that open VS Code are there on macOS, and on Windows and Linux where Zordon finds VS Code: from the `code` command
in the PATH and, on Windows, also in the folders its installer uses. On Linux there has to be a screen, and the `code` of a
VS Code connected from another computer does not count. On Windows and Linux this is written and tested with stand-ins, but
it has not been tried there yet: when the conversation does not appear, the page gives you the prompt to paste in Claude Code.
Where there is no VS Code, the main button copies the prompt.

"Choose the folder" opens the system's own window: on macOS with `osascript`, on Windows with PowerShell, on Linux with
`zenity` or `kdialog`, when there is one. It has been tried on macOS alone; where no window opens, write the path of the
folder. The hooks that turn Zordon on are written for Windows and Linux too, but so far they have been tried on macOS alone.

## Something wrong?

Open an issue at <https://github.com/umbertocipri/zordon-cc/issues>. Say which system you are on, the version
(`claude plugin list` shows it), what you clicked and what you saw. Issues are public: leave out prompts and pictures of
work you want to keep private.

## Tests

```sh
node --test
```

## License

Licensed under either of

- Apache License, Version 2.0 ([LICENSE-APACHE](LICENSE-APACHE) or <https://www.apache.org/licenses/LICENSE-2.0>)
- MIT license ([LICENSE-MIT](LICENSE-MIT) or <https://opensource.org/licenses/MIT>)

at your option.

Unless you explicitly state otherwise, any contribution intentionally submitted for inclusion in the work by you, as
defined in the Apache-2.0 license, shall be dual licensed as above, without any additional terms or conditions.

The font in `public/fonts/`, Geologica, is not covered by the licenses above: it is under the SIL Open Font License 1.1,
whose text is beside it ([geologica-OFL.txt](public/fonts/geologica-OFL.txt)).
