# Insert commands and reference list - Spec and Roadmap

Status: COMPLETE
Last updated: 2026-12-25
Baseline: this repository @ eff6dea, inspected: src/main.ts, src/commands/, src/index/, src/cite/, src/figures/trust.ts, src/paper.ts, src/editor/references.ts, docs/format.md, README.md, test/scan.test.ts, test/e2e/cite.e2e.ts, test/e2e/figures.e2e.ts, wdio.conf.mts, and the Obsidian 1.16.2 bundle in `.obsidian-cache`

## How to use this document

This file is the plan and the progress tracker. Work from `Next task` in Resume. A task is
ready only when every task in its `Depends on` is checked.

1. Before coding, confirm that the `Files affected` anchors still exist. If the code
   contradicts this file, fix this file and add a Change log line first.
2. Keep sprint labels, task IDs, and this file's name out of code and comments.
3. After each `Validation` run, add one line to the task's Evidence, newest last:
   `YYYY-MM-DD | <what ran> | pass|fail|partial | <revision>`. Task results go in
   Evidence, never in the Change log.
4. Task state lives only in the Todo checklist. Check `[x]` only when the acceptance
   criteria hold and a `pass` line exists. Otherwise mark the row `[in_progress]`, or
   `[blocked]` with a `Blocker:` line in the task block.
5. Then update `Next task`, `Last updated`, and `Status`. Never rename or reuse an ID.
6. If `docs/roadmaps/validate-roadmap.mjs` exists, run it from the repo root after every
   edit to this file and fix its errors:
   `node docs/roadmaps/validate-roadmap.mjs docs/roadmaps/insert-commands.md --repo . --against HEAD`

## Context and scope

Today an author writes the `$$` marks, a label such as `^eq-energy`, two empty lines, and
the link `[[#^eq-energy]]` by hand. A label with a wrong start, such as `^energy`, gives an
equation no number. This work adds commands that write this text, and a list that finds a
block by its number or content and writes the link to it. Every label comes automatically,
and the author can change it at any time with one command.

The commands are ordinary Obsidian commands. They appear in the command palette, and also
when the author types `/`, if Obsidian's core plugin **Slash commands** is on. The notes
stay normal Markdown in the format that `docs/format.md` describes, which does not change.

Out of scope: the right-click menu, a toolbar, a visual equation editor, and a change of
labels in several notes at once.

## Requirements and acceptance

- FR-001 [required]: The commands **Change label**, **Insert equation**, **Insert reference**, **Insert numbered table**, **Insert theorem**, **Insert figure**, and **Insert citation** are offered in the palette and in the `/` list while the author edits a paper note. They are not offered in a note without the `paper` property.
- FR-002 [required]: **Insert equation** adds an empty `$$` block with a free `^eq-` label, and puts the cursor between the marks. In an empty line it uses that line. In a paragraph it goes below the paragraph, and no text is lost or split.
- FR-003 [required]: When the cursor is in a callout, such as a proof, **Insert equation** puts the equation inside the callout.
- FR-004 [required]: **Insert reference** lists the sections, equations, figures, tables, and theorems of the paper in document order. Each row shows the text that the link will show, such as "Eq. (1)", and a part of the content. The author can search for both. Choosing a row writes `[[#^label]]` at the cursor.
- FR-005 [required]: When the chosen block has no label, the command also writes one with the right start (`eq-`, `fig-`, `tbl-`, `thm-`, `sec-`). An equation without a number appears in the list as "Equation, no number yet", and choosing it gives it a number.
- FR-006 [required]: In a paper from several notes, the list also holds the labelled blocks of the other chapters, and choosing one writes a link such as `[[Methods#^eq-decay]]`. The command never changes another note.
- FR-007 [required]: **Insert numbered table** asks for the numbers of rows and columns. It then adds a `Table:` caption, an empty table of that size, and a free `^tbl-` label, and selects the caption text.
- FR-008 [required]: **Insert theorem** offers the seven numbered callouts of the format and `proof`. It adds the callout, with a free `^thm-` label for a numbered one, and puts the cursor in its body.
- FR-009 [required]: **Insert figure** offers the pictures of the vault. It adds the chosen one with a caption and a free `^fig-` label, and selects the caption text.
- FR-010 [required]: **Insert citation** opens the same list that typing `[@` opens. When the paper has no readable bibliography, a notice says how to add one.
- FR-011 [required]: Each choice is one change in the open editor, and one undo takes all of it back. Cancelling changes nothing. The commands never replace selected text. When a command cannot place a label safely, it changes nothing and says why.
- FR-012 [required]: README.md explains the commands, and how to turn on **Slash commands**.
- FR-014 [required]: **Change label** works on the equation, figure, table, theorem, or section at the cursor. It shows the label in a dialog, where the author types another one. It also changes the links to this label in the same note. For a block without a label, it offers an automatic one that the author can accept or replace.
- FR-013 [deferred]: A right-click menu with **Copy reference** and **Number this equation**. Reconsider after the author has used the commands.

