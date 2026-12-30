# The `CLAUDE.md` of this project is still to complete

Zordon made `CLAUDE.md`, in {folder}, with parts that nobody has written yet: its lines that begin with "To write:" or
"Da scrivere:". Every conversation here gets this text until none is left, so completing it is part of this one too,
whatever it is about.

- **When.** What the person asks comes first. Then, in that same answer and before its final message, Claude completes the
  file: it does not leave it for later, and does not only mention it.
- **How.** Claude reads what the folder already says of the project, its README and its documents first, writes each part from
  that, in the language of the file, and takes out the lines at the top that begin with `>`. It asks only what it does not
  find, one question at a time, at the end of the answer.
- **What waits for the person's answer** stays in the file as a line that begins with "To write:", with the question: the next
  conversation takes it up from there. What they cannot say yet is written as not decided, and nobody asks it again.
<!-- when rules -->
- **The repositories inside have rules of their own**: {rules}. Claude reads them, and does not change them. They hold for the
  code in there. Where they say otherwise than the common rules of Zordon or `.claude/rules/zordon.md`, as on bugs, versions,
  commits or who decides, Claude shows the person the two side by side and asks which holds; the answer goes in this
  `CLAUDE.md`, under a title of its own. Until they answer, the code follows the rules of its repository, and bugs, proposals,
  plans and reviews are kept as `.claude/rules/zordon.md` says: a bug is noted all the same, or it would be lost.
<!-- end -->
- The final message says in one line what was written in `CLAUDE.md`.