## Codebase map

| Path | Role | Relevance |
| --- | --- | --- |
| src/main.ts:DraftarPlugin | Calls one `register…` function for each surface | register the new commands here |
| src/commands/insert-figure.ts:insert | Finds the place below the block at the cursor, makes a free label, and writes the text in one transaction | extract the placement and the free label |
| src/commands/insert-figure.ts:StarterModal | `FuzzySuggestModal` that calls back with the choice | make it general and reuse it |
| src/commands/insert-figure.ts:registerInsertFigure | `editorCheckCallback` with the `isPaper` and `MarkdownView` checks | pattern for all new commands |
| src/index/scan.ts:scanPaper | Pure function from text to `blocks` and `labels` (keys in lower case) | finds the blocks, and proves that a new label works |
| src/index/scan.ts:IMAGE_FILE | Pattern of picture file names | filter for **Insert figure** |
| src/index/scan.ts:THEOREMS | The seven numbered callouts, not exported | export it for **Insert theorem** |
| src/index/book.ts:readPaper | Index of a note with the numbers that it has in its book; `note.book.parts` holds the other chapters | source of the list |
| src/index/format.ts:referenceText | Text of a link, such as `Eq. (1)`, or null without a number | first line of each row |
| src/cite/suggest.ts:CitationSuggest | List of the bibliography after `[@` | **Insert citation** opens it |
| src/cite/library.ts:loadBibliography | Entries of the bibliography, or null when there is no file | decides about the notice |
| src/figures/trust.ts:EDIT_ORIGIN | Marks the plugin's own changes, so that figures keep their permission | origin of the new transactions |
| test/scan.test.ts | Unit tests with `node --test` | style of the new unit test |
| test/e2e/figures.e2e.ts | The group `starters` runs **Insert live figure** | must stay green after the extraction |

Call chain: `/equation` or palette -> `editorCheckCallback` -> `scanPaper(editor.getValue())` -> one `editor.transaction` -> the sheet scans again and shows the number.
Conventions: run from the repo root. `npm run check` runs lint, types, and the unit tests. `npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts` runs one end-to-end file in a sandboxed Obsidian 1.16.2. Modules that unit tests import have `.ts` in their relative imports, as in src/index/format.ts, and do not import `obsidian`.
Sources: the inspected files. The repo has no CLAUDE.md, AGENTS.md, or CI config.

### Facts from Obsidian 1.16.2

The planner read these in the bundle on 2026-12-25. They are not public API, so the
end-to-end tests must cover each one that a task uses.

| Question | Result | Consequence |
| --- | --- | --- |
| When does the `/` list open? | At the pattern `(^\|\s)\/([^\s\/]*)$` before the cursor | A space closes it. `/equation` works, and `/insert eq` does not. |
| What does it list? | Every command that the palette offers now, by a fuzzy search of names such as `Draftar: Insert equation` | No code of our own is needed. Commands with a failing check stay hidden. |
| What happens at a choice? | Obsidian first deletes the typed `/…` text, and then runs the command | The command sees a clean line. The deletion is an undo step of its own. |
| Is the core plugin on? | It is off by default | README.md must say how to turn it on. |
| What opens a suggestion list such as that of `[@`? | A change whose user event starts with `input` or `delete`, while the editor has the focus | **Insert citation** writes with the origin `input.type`. |
| Does `fileManager.generateMarkdownLink` add the `!` of a picture? | No. It follows the link setting of the vault. In the Markdown style it escapes only spaces, and not `%`, `(`, `)`, `[`, `]`, or `#` | **Insert figure** adds the `!`, escapes these characters itself, and refuses a path with `#`. |
| Which editor does `editor.activeCM` give? | That of the table cell with the cursor, also after another note replaced the table, until the author clicks | **Insert citation** uses it only while it is on the page. |

### Label positions, tested with `scanPaper`

| Block | Works | Does not work |
| --- | --- | --- |
| Equation of several lines | Own line with an empty line above and below | Text directly below the label |
| `$$x$$` as the last line of a paragraph | End of that line | Own line below, which labels the paragraph |
| `$$x$$` in the first or middle line of a longer paragraph | Nothing | Both |
| Block in a callout | Own line with the `>` marker, and lines with only `>` above and below | Label directly below the block |
| Block in a list or a footnote | Own line with the indent that the item needs, which can be smaller than that of the block | |
| Heading | End of the heading line | |

## Approach

Add plain commands. An own `/` menu was rejected, because it would compete with Obsidian's
list for the same key. The new commands add no work for each key, so the typing budget in
docs/roadmaps/draftar.md is not at risk.

**Labels.** src/index/label.ts (new) holds two pure functions. One makes a free label
from words: from the title or the caption, or else from the nearest heading above, such as
`eq-methods`. It keeps letters, digits, and hyphens, uses at most four words, removes
accents, and adds `-2`, `-3` when the label exists, as **Insert live figure** does now. The
label holds no running number, because `eq-3` would mislead when the order changes. When no
word is left, for example in a Chinese title, it uses `eq-a`.

The other function finds the change that labels a block. It tries an own line below the
block and then the end of its last line, except that a heading uses only the end of its
line. After each try it scans the changed text. It accepts the change only if the label
belongs to that block, and every other block keeps its kind, its label, and its title. If
no place works, it returns null, and the command shows a notice and changes nothing.

**List.** The rows come from `readPaper(app, file, editor.getValue())`. Chosen links are
always `[[…]]`, whatever the link setting of the vault, because `scanPaper` reads only this
form. The label and the link go into one `editor.transaction` with `EDIT_ORIGIN`, so one
undo takes back both. If the text of the note changed while the list was open, for example
through a sync, the command changes nothing and says so.

**Chosen labels.** The insert commands do not ask for a label, because a question for each
equation would interrupt the writing. **Change label** opens a dialog that already holds the
current label, or a free automatic one, and selects it. It accepts letters, digits, and
hyphens. It adds the start `eq-`, `fig-`, or `tbl-` when the author leaves it out, because the
number can depend on it. A theorem and a section keep what the author types. The dialog refuses
a label that the note already uses, and it always shows the result, such as `^eq-energy`.

The label and all its links in the note change in one transaction. Links in other notes stay
as they are. If `metadataCache` knows such links, the dialog names the notes before the author
confirms, and Draftar then shows its normal warning at those links.

lean-limit: an embed such as `![[#^eq-energy]]` is not changed, because `scanPaper` does not report embeds; reconsider when an author embeds blocks of the same note; likely option is to report them in `references`.

An equation with another label, such as the random `^a1b2c3` that Obsidian's own `[[#^` list
writes, has no number. Its row says "Equation, no number yet", and choosing it gives a notice
that points to **Change label**. The same holds for a block whose label a later block uses
too, because a link would go to the later one. **Insert reference** never changes a label by
itself, because links in other notes could break.

lean-limit: a table, a figure, or a theorem goes below a callout or a list, and never inside; reconsider when an author asks for it; likely option is the placement of FR-003.

## Decisions and risks

| Item | State | Evidence / rationale | Resolution / owner | Affected work |
| --- | --- | --- | --- | --- |
| Build parts 1 and 2 first, and the menu later | resolved | The user chose parts 1 and 2 on 2026-12-25 | none | FR-013 |
| The commands work only in paper notes | assumed | **Insert live figure** has the same rule, and labels show no numbers elsewhere | The user can object before S1-T01 | all tasks |
| Every label is automatic, and the author can change it or choose another | resolved | The user asked for this on 2026-12-25, for all kinds of blocks | none | S1-T01, S1-T06 |
| The author chooses a label after the insertion, with **Change label**, and not in a question before it | assumed | It saves a step for each equation | The user can object before S1-T06 | S1-T06 |
| The table command is called **Insert numbered table** | resolved | Obsidian has its own **Insert table**, which comes first for `/table` | The user chose to rename it on 2026-12-25 | S2-T01 |
| A command that runs from inside a table cell gets the editor of the whole note | assumed | An existing test edits a cell through the main editor, but no command ran there | Check in S1-T03. If it is false, do not offer the command there. | S1-T03 |
| Obsidian and `scanPaper` agree on the new label positions | assumed | `scanPaper` follows Obsidian's parser, and docs/format.md lists most positions | S1-T03 checks Obsidian's own cache for each position | S1-T02, S1-T03 |
| Release of 0.2.0 on GitHub | deferred | Publishing needs the user's word | The user decides after S2-T05 | none |

## Sprint 1: Number and refer to an equation

Goal: An author adds a numbered equation and refers to any block without writing a label.
Demo: In a new paper, type `/equation`, press `Enter`, and write `E = m c^2`. In a sentence, type `/reference`, choose the equation, and see "Eq. (1)". Then run **Change label** in the equation, type `energy`, and see that the link still shows "Eq. (1)".

#### S1-T01: Insert equation

Requirements: FR-001, FR-002, FR-011
Depends on: none
Description: Move the placement and the free label out of `insert` in insert-figure.ts, so
that **Insert live figure** and the new command share them. Add the command with the checks
of `registerInsertFigure`. The text is `$$`, an empty line, `$$`, an empty line, and the
label. Create the end-to-end file with a helper that types real keys.
Acceptance criteria:
- With **Slash commands** on, typing `/equation` and `Enter` in an empty line of a paper leaves the block with its label, the cursor between the marks, and no `/` text.
- In the middle of a paragraph the block goes below it, the paragraph stays whole, and one undo takes the block back. A second equation gets another label.
- The command is not offered in a normal note, and the group `starters` still passes.
Files affected:
- src/index/label.ts (new) - free label from words.
- src/commands/insert.ts (new) - shared placement, and the command.
- src/commands/insert-figure.ts:insert - existing; use the shared parts.
- src/main.ts:DraftarPlugin - existing; register the command.
- test/e2e/insert.e2e.ts (new) - the flow above.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: No test runs a command from the `/` list. One flow through the real list covers the command, the placement, the undo, and the normal note. In the test, `app.internalPlugins.getPluginById('slash-command').enable()` turns the core plugin on. The extraction needs no new test, because `starters` checks the exact text of **Insert live figure**.
Evidence:
- 2026-12-25 | npm run check (71 unit tests), insert.e2e.ts (6 cases), figures.e2e.ts (75 cases) | pass | working tree on eff6dea

#### S1-T02: Find a safe place for a label

Requirements: FR-005, FR-011
Depends on: S1-T01
Description: Add the function that returns the change that labels a block, or null, as
Approach describes. It takes the marker or indent of a nested block from the start of the
block's first line.
Acceptance criteria:
- Each position in the "Works" column of the label table gives a change after which `scanPaper` finds the label on the right block.
- An equation in the middle of a paragraph gives null.
- All other blocks keep their kind, label, and title, also when text stands directly below the block.
Files affected:
- src/index/label.ts (new) - the function.
- test/label.test.ts (new) - one table of texts and expected results.
Validation: `npm run check`; cwd repo root; prerequisites Node 24; expect all cases to pass.
Test rationale: A label at a wrong place changes the author's text or numbers another block, and nothing checks this now. One table-driven unit test covers all positions, and also free labels with accents, without Latin letters, and with a label that exists.
Evidence:
- 2026-12-25 | npx tsc, test/label.test.ts and test/scan.test.ts (23 cases) | pass | working tree on eff6dea

#### S1-T03: Insert reference

Requirements: FR-001, FR-004, FR-005, FR-011
Depends on: S1-T02
Description: Make `StarterModal` a general chooser and use it for the list. Show each block
as two lines with the classes `suggestion-title` and `suggestion-note`, as
`CitationSuggest` does. Leave out headings with `^nonum`. After a choice, scan the current
text, and write the label and the link in one transaction.
Acceptance criteria:
- A search for a number, a caption, or a part of a formula finds the block, and the link then shows the text of its row.
- A choice of a block without a label writes the label and the link, one undo removes both, and Obsidian's own cache knows the label.
- A choice that cannot work (another label, a label used twice, no safe place, changed text) gives a notice and leaves the note as it was.
Files affected:
- src/commands/choose.ts (new) - the general chooser.
- src/commands/insert-figure.ts:StarterModal - existing; replace it with the chooser.
- src/commands/insert-reference.ts (new) - rows, choice, and notices.
- src/main.ts:DraftarPlugin - existing; register the command.
- test/e2e/insert.e2e.ts (new) - extend the flow.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: The unit test proves the positions only for our own scanner. One end-to-end case labels one block of each position, and compares with `metadataCache.getFileCache(file).blocks` or `headings`. A second case covers the notices and an unchanged note. Run the command once from a table cell and record what happens.
Evidence:
- 2026-12-25 | npx tsc, group Insert reference of insert.e2e.ts (3 cases) | pass | working tree on eff6dea

#### S1-T04: Refer to blocks in other chapters

Requirements: FR-006
Depends on: S1-T03
Description: When `readPaper` returns a note with `book`, add the blocks of the other parts
that a link can use now, in the order of the book. Name the chapter in the second line of
the row. Take the path from `metadataCache.fileToLinktext(file, sourcePath, true)`.
Acceptance criteria:
- In a chapter, the list shows a labelled equation of another chapter with its number in the whole paper, and the link shows this number.
- Blocks without a label in other chapters are not in the list, and no other file changes.
Files affected:
- src/commands/insert-reference.ts (new) - rows of the other parts.
- test/e2e/insert.e2e.ts (new) - one case with the notes in `test/vault/thesis`.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: test/e2e/book.e2e.ts already covers the numbers of a book and links between chapters. The one new case checks the row, the path in the link, and that the other files keep their bytes.
Evidence:
- 2026-12-25 | npx tsc, group Insert reference to a chapter of insert.e2e.ts (1 case) | pass | working tree on eff6dea

#### S1-T05: Insert an equation inside a callout

Requirements: FR-003
Depends on: S1-T01
Description: When the line of the cursor starts with a `>` marker and is part of a callout,
go down to the end of the text or block at the cursor, and add the equation there. Put the
marker in front of each new line. The other commands and **Insert live figure** keep their
place below the callout.
Acceptance criteria:
- In a proof with text after the cursor's paragraph, the equation stands inside the proof, has a number, and all the text stays in the proof.
- At the last line of a callout, the equation is still inside it, and the cursor is between the marks behind the `>` marker.
Files affected:
- src/commands/insert.ts (new) - the place inside a callout.
- test/e2e/insert.e2e.ts (new) - one case with a theorem and its proof.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: No test writes into a callout by command. One case with both positions shows the result that the author sees.
Evidence:
- 2026-12-25 | npx tsc, group Insert equation of insert.e2e.ts (7 cases) | pass | working tree on eff6dea

#### S1-T06: Change label

Requirements: FR-001, FR-011, FR-014
Depends on: S1-T03
Description: Find the innermost block that can have a number at the cursor, also when the
cursor is in the line of its label. Offer the command only there. Open the dialog that
Approach describes. For a block without a label, use the function of S1-T02. For a block with
one, replace the label and the `id` part of each entry of `references` that leads to it. A link
leads to it when its path is empty or names this note, and `labels` gives this block for its
`id`. Find links in other notes with `metadataCache.resolvedLinks` and the `links` of each file.
Point the notice of S1-T03 to this command.
Acceptance criteria:
- After a change from `eq-methods` to `energy`, the label is `^eq-energy`, and every link in the note shows its number, also one with an alias and one in a table. One undo restores the note.
- An equation with the label `^a1b2c3` gets a number, and a block without a label gets the label that the author typed.
- A label that is in use or has other characters cannot be confirmed. A link in another note is named in the dialog, and that note does not change.
Files affected:
- src/commands/change-label.ts (new) - the dialog and the change.
- src/commands/insert-reference.ts (new) - the text of the notice.
- src/main.ts:DraftarPlugin - existing; register the command.
- test/e2e/insert.e2e.ts (new) - one flow with the three cases.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: A missed link breaks silently until the author looks at it, and no test changes a label now. One flow compares the whole text of the note before, after, and after undo.
Evidence:
- 2026-12-25 | npx tsc, group Change label of insert.e2e.ts (3 cases) | pass | working tree on eff6dea

## Sprint 2: The other blocks, and version 0.2.0

Goal: An author adds every block of a paper from the `/` list.
Demo: In a new paper, add a picture, a table of 3 rows and 2 columns, a lemma, and a citation, each from the `/` list. Refer to the first three with `/reference`, and export the PDF.

#### S2-T01: Insert table

Requirements: FR-001, FR-007, FR-011
Depends on: S1-T01
Description: Ask for rows (1 to 50, without the head) and columns (1 to 20) in a small dialog
with 3 and 3 as start values. `Enter` confirms. Write the caption `Table: Caption`, the table,
and the label, and select the word "Caption".
Acceptance criteria:
- 3 rows and 2 columns give a table of that size that Obsidian draws, with its number and its label, and typing replaces the caption text.
- A value outside the limits cannot be confirmed, and `Escape` changes nothing.
Files affected:
- src/commands/insert-table.ts (new) - dialog and text.
- src/main.ts:DraftarPlugin - existing; register the command.
- test/e2e/insert.e2e.ts (new) - extend the flow.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: `scanPaper` accepts a table with empty cells, but only Obsidian shows if it draws one. One flow covers the dialog, the size, and the caption.
Evidence:
- 2026-12-25 | npx tsc, group Insert table of insert.e2e.ts (2 cases) | pass | working tree on eff6dea

#### S2-T02: Insert theorem

Requirements: FR-001, FR-008, FR-011
Depends on: S1-T03
Description: Offer the types of `THEOREMS` and `proof` in the chooser. Write
`> [!type] ` and an empty `> ` line. A numbered type also gets a label below the callout, and a
proof gets none.
Acceptance criteria:
- A lemma gets the next number of the shared counter, and text that the author types at once goes into its body.
- A proof has no label.
Files affected:
- src/index/scan.ts:THEOREMS - existing; export it.
- src/commands/insert-theorem.ts (new) - the command, and src/commands/insert.ts takes a block without a label.
- src/main.ts:DraftarPlugin - existing; register the command if it has its own function.
- test/e2e/insert.e2e.ts (new) - extend the flow.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: test/scan.test.ts covers the numbers of theorems. The flow checks only the text, and the place of the cursor through typed keys.
Evidence:
- 2026-12-25 | npx tsc, group Insert theorem of insert.e2e.ts (2 cases) | pass | working tree on eff6dea

#### S2-T03: Insert figure

Requirements: FR-001, FR-009, FR-011
Depends on: S1-T03
Description: Offer the files of the vault that match `IMAGE_FILE`, with the newest first, by
their path. Write `!`, the result of `fileManager.generateMarkdownLink` with the alias
"Caption", and a label made from the file name. Select the word "Caption".
Acceptance criteria:
- With both link settings of Obsidian, and with a space in the file name, the picture shows with its number, and typing replaces the caption.
- In a vault without pictures, the list says so.
Files affected:
- src/commands/insert-picture.ts (new) - the command.
- src/main.ts:DraftarPlugin - existing; register the command.
- test/e2e/insert.e2e.ts (new) - extend the flow.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: The two link settings give two different texts, and `scanPaper` reads each with its own pattern. One case runs both with one file name that has a space.
Evidence:
- 2026-12-25 | npx tsc, all groups of insert.e2e.ts (21 cases) | pass | working tree on eff6dea

#### S2-T04: Insert citation

Requirements: FR-001, FR-010, FR-011
Depends on: S1-T01
Description: Call `loadBibliography`. With entries, write `[@]` with the origin `input.type`
and put the cursor before the bracket, so that `CitationSuggest` opens. Without a file or
without entries, show a notice that names the property `bibliography`, and write nothing.
Acceptance criteria:
- `/citation` in a paper with a bibliography opens the list of entries, and a choice leaves a complete citation with the cursor behind it.
- In a paper without a bibliography, the notice appears, and the note stays as it was.
Files affected:
- src/commands/insert-citation.ts (new) - the command.
- src/main.ts:DraftarPlugin - existing; register the command.
- test/e2e/insert.e2e.ts (new) - extend the flow.
Validation: `npm run check && npm run build && npx wdio run wdio.conf.mts --spec test/e2e/insert.e2e.ts --spec test/e2e/cite.e2e.ts`; cwd repo root; prerequisites Node 24 and `.obsidian-cache`; expect all cases to pass.
Runtime: integration
Test rationale: test/e2e/cite.e2e.ts covers the list itself, but it opens the list by typed keys. The new case covers the way through the command, which depends on the origin of the change.
Evidence:
- 2026-12-25 | npx tsc, group Insert citation of insert.e2e.ts (4 cases) | pass | working tree on eff6dea

#### S2-T05: Describe the commands for version 0.2.0

Requirements: FR-012
Depends on: S1-T04, S1-T05, S1-T06, S2-T01, S2-T02, S2-T03, S2-T04
Description: Put the commands first in the README sections on writing and references, and keep
the Markdown form as the second way. Explain that labels are automatic and how to change one. Say how to turn on **Slash commands**, and that a space
closes the `/` list. Correct the text about Obsidian's **Insert table**. Set the version 0.2.0
in the four version files. Run the whole suite once.
Acceptance criteria:
- A reader can follow the Demo of both sprints with README.md alone, and each command name in it equals the name in the code.
- The unit tests and all end-to-end files pass, and `main.js` stays under 4 MB.
- The four version files agree on 0.2.0. No release is published without the user's word.
Files affected:
- README.md - existing; sections on the first paper, blocks, and references.
- manifest.json - existing; version.
- package.json - existing; version, also in package-lock.json.
- versions.json - existing; add 0.2.0.
Validation: `npm run check && npm run e2e`; cwd repo root; prerequisites Node 24, `.obsidian-cache`, and Typst with the variable `TYPST` for test/e2e/source.e2e.ts; expect all cases to pass. Repeat a single failure of a time limit or of a moved window once before you call it a fault.
Runtime: slow/external
Test rationale: No new test. The full suite runs once here, because the earlier tasks run only the files that they touch.
Evidence:
- 2026-12-25 | npm run check (74 unit tests); all end-to-end files with Typst 0.15.1, figures.e2e.ts in two parts (371 of 373 cases) | partial | working tree on eff6dea
- 2026-12-25 | the two failed cases of figures.e2e.ts again: the flood case alone (it took 1050 ms of 1000 ms under load), and "the end of the window" in its normal order after `starters` (the split had left a note with a figure open) | pass | working tree on eff6dea
- 2026-12-25 | after the new table name and the new place of the theorem label: npm run check (74 unit tests), all groups of insert.e2e.ts (25 cases) | pass | working tree on eff6dea

## Change log

- 2026-12-25 | planner | Created the roadmap from the inspected code, the Obsidian 1.16.2 bundle, and a run of `scanPaper` on 28 short texts with labels. Two sprints, no forecasts. One self-review, without an independent reviewer.
- 2026-12-25 | planner | Added FR-014 and S1-T06, because the user wants to change or choose the automatic labels of all blocks.
- 2026-12-25 | supervisor | A label that lands on another block now stops every insertion with a notice. A block that is inserted at a `Table:` caption goes below its table.
- 2026-12-25 | user | Each task now runs only the type check, the build, and its own new cases. The full `Validation` of all tasks runs once in S2-T05.
- 2026-12-25 | supervisor | Corrected two rows of the label table. Fixed an old crash of `scanPaper` for a note that starts with a lone label above a table.
- 2026-12-25 | supervisor | In the `/` list, `/table` puts the command of Obsidian first, so README.md must say how to reach ours.
- 2026-12-25 | supervisor | Obsidian keeps only one ID for each callout, the last one, while `scanPaper` keeps all of them. `nativeHref` already leads the links of Draftar to the ID that Obsidian knows.
- 2026-12-25 | supervisor | A command in a table cell gets the editor of the whole note, but no suggestion list opens after a change through it. So **Insert citation** writes through the editor of the cell. The list of `[@` never found the bibliography in a cell, and src/cite/suggest.ts now does.
- 2026-12-25 | supervisor | A figure or a table without a caption and a label also shows "no number yet" in the list, as an equation does. src/commands/choose.ts replaces `StarterModal`.
- 2026-12-25 | supervisor | At the end of a note, a new block now leaves a free line below its label, because text directly below a label breaks it. **Insert figure** uses `revealImage` of src/editor/captions.ts, because Obsidian treats a drawn image as one unit.
- 2026-12-25 | supervisor | A known limit: after **Insert citation**, one undo takes back the chosen entry, and a second one takes back `[@]`.
- 2026-12-25 | supervisor | **Insert theorem** writes the label into the first line of the callout. Below the callout, the label went to the text that the author wrote after two presses of `Enter`. Obsidian hides the label in the first line, and its cache and the links stay the same.

## Resume

Next task: none
Re-ground: confirm that HEAD still contains eff6dea, that the work of the checked tasks is in the working tree, that `npm run check` passes, and that the installed Obsidian is still 1.16.x. If it is newer, check the table "Facts from Obsidian 1.16.2" again.

## Todo checklist

### Sprint 1: Number and refer to an equation
- [x] S1-T01: Insert equation [done]
- [x] S1-T02: Find a safe place for a label [done]
- [x] S1-T03: Insert reference [done]
- [x] S1-T04: Refer to blocks in other chapters [done]
- [x] S1-T05: Insert an equation inside a callout [done]
- [x] S1-T06: Change label [done]

### Sprint 2: The other blocks, and version 0.2.0
- [x] S2-T01: Insert table [done]
- [x] S2-T02: Insert theorem [done]
- [x] S2-T03: Insert figure [done]
- [x] S2-T04: Insert citation [done]
- [x] S2-T05: Describe the commands for version 0.2.0 [done]
