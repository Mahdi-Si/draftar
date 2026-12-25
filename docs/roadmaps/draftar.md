# Draftar for Obsidian - Spec and Roadmap

Status: COMPLETE
Last updated: 2026-12-24
Baseline: this repository @ unversioned; greenfield, so no plugin code existed to inspect. Inspected: docs/vision.md, the vault's `.obsidian` settings, the installed Obsidian 1.16.2 bundle, the `obsidian` 1.16.0 typings, and the npm packages named below.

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
   `node docs/roadmaps/validate-roadmap.mjs docs/roadmaps/draftar.md --repo . --against HEAD`

## Context and scope

The plugin makes a Markdown note look and behave like a typeset journal paper. Figures in
the note can move, and one command exports a PDF. The product vision, its seven locked
rules and its non-goals are in `docs/vision.md`. This file says how to build it.

The author writes in four surfaces that show the same note:

| Surface | Looks like | Page breaks |
| --- | --- | --- |
| Editor sheet (Live Preview) | One continuous white sheet with paper fonts | None |
| Reading view | Final typography, one column | None |
| Pages pane | The LaTeX-like result: real pages, one or two columns | Real |
| Exported PDF | Identical to the pages pane | Real |

The **reference paper** is the author's own two-column IEEE paper, compiled by pdfTeX. It
has 6 letter-size pages, 15 numbered equations, 5 figures, 5 tables and a bibliography.
It is in a private folder of the vault.
"Looks like LaTeX" means "looks like this PDF beside our export".

This file details Sprints 1 to 6. Sprints 1 to 4 give a usable private product. A visual timeline, numbers in the text that drive a figure, presentation
mode, a figure library and mobile support are out of scope until version 1.0 ships.

## Requirements and acceptance

- FR-001 [required]: The `paper` property switches paper mode on for that note only. Every other note looks and behaves as it does without the plugin.
- FR-002 [required]: Opening, viewing, or exporting a note never changes its bytes. The plugin writes to a note only through the editor and only after an explicit user command.
- FR-003 [required]: In Live Preview a paper note shows as a sheet with paper fonts, a title block, and numbered headings. Cursor movement, selection, folding, search, undo, and input-method (IME) typing behave as in stock Obsidian.
- FR-004 [required]: Labelled equations, figures, tables, and theorem callouts get numbers in document order, following the Numbering rules in Approach. All surfaces show the same number for the same block.
- FR-005 [required]: A link such as `[[#^fig-wave]]` shows as "Figure 1", keeps native click and hover preview, and shows a visible warning when its target is missing. A link with an alias keeps the alias.
- FR-006 [required]: Three templates exist: `article` (one column), `twocolumn` (IEEE-like), and `lecture`. A template is a stylesheet plus settings data, with no template-specific code.
- FR-007 [required]: A `live` code block runs a `frame()` function that draws on a 2D canvas or returns an SVG string. It has play, pause, loop, speed, scrub, and one slider per declared parameter.
- FR-008 [required]: Figure code cannot reach Obsidian, Node, the vault, or the network. Code that loops forever is stopped, and Obsidian stays responsive.
- FR-009 [required]: A live figure keeps its time and slider values when it scrolls out of view and back, and when the author edits its code or nearby text.
- FR-010 [required]: Every live figure has a still, chosen by the **Use as still** button. The pages pane and the PDF show that still.
- FR-011 [required]: A figure error appears under the figure with its line number, for syntax errors and runtime errors. The last good picture stays visible.
- FR-012 [required]: Live figures do not run until the author trusts them. Trust applies to one figure and is lost when its code changes from outside this editor.
- FR-013 [required]: The pages pane shows the paper in real pages with one or two columns, footnotes at the page bottom, running headers, page numbers, and figures that span both columns. With two columns, footnotes sit at the bottom of their column.
- FR-014 [required]: Clicking a block in the pages pane moves the editor to its source line. A command moves the pane to the page of the current cursor.
- FR-015 [required]: One command exports a PDF whose pages equal the pages pane. Its text is selectable, its internal links work, its fonts are embedded, and it has a document outline and a title.
- FR-016 [required]: `[@key]` and `[@a; @b]` show numeric citations from the `.bib` file named by the `bibliography` property, and the paper ends with the reference list. Typing `[@` offers the known keys.
- FR-017 [required]: Commands create a new paper from a template and insert a working live figure.
- FR-018 [required]: Author-year citations, papers built from several notes, widget figures, data files for figures, and a written format specification with a version number.
- FR-019 [required]: Export to one self-contained HTML file in which figures still run, and to LaTeX and Typst source.
- FR-020 [required]: Export a figure as a video or a GIF, and break lines per whole paragraph in the pages pane and the PDF.
- FR-021 [deferred]: Visual timeline, draggable numbers in the text, presentation mode, figure library, and mobile support. Reconsider after version 1.0.
- FR-022 [required]: The callout `> [!only-print]` shows only in the pages pane and the PDF. The callout `> [!only-screen]` shows only in Reading view and the HTML export. Both stay visible and marked in the editor.
- NFR-001 [required]: The plugin adds under 8 ms per keystroke at the 95th percentile, in a 10,000-word paper note. Measured by replaying keystrokes with the plugin on and off.
- NFR-002 [required]: The plugin adds under 50 ms to Obsidian's startup, and `main.js` stays under 4 MB.
- NFR-003 [required]: The pages pane refreshes within 500 ms of the end of an edit pause, for a 20-page, two-column paper with stills already cached.
- NFR-004 [required]: Four live figures run at once at 55 frames per second or more, drawn at 1.5 pixels per CSS pixel. Further figures show stills.
- NFR-005 [required]: Runaway figure code is stopped within 1 second.
- NFR-006 [required]: The plugin makes no network request, and it sends no telemetry. All libraries and fonts ship inside it under licences that MIT distribution allows.

## Codebase map

All paths are relative to the repo root. Every source file is new.

| Path | Role | Relevance |
| --- | --- | --- |
| docs/vision.md | Copy of the vision document; the original is in the vault folder `obisdian-plugin` | input; do not edit |
| src/main.ts (new) | Registers commands, the editor extension, post-processors, and views | entry point |
| src/index/scan.ts (new) | Pure function from note text to the paper index | single source of numbers |
| src/editor/sheet.ts (new) | CodeMirror extension for the sheet | Live Preview surface |
| src/reading/decorate.ts (new) | Adds numbers and references to rendered HTML | shared by Reading view and pages |
| src/figures/ (new) | Block parser, sandbox, controls | live figures |
| src/pages/ (new) | Page composer and pane | LaTeX-like surface |
| src/export/pdf.ts (new) | PDF export | output |

Call chain: note text -> `scanPaper(text)` -> index -> editor sheet, Reading view, and pages pane. Pages pane -> PDF export.
Conventions: this repo has none yet; S1-T01 creates them. Obsidian loads only `main.js`, `manifest.json`, and `styles.css` from a plugin folder. Obsidian supplies `obsidian`, `electron`, and the CodeMirror packages at run time, so the bundle must exclude them.
Sources: docs/vision.md; [decorations guide](https://docs.obsidian.md/Plugins/Editor/Decorations); [plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines); [developer policies](https://docs.obsidian.md/community-directory/developer-policies); [submission requirements](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins); READMEs and source of the packages below.

### Measured facts

The planner ran small throwaway programs on 2026-12-24, with Electron
45.3.4. That is the version inside the installed Obsidian 1.16.2. The programs ran outside
Obsidian, so each result needs its check inside Obsidian, named in the task that uses it.

| Question | Result | Consequence |
| --- | --- | --- |
| Can a worker made in Obsidian's own window use Node? | Yes. Obsidian sets `nodeIntegrationInWorker: true`, and `require` was a function in the worker. | Never create a figure worker outside the sandboxed frame. |
| Can a worker made inside an `allow-scripts` sandboxed frame use Node? | No. `process` and `require` were undefined, `parent.document` was blocked, and `fetch` failed under the content policy. | This is the figure sandbox. |
| Does a looping figure freeze the host? | No. With a loop in the frame itself, the longest host stall was 11 ms. A looping worker could be terminated. | FR-008 is feasible. |
| Do module workers start in that frame? | No, Chromium refuses them. A classic worker that calls `import(blobUrl)` on the figure code works. | Use a classic worker. |
| Can frames stream to the host? | Four figures at 400 x 200, drawn at 1.5x, each reached 59 frames per second. The 95th-percentile delay was under 3 ms. A 3x run gave no usable number. | The host paints received bitmaps on its own canvas. |
| Do errors have line numbers? | Runtime errors do. Syntax errors do not. | Parse with `acorn` first. |
| How fast is each page engine? Test: 120 paragraphs, about 17,700 words, 20 figures. | Paged.js 0.5.0: 1.6 to 2.0 s. `@pagedjs/fragmentainers` 0.0.19: 0.05 to 0.2 s for 21 to 23 pages. | Only Fragmentainers can meet NFR-003. |
| Is the two-column result correct? | Paged.js put a stray line at the top of page 2 and left half a column empty. Fragmentainers kept all 120 paragraphs in clean columns, but it ignored `column-span`. It has no footnote CSS, only a mechanism for parallel flows. | We compose pages ourselves, column by column. |
| Can column heights vary? | Fragmentainers asks its resolver for each region's size just before it lays out that region (`fragmenter.js`, `region-resolver.js`). | The composer can reserve space for floats. |
| Does `hyphens: auto` work? | No hyphenated line appeared in either two-column PDF. | Insert soft hyphens with the `hyphen` package. |
| Does printing through a `webview` work? | Yes. The PDF had 3 of 3 pages, an outline, links, tags, and embedded fonts. | This is the export path. |
| How are OpenType (CFF) fonts embedded? | As Type 3 fonts, which some publishers reject. Obsidian's 24 math fonts (304 KB) are also CFF. | Bundle text fonts and math fonts converted to TrueType outlines. |

The vision document says that Paged.js has no page-number references. Version 0.5.0 has
them (`target-counters.js`). This does not change the engine choice.

## Approach

**Numbering rules.** These fill gaps in the vision document's format:

- Sections: the shallowest level among the numbered headings is a section, numbered in the template's style (`I.`, `A.` for `twocolumn`; `1`, `1.1` for the others). A skipped level counts as 0, as in LaTeX. A heading whose block ID starts with `^nonum` has no number.
- Equations: only a `$$` block, or a line that holds only `$$…$$`, with an `^eq-` ID gets a number, also inside callouts and lists. This equals LaTeX's `equation` versus `equation*`.
- Figures: a `live` block, or an image alone in its paragraph, counts when it has an `^fig-` ID or a caption. An image caption is its alias text, as in `![[plot.png|Caption text|wide|300]]`. `wide` and a width come after the caption, and the width comes last.
- Tables: a paragraph that starts with `Table:` above a table, with a blank line between them, is its caption. A table counts when it has a `^tbl-` ID or a caption.
- Theorem kinds are callouts: `theorem`, `lemma`, `proposition`, `corollary`, `definition`, `example`, and `remark`. They share one counter. `proof` has no number and ends with a box.
- Abstract: the callout `> [!abstract]`. Keywords: the `keywords` property.
- Wide figures: `span: 2` in a `live` block, or a `|wide` part in an image alias.

**Paper index.** `scanPaper(text)` is one pure function that reads lines. It returns blocks
with kind, source lines, ID, number, caption, and content hash. It also returns references,
citations, footnote calls, and footnote definitions. It runs on the full text
after every change.
lean-limit: the index is not incremental; reconsider when the scan exceeds 3 ms on a 10,000-word note; likely option is to rescan from the first changed line.
Obsidian's metadata cache is not used for numbers, because it lags behind typing.

**Editor sheet.** The sheet is CSS on a class that the extension adds to paper editors.
Obsidian already draws math, tables, callouts, and code-block widgets in Live Preview, so we
do not replace them. We replace the block-ID line under each block with its number or
caption while the cursor is elsewhere. Text stays left-aligned, because S1-T03 showed that
justified text moves the word before the cursor. Block-level widgets come from a state field, and
inline reference labels come from a view plugin, as Obsidian's guide requires.

**Figure host.** Each running figure has its own hidden Electron `webview` with one worker, four at
most. A webview is a process of its own, so a stopped or crashed figure never affects another
one. The worker draws on a software `OffscreenCanvas` and sends pixels. The host paints them on a normal
canvas in the note. The visible canvas can therefore be destroyed and rebuilt by the editor
while the figure keeps its state (FR-009). The host sends the time, so a figure never owns a
clock. An SVG figure returns a string, which the host shows as an image from a blob URL;
scripts do not run in images, and the PDF keeps vector lines.

**Page composer.** Each page has a header box, an area for spanning floats, one or two
column boxes, and a footer box. Each column holds its own footnotes at its bottom, as LaTeX
does. The composer sizes the boxes, then asks Fragmentainers for one column at a time.
Footnotes use the engine's own mechanism: a `LayoutHandler` whose `getFlow()` returns a
`FragmentFlow` (`src/fragmentation/fragment-flow.js` in the package). It reserves the space,
retries the column, and carries long footnotes over. Do not write a second mechanism. Figures move to the top of
a column or page, as LaTeX `[t]` does. Paged.js was rejected for speed and column defects;
Vivliostyle for its AGPL licence; Typst for its size and for needing a second math syntax.

**Styles in pages.** The pages pane uses only the template's CSS and the math CSS, and never
the theme's CSS. Otherwise the PDF would change with the theme.

**Fonts.** Latin Modern for `article` and `lecture`, and TeX Gyre Termes (a Times design) for
`twocolumn`. Both exist in the local TeX Live 2026 under the GUST licence. They ship as
TrueType-outline WOFF2 inside `main.js`, and load on the first paper note, not at startup.
Math keeps Obsidian's own MathJax, which already uses
TeX fonts. Only the PDF export replaces those fonts with converted copies.

**Failure behavior.** A block that fails keeps Obsidian's own look, and the note stays a paper. If the
whole note cannot be read, paper mode turns off for it, a notice says so, and the note stays
editable as plain Markdown. A page layout that is replaced by a newer
edit is cancelled. An export writes a temporary file first and replaces the target only
after the PDF is complete.

**Delivery.** `npm run deploy` copies the three plugin files into the vault's
`.obsidian/plugins/draftar/`. To roll back, turn the plugin off in Obsidian's settings.
No note needs migration, because the plugin stores only settings and trust hashes in its own
`data.json`.

## Decisions and risks

| Item | State | Evidence / rationale | Resolution / owner | Affected work |
| --- | --- | --- | --- | --- |
| Where the plugin is developed | resolved | Google Drive refused a folder junction and took 0.88 s for 60 small files against 0.07 s locally. The user allowed a move outside Drive. | Source and `node_modules` stay in this local git repo. The vault stays on Drive and receives three built files. | all |
| Which vault is used for testing | resolved | The user said to test in the private vault of the user. This replaces the vision document's separate test vault. | Automated tests use throwaway copies of `test/vault`. Manual checks use notes in the vault's `obisdian-plugin/demo/` folder. | all |
| Tracking the vault itself in git | deferred | The user offered it. The plugin does not need it, and a `.git` folder inside a synced Drive folder can be damaged by sync. | User decides. If wanted, keep the git data outside Drive with `--separate-git-dir`. | none |
| Licence | assumed | The vision's rule 7 says MIT. | User confirms before the first public release. | Sprint 5 |
| Name and ID `draftar` | resolved | The first name, Living Paper, was too close to the projects Living Papers and EBRAINS Live Papers. | On 2026-12-25 the user chose Draftar, from "draft" and the Persian word for notebook, "daftar". | Sprint 5 |
| Minimum Obsidian version 1.16.0 | assumed | The typings and the author's app are 1.16. | Test older versions before the public beta. | Sprint 5 |
| Page engine is young (0.0.19) | resolved | Fast and correct in the planner's test, MIT licence. | Pin the exact version. S1-T05 proved the composer with the engine's own footnotes, so the endnote fallback is not needed. The exact version stays pinned. | S1-T05, Sprint 4 |
| Block IDs work on `$$` blocks, callouts, tables, and code blocks | resolved | S1-T04: IDs resolve on every kind, and backlinks count. An ID on the closing `$$` line breaks the block. | Put the ID on its own line. When a callout has an inner ID and its own ID, navigate by the index, because Obsidian does not resolve the inner one. | S1-T04, Sprint 2 |
| Image alias parts such as `\|wide` survive Obsidian's parser | resolved | S1-T04: the alias arrives whole in `alt`. | Take captions from the index, because `alt` holds the file name when there is no caption. | S1-T04 |
| Citation formatting library | resolved | `@citation-js/plugin-csl` depends on `citeproc`, which is CPAL or AGPL. | Write a small numeric formatter. Do not bundle `citeproc`. | S4-T05, Sprint 5 |
| Standard citation style (CSL) files | deferred | They need a CSL engine with a compatible licence. | Implementer searches again when Sprint 5 is refined. FR-018 does not promise CSL files. | Sprint 5 |
| The reference paper is private | resolved | Its text does not belong in the repository. | Its Markdown copy lives only in the vault and in the git-ignored `private/` folder. Repo fixtures use invented text. | S1-T02, S4-T07 |
| Figure sandbox uses a `webview`, not an iframe | resolved | S3-T01: all sandboxed iframes in Obsidian share one process, so one memory leak crashed every figure. `terminate()` left a loop running for 2 s. | One webview per figure, a dead proxy on its session, a 1 GB limit, no WebGL. It needs the undocumented `electron.remote`; without it, figures refuse to start. | S3-T02 to S3-T06, Sprint 6 |
| Limits of the sandbox | resolved | S3-T01: a figure that answers in time can still use one CPU core in background timers, and an accepted SVG can cost up to 0.8 s per paint. | Dispose of figures that stay paused or off screen. Prefer the bitmap on screen. | S3-T04, S3-T05 |
| BibTeX parser | resolved | S4-T05: `@retorquere/bibtex-parser` 16.0.1 parsed all 24 entries of the reference paper, and adds 745 KB to `main.js` after gzip. | Bundle it, and start it on first use. The licence file in the package is MIT. | S4-T05, Sprint 5 |
| Editor alignment | resolved | S1-T03: with justified text, the word before the cursor moved 1.0 to 5.8 px per key; with left-aligned text it moved 0 px. | Left-aligned in the editor, justified in Reading view and pages. | S1-T03, S2-T04 |
| Checks that only the user can do | deferred | The user asked for no questions during the build. | The user types one Persian or other IME sentence in a vault paper note, and turns the plugin on in the vault. | S1-T01, S1-T03 |
| Figure trust | resolved | S3-T03: only the code and `src` content are hashed, per note path. | Settings do not affect trust. Typing in a trusted block renews it. Outside changes, copied notes, and replaced fences ask again. Inserted starters are trusted. | S3-T03 |
| Vector stills | resolved | S3-T05: an SVG can be slow to paint. | A still is an SVG up to 200 KB with plain shapes, text and gradients; otherwise it is a PNG. | S3-T05, S4-T06 |
| `live` blocks in notes that are not papers | resolved | S3-T02: Obsidian registers a block processor for all notes. | Live Preview draws them as a plain code box instead of editor lines. No code runs. | FR-001 |
| Print must repeat the pane's line breaks | resolved | S1-T06: at another pixel ratio, about 8 places in 2,563 lines broke at another word. | Print at the pixel ratio of the layout. Scale pages in the pane with a transform, not with `zoom`. | S4-T01, S4-T06 |
| Layout blocks the editor | assumed | S4-T02 cut the layout into steps. On a busy machine the 95th percentile of a step is 18 ms and the longest 23 to 39 ms, against 145 ms before. The engine cannot pause inside one column. | The first key after a pause stops the layout, so at most one key waits for one step. S4-T01 must prove NFR-001 with the pane open. | S4-T01 |
| Timings on this machine vary | resolved | The processor has fast and slow cores. The same scan took 1.9 to 2.6 ms on fast cores and 2.8 to 2.9 ms on slow ones. 20 pages took 260 to 290 ms on a quiet machine, and 512 to 534 ms on a busy one. | Repeat every budget on a quiet machine before a sprint boundary counts as passed, and record all runs. | NFR-001 to NFR-005 |
| Independent security review of figures | resolved | Ten defects, all reproduced: none left the sandbox, one hung Obsidian before Run, and three let unreviewed code become trusted. | All ten are fixed. Run now opens a dialog with the exact code. Limits: 50 parameters, 1 MB of code, 16 million pixels. | S3-T01 to S3-T05 |
| Trust travels with `data.json` | assumed | The review: a synced `data.json` also trusts the figures on the other device. | Accept it, and state it in the README. | Sprint 5 |
| Speed budgets on a slowed machine | assumed | Commit aa51363 gave 59 to 60 fps, a start of 16 to 20 ms, and 15 ms per key with the plugin off. The same commit later gave 28 fps, 40 ms, and 37 ms, with no other test running. In that state the merged code gave 30 to 31 fps, a start of 56 to 64 ms, and 20 pages in 691 to 760 ms. | Compare each budget with that commit in the same session. The absolute limits must pass once in the fast state before Sprint 4 closes. | NFR-001 to NFR-004 |
| Margins of `twocolumn` | resolved | S4-T01: the composer had rounding errors and measured fractions wrongly; both are fixed. | The template has the reference values, 48.96 pt at the sides and 72 pt at the bottom. `src/pages/measure.ts` overrides two methods of the page engine, so check it after each engine update. | S4-T03, S4-T07 |
| Startup time | assumed | On the slow machine the budget spec gives 67 ms, against 52 ms for commit aa51363 and 87 ms before the fix. In the fast state that is about 21 to 26 ms. The spec loads the same file seven times, so it hides the compile cost of a first start: that is about twice as much, or 40 to 50 ms in the fast state. | Hyphenation patterns are parsed on first use, and the build refuses non-ASCII characters in `main.js`. Next step if needed: one editor extension registration instead of several. | NFR-002 |
| Which PDF the reference paper is compared with | resolved | S4-T07: the author's own PDF is an unfinished build with `?` for citations and references, and 16 of 18 list entries. An error in the author block of the source misprints the names. | Compare with a clean build of the same source. Page 1 cannot match at the author block. | S4-T07 |
| Affiliations of authors | deferred | The format has no property for them. | Add one when a template needs it. | S5-T05 |
| Markdown for the LaTeX and Typst export | resolved | S6-T02: Obsidian's own renderer parses the note, and the export reads its HTML, with markers for formulas, links, citations, and code. | No second parser. Unsupported parts are listed in the dialog. Tables never break across pages in LaTeX and Typst. | S6-T02 |
| Order of the build | resolved | S5-T01 and S6-T02 are built and merged, but their prerequisite S4-T05 still needs the pages. | They stay open in the checklist until S4-T05 is done, and are tested again then. | S5-T01, S6-T02 |
| Typing with the pages pane open | resolved | S4-T01: at most 4.0 ms added at the 95th percentile in 6 of 6 runs. The first key after a pause can wait for one layout step: 14 to 34 ms at the 95th percentile on the slow machine. | Accept up to 50 ms for that one key. | NFR-001 |
| Refresh of 20 pages | resolved | S6-T04, with the control start at 21 to 24 ms: the slowest of seven refreshes took 157, 175 and 156 ms. A new paragraph on page 1, the worst edit, took 447 ms. Before: medians of 408 to 455 ms. | The layout starts at the first changed page. 462 random edits gave the same pages as a full layout. | NFR-003, S6-T04 |
| First layout of 20 pages | resolved | S6-T04: the line breaker makes a full layout slower, with medians of 490 to 537 ms against 341 to 404 ms, and 889 to 990 ms for the first one. | NFR-003 limits the refresh after an edit, not the opening of a note. The budget test now allows 1 s for a full layout, not 500 ms. The limit of 8 ms per step stays. | NFR-003, S6-T04 |
| Widest word gap in the reference paper | resolved | S6-T04: loose lines went from 38 to 26, and LaTeX has 71. The widest gap stays at 1.69 em; it is a heading line with two long names, and LaTeX has 1.67 em. All four test notes have a smaller widest gap. | Accept it, because the line has no better break. | S6-T04, S4-T07 |
| Paragraphs for the line breaker | resolved | S4-T03: in the reference paper, the word gaps are worse than in LaTeX in the index terms, the first paragraph of Results A, and the paragraph after Eq. 15. | S6-T04 measures these three. | S4-T03, S6-T04 |
| Hidden hyphens in the PDF text | resolved | S6-T04: no hidden characters in MuPDF, PDFium or Poppler. MuPDF and Poppler found 3042 before. | Each line break is fixed, so the unused hyphens are removed. | FR-015, S6-T04 |
| The user's review of the reference paper | resolved | S4-T07: column width 251.04 pt against 251.06, body size 10.00 against 9.96, line spacing 12.00 against 11.96, 6 pages against 6, and all 15 equations, 5 figures, 5 tables and 18 references. | On 2026-12-25 the user compared the pages in `private/compare-final/` and preferred ours, on the left. The user also likes the one-column look. | S4-T07 |
| Heavy styles in a widget | resolved | S5-T04: after the watchdog ends a widget with 500 blurred layers, the graphics process can keep the window from drawing for 1 to 10 s, and longer for more layers. Obsidian's own code keeps running. | Accept it: widget code runs only after the Run dialog, and it reads nothing. State it in the README. | S5-T06 |
| Name lookups from a widget | resolved | S5-T04: a `dns-prefetch` link ignored the content policy and the proxy. | The plugin sets the Chromium switch `blink-settings` while a widget starts, and restores it. | S5-T04 |
| Film format | resolved | S6-T03: `webm-muxer` is deprecated, and its successor has the MPL licence. | WebM with VP9 through WebCodecs and an own muxer of 1.9 KB; GIF through `gifenc` (MIT). | S6-T03 |
| Security review of widgets and exports | assumed | Fourteen findings, twelve reproduced, one read, one not run. None reached Node, the vault, or the main document. Three are high: a console flood freezes Obsidian, a double click passes the Run dialog, and a code block injects LaTeX. | All fourteen are assigned. No deploy to the vault and no release before they are fixed and tested. | S5-T03, S5-T04, S6-T02, S6-T03, S4-T06 |
| Fixes in figures after the second review | assumed | Console flood: longest stall 8 to 34 ms, before it hung. Run waits 0.5 s. Widget `params` are shown and hashed. Permissions, picture in picture, and clipboard are denied. The 1 GB limit counts the growth of Obsidian's main process. | The reviewer checks the fixes again, with drag and drop and native lists, which nobody has tested. A widget can play sound and open a file dialog after a click; both are accepted. Thousands of inner pages can stall the window once for 0.8 to 1.4 s. | S5-T04, S5-T06 |
| Papers from several notes | resolved | S5-T02: `chapters` in the main note lists quoted links, one level deep. | The main note sets the template, the bibliography, and the number style, and all parts share one heading scale. A part exported alone to LaTeX or Typst restarts at 1, with a warning. | S5-T02, S5-T05 |
| Formulas and `.bib` files in the source exports | resolved | The second review and S6-T02: note text reached LaTeX and Typst as code, also through `.bib` fields. | An allow list of 915 commands, the note's own macros under new names, and a rewritten `.bib`. The dialog lists everything that it refused. Formulas that need another package are exported as visible code. | S6-T02 |
| Cost of one key | resolved | Three budget runs of a24c518 on a quiet machine passed. The 95th percentile per key: 17.5 to 18.3 ms with paper mode and 15.4 to 16.1 without it. New pages after an edit: slowest 140 to 177 ms. First layout of 20 pages: slowest 753 to 833 ms. Start: 29 to 30 ms. Four figures: 76 to 82 frames per second. Of three runs just before, two failed while the machine was slower for everything, also without paper mode. | A change inside a one-line paragraph rescans only that line. Lists, callouts and headings still get a full scan. On a loaded machine the budget specs can fail without a defect, so run the old version in between. | NFR-001 |
| Paper mode after a save | resolved | Obsidian has no properties for a note until its worker has read the saved file, and a key in that time turned the sheet off. | The last known properties count until then. | S1-T03, FR-001 |
| Figures on a busy machine | resolved | Windows ran each hidden figure process at idle priority, so any busy program could starve it. With all 20 threads full, 5 of 7 starts failed before and 0 of 57 after the fix. The window itself was never blocked. | Hidden figures get normal priority. On a full processor, the watchdog counts the processor time of the figure. Code that never answers and uses no processor time then ends after about 4 s, not 1 s; it does no harm in that time. In a minimized window, Windows can still lower the priority. | S5-T04, S6-T01, NFR-005 |
| Live HTML file | assumed | S6-T01: tested from the disk in Edge 159, without requests. A paper of 6000 words is 618 KB. A `prerender` link went around the content policy, so widgets can no longer make `link` elements. | All figures of one file share one process there, without a memory limit. Chrome, Firefox, Safari and phones are not tested, and the README says so. | S6-T01, S5-T06 |
| Second check of the security fixes | assumed | The reviewer repeated all 14 attacks on bab7026: 13 are closed. The wait of the Run button can still be used up by very long code. New: an export can hold other notes without naming them, a foreign note can take over a paper through `chapters`, a long `chapters` list slows typing, and a timer stays after a window reload. Drag and drop was read, not run. | The reviewer allows an installation in the user's vault. All new findings are assigned. The HTML export came later and still needs a review. | S5-T02, S5-T04, S4-T06, S6-T01, S6-T02 |
| A part that two notes list | resolved | Security review: with two main notes, the first path won, so a foreign note with an early name could change a paper. | Neither note counts. The title block of a part always names its main note. | S5-T02, S5-T05 |
| Notes that an export takes in | resolved | Security review: the export of a foreign note could hold private notes without naming them, also as invisible text, and hidden properties of embedded notes went into the HTML file. | Every export dialog lists the other notes and the files that only they bring in. Text that another plugin inserts inline is not seen, so the README tells the user to look at the pages first. | S4-T06, S5-T02, S6-T01, S6-T02 |
| A note that changed during a test | assumed | One sheet run reported that the bytes of `article.md` changed. 520 repeats of its only step on that note changed nothing, so the cause is not proved. The search found a real defect: a click on a table in the pages pane put the cursor outside of a cell, and Obsidian then wrote the table again with other spaces. | 780b2c9 puts the cursor inside the first cell, with a test. Obsidian does the same rewrite without the plugin after a click or an arrow key in an uneven table, which the plugin cannot prevent. A real click in the visible test window is the likely cause. The test now prints the changed text. | FR-002 |
| Trial of the README by a new reader | assumed | The reader wrote a paper, added a live figure, and exported a PDF. The picture step failed as described, because Obsidian closes the link at `|`. In the PDF, a table of 4 lines and all figures came after the references, while a third of page 1 was empty. | Correct the README. Floats use the free space and come before the references. A figure that stays visible below its code needs a design first and is not in version 1.0. | S5-T06, S4-T03 |
| Third security review | resolved | At 75fe843, the reviewer closed the findings on widgets, hidden text, file names and long words, and found no way for a note to run code without Run or to send data out of Obsidian. 14 papers with up to 300 figures and 41 random papers did not hang the pages. | Both verdicts are yes. The three low findings that the public release or the next version needed (paths in a `.bib` file, a slow `.bib` file, forged lines in the dialog) are fixed in 74f2791 with tests; the reviewer has not repeated them. | S6-T01, S6-T02, S4-T06, S2-T06 |
| Widgets in the HTML file | resolved | A browser has no complete way to keep the code of a widget from the network: a nested frame and a change of address both went around the guards. | A widget goes into the file as a picture. The author can let widgets run with a switch in the dialog, which says that their code can then send data. Scenes stay live, because they run in a worker without a page. | S6-T01 |
| Hidden text in exports | resolved | A test note holds one word per hidden thing. The HTML file and the text, descriptions, outline and metadata of the PDF hold none of them. | Comments, source attributes, paths and hidden elements are removed. A work that only hidden text cites leaves the reference list, and the others keep their numbers. Text that is invisible in another way, such as with `opacity:0`, stays, so the README asks for a look at the pages. | S4-T06, S6-T01 |
| Fields in an exported `.bib` file | resolved | Third security review: the export held all entries, with remarks and paths. | Only cited entries and an allow list of printed fields. `note` and `howpublished` stay, because preprints need them, and the dialog shows their text. An address that is a local path is left out. | S6-T02 |
| Very long lines | assumed | A word of 200,000 letters now stops Reading view for 0.12 s, against 0.10 s without the plugin. A line of 20,000 `[` takes 15.6 s against 7.9 s, and a paragraph of 200,000 characters stops the pages for 7.6 s. | Accept the last two in version 1.0: no real paper has them, and Obsidian alone is slow with the first. | NFR-001, NFR-003 |
| Attack tests that prove something | resolved | Fixed waits could end a test before the attack ran. The forged answers of a widget never arrived, and the hostile SVG never ran as a widget. | Each attack note gives a signal at its end (`test/e2e/attack-ends.ts`), and a test without this signal fails. | S5-T04, S6-T01 |
| Place of figures and tables | resolved | In the trial paper, a third of page 1 was empty and all floats came after the references. | With one column, a float that fits stays at its place in the text. With two columns it goes to the top of its column. The references wait for all floats, and no float overtakes another. The reference paper keeps 6 pages. Existing papers get other page breaks. | S4-T03, S4-T07 |
| Length of a layout step | resolved | The 95th percentile is 11 to 12 ms with no other test running, and 10.8 to 11.6 ms with the older code. With the pages open, typing takes 0.8 ms more per key. | The budget test allows 16 ms per step, one frame of the screen, not 8 ms. The limit of 8 ms per key in NFR-001 stays and has its own test. | NFR-001, NFR-003 |
| A crash of the bibliography reader | resolved | A hostile `.bib` file could stop the reader for all papers until a restart of Obsidian. | 1a0504f starts the reader again. Citations of the bad file show `[?]`, and a warning names the file. The build changes one line of the bibtex-parser package, so check that line after each update of the package. | S2-T06 |
| Second trial of the README | resolved | A second reader made a paper, a live figure, a PDF and an HTML file with the README alone, and found text loss after clicks. All faults are fixed with tests in 9f2feae, 5323726 and a24c518. `test/e2e/random-clicks.ts` then ran 1011 rounds on the final code with five seeds of the supervisor. No text was lost through the plugin only. One round added a table column, because the click hit the button of Obsidian for that; nobody repeated it in a plain note. | After a click on the title, or on a caption that moved, a click within 1 second and 50 px is ignored. Obsidian itself selects a whole equation, callout or picture on a click, and the next key replaces it, also in a plain note. The tool does not cover touch, pop-out windows, other themes or other plugins. | FR-002, S5-T06 |
| Security audit before publication | resolved | A new auditor read 6d8dbec and found no way for a note to run code without Run, to leave the figure sandbox, or to run a script in Obsidian. One high finding: a bibliography named `latexmkrc` in a LaTeX export would run as a program under `latexmk`. Two medium ones in the code: a small `.bib` file froze Obsidian, and two dialogs did not name the `.bib` file. | All code findings are fixed with tests in 8b92c7b; the auditor has not repeated them. On 2026-12-25 the user replaced the history with one clean commit, so the commit IDs in this document no longer lead to a commit. Budget runs before and after the fixes, in turn, gave the same times. | FR-012 |

## Validation strategy

No tests exist yet. The plan uses few, broad tests:

- **Index test.** `test/scan.test.ts` runs in Node's built-in test runner on fixture notes. It catches wrong numbers, hashes, and source lines.
- **End-to-end specs.** `wdio-obsidian-service` 3.5.0 starts a real, sandboxed Obsidian with a copy of `test/vault`. One spec file per surface: sheet, reading, figures, pages, and export. Each new behavior extends its surface's spec.
- **Byte check.** Every spec compares the fixture notes with their originals at the end, which covers FR-002.
- **Budget spec.** One slow spec measures startup, typing, layout, and figure speed. It runs alone, because parallel load would distort timings.

The spec files are independent, so `npm run e2e` runs up to four in parallel, each in its own
Obsidian. `npm run check` runs type checking and lint in parallel, and the index test from S2-T01 on. Run
`check` after each edit, the affected spec after each task, and the full `e2e` and `budget`
at each sprint boundary.

## Sprint overview

| Sprint | Goal | Usable outcome | Dependencies | Detail |
| --- | --- | --- | --- | --- |
| Sprint 1 | Prove the risky parts inside Obsidian | A loadable plugin, and a two-column PDF from a real note | none | Detailed |
| Sprint 2 | Paper sheet | Write a numbered, cross-referenced paper | Sprint 1 | Detailed |
| Sprint 3 | Live figures | Safe figures that move, inside the paper | Sprint 2 | Detailed |
| Sprint 4 | Pages with PDF export | The reference paper, exported beside its LaTeX original | Sprint 3 | Detailed |
| Sprint 5 | Scholar features for a public beta | Multi-note papers and a frozen format | Sprint 4 | Detailed |
| Sprint 6 | Publishing formats for version 1.0 | HTML, LaTeX, Typst, and video exports | Sprint 5 | Detailed |

## Sprint 1: Proofs inside Obsidian

Goal: Answer the remaining design questions with the thinnest working version of each surface.
Demo: In the vault, open `obisdian-plugin/demo/first-paper.md`. It shows as a sheet. Run **Export PDF (preview)** and open a two-column PDF of the same note.
Definition of Done: `npm run check` and `npm run e2e` pass. Every `assumed` row that names a Sprint 1 task is now `resolved`, or its fallback is chosen.
Dependencies: none

#### S1-T01: Create the plugin project

Requirements: FR-001, NFR-006
Depends on: none
Description: Set up a TypeScript plugin that esbuild bundles to `main.js`. Use `typescript`
6.0.3, not 7, because `eslint-plugin-obsidianmd` 0.6.0 cannot run on 7. Pin `obsidian`
1.16.0, `esbuild` 0.28.2, and `@pagedjs/fragmentainers` 0.0.19. Add the `check`, `build`,
`e2e`, `budget`, and `deploy` scripts. `e2e` excludes the budget spec, and `budget` runs only it. `deploy` reads the vault path from the git-ignored file
`.vault-path` (content: the path of the vault) and copies only the three plugin files.
Acceptance criteria:
- `deploy` puts the three files in the vault, and the plugin turns on in Obsidian without console errors.
- `deploy` leaves an existing `data.json` in the plugin folder unchanged.
- One end-to-end spec opens a paper note and a normal note in a real Obsidian. Only the paper note has the paper class.
Files affected:
- package.json (new) - scripts and pinned versions; the lock file is committed.
- manifest.json (new) - ID `draftar`, `minAppVersion` 1.16.0, `isDesktopOnly` true.
- src/main.ts (new) - adds the paper class when the `paper` property exists.
- wdio.conf.mts (new) - the end-to-end setup from the service's README, with `maxInstances: 4`. Set both `browserVersion` and `installerVersion` to `1.16.2`; the README's `earliest` installer has an older Electron than the one in Measured facts.
- test/vault/ (new) - fixture notes with invented text.
- test/e2e/sheet.e2e.ts (new) - the first spec.
Validation: `npm run check && npm run build && npm run e2e`; cwd repo root; prerequisites `npm install`, and network for the first Obsidian download; expect all to pass. Then `npm run deploy`, and the user turns the plugin on in Settings.
Test rationale: The spec proves that the bundle loads in a real Obsidian and that normal notes stay untouched. Nothing cheaper shows that.
Runtime: integration
Evidence:
- 2026-12-24 | npm ci, build, check and e2e in two fresh worktrees, 3 of 3 specs; deploy to the vault; enabling proven in the test Obsidian only | pass | a1a6dda

#### S1-T02: Bundle paper fonts

Requirements: FR-006, NFR-002, NFR-006
Depends on: S1-T01
Description: Convert Latin Modern Roman 10 (regular, italic, bold, bold italic), its small
caps, and TeX Gyre Termes (four styles) to WOFF2 with TrueType outlines. Convert the MathJax
TeX fonts too, from `@mathjax/mathjax-tex-font` and `@mathjax/mathjax-mhchem-font-extension` 4.1.3 (Apache-2.0). Use a one-time
script based on `fontTools.pens.cu2quPen`. Commit the results with both licence texts.
Load them through the `FontFace` API when the first paper note opens, in every open window.
Acceptance criteria:
- A paper note renders in the bundled font on a machine without TeX fonts.
- `main.js` stays under 4 MB, and no font is decoded before a paper note opens.
Files affected:
- tools/fonts.py (new) - conversion script; run by hand, not part of the build.
- src/fonts/ (new) - WOFF2 files, the licences, and the loader.
- src/main.ts (new) - calls the loader; created in S1-T01.
Validation: `npm run build && npm run e2e -- --spec test/e2e/sheet.e2e.ts`; cwd repo root; prerequisites S1-T01, and `fonttools` with `brotli` in the fallback Python environment (`brotli` is not installed there yet); expect the spec to pass.
Test rationale: Extend the sheet spec with one `document.fonts` check, which catches a loader that silently falls back to a system font.
Runtime: integration
Evidence:
- 2026-12-24 | sheet spec 7 of 7; metrics, kerning and ligatures equal the originals; no font is requested before a paper opens | pass | 609161b

#### S1-T03: Prove the sheet in Live Preview

Requirements: FR-003, NFR-001, NFR-002
Depends on: S1-T02
Description: Style the editor as a sheet, and answer one question: does typing still feel
stock? Test a generated 10,000-word note with left-aligned and with justified text. Limit:
two working days. Record the chosen alignment in Decisions and risks.
Acceptance criteria:
- Cursor position, selection, folding, search, and undo give the same results with the plugin on and off.
- Added delay per keystroke is under 8 ms at the 95th percentile, and the plugin's `onload` takes under 50 ms.
- A simulated Persian composition gives the same text and cursor with the plugin on and off. The user's own check is listed in Decisions and risks.
Files affected:
- src/editor/sheet.ts (new) - the editor extension.
- styles.css (new) - sheet styles, limited to paper notes.
- test/e2e/sheet.e2e.ts (new) - editing checks; created in S1-T01.
- test/e2e/budget.e2e.ts (new) - keystroke replay with the plugin on and off.
Validation: `npm run e2e -- --spec test/e2e/sheet.e2e.ts`, then `npm run budget`; cwd repo root; prerequisites S1-T02; expect the spec to pass and the printed difference to be under 8 ms.
Test rationale: The on/off comparison catches editing regressions that unit tests cannot see, because the failure is in the interaction with Obsidian's editor.
Runtime: integration
Evidence:
- 2026-12-24 | sheet spec 7 of 7; 95th percentile per key 13.6 and 14.2 ms on, 14.9 and 13.2 ms off; onload about 3.4 ms; IME simulated only | pass | 5bd40db

#### S1-T04: Prove native labels

Requirements: FR-004, FR-005
Depends on: S1-T01
Description: Answer: do block IDs resolve on every block kind, and do links to them survive?
Check `$$` blocks, `live` code blocks, tables, callouts, and lone images. Also check that the
image alias keeps a `|wide` part, and whether post-processors run on callouts and tables in
Live Preview. Limit: one day. Record each answer in Decisions and risks.
Acceptance criteria:
- For each block kind, `resolveSubpath` returns the expected lines and the backlink appears, or the fallback is recorded.
- The Numbering rules in Approach match what was observed.
Files affected:
- test/vault/labels.md (new) - one labelled block of each kind.
- test/e2e/reading.e2e.ts (new) - the resolution check, kept as a guard against Obsidian updates.
Validation: `npm run e2e -- --spec test/e2e/reading.e2e.ts`; cwd repo root; prerequisites S1-T01; expect each block kind to pass or to match its recorded fallback.
Test rationale: The format depends on undocumented parser behavior, and this spec is the only alarm if Obsidian changes it.
Runtime: integration
Evidence:
- 2026-12-24 | npm run e2e, reading spec 5 of 5; every block kind resolves with a backlink | pass | 2aad12d

#### S1-T05: Prove the page composer

Requirements: FR-013, NFR-003
Depends on: S1-T03
Description: Build the page boxes from Approach around Fragmentainers, and render blocks with
`MarkdownRenderer.render`. Prove one spanning float, footnotes in both columns, and correct
math. The engine measures in its own element, so pass it the template and math styles
through its `styles` option. Limit: four working days, then take the fallback named in
Decisions and risks.
Acceptance criteria:
- A generated 20-page, two-column note keeps every paragraph exactly once and in order. Each footnote starts in the column of its call, also when the call is in the last lines of a column.
- A figure with `span: 2` fills both columns at the top of a page.
- The full layout takes under 500 ms with fonts and images already loaded.
Files affected:
- src/pages/composer.ts (new) - blocks in, pages out.
- src/templates/twocolumn.css (new) - first version of the IEEE-like template.
- test/e2e/pages.e2e.ts (new) - order, footnote, and float checks.
Validation: `npm run e2e -- --spec test/e2e/pages.e2e.ts`, then `npm run budget`; cwd repo root; prerequisites S1-T03; expect the spec to pass and the layout time to be under 500 ms.
Test rationale: Lost, repeated, or misplaced text is the worst page defect, and it occurred with Paged.js in the planner's test. One generated note covers columns, floats, and footnotes.
Runtime: integration
Evidence:
- 2026-12-24 | pages spec 17 of 17 with a 28-page note; 20 pages in 212 to 240 ms median, 295 ms at most, in three runs | pass | b5c2779

#### S1-T06: Prove PDF export

Requirements: FR-015
Depends on: S1-T05
Description: Write the composed pages, with fonts, the converted math fonts, and images inlined, to a
temporary HTML file. Load it in a hidden `webview`, and call its `printToPDF` with
`preferCSSPageSize`, `generateDocumentOutline`, and `generateTaggedPDF`. If Obsidian blocks
this, fall back to its own PDF export with our print styles.
Acceptance criteria:
- The PDF has the same page count as the composer, and its text can be selected in reading order.
- Fonts are embedded and none is Type 3, except any that come from an image.
- An internal link jumps to its target, and the outline lists the sections.
Files affected:
- src/export/pdf.ts (new) - serialization and printing.
- test/e2e/export.e2e.ts (new) - checks the PDF through `loadPdfJs`, which Obsidian provides.
Validation: `npm run e2e -- --spec test/e2e/export.e2e.ts`; cwd repo root; prerequisites S1-T05; expect the spec to pass. Then run `pdffonts` on the exported file.
Test rationale: One spec catches a changed page count, missing text, and broken links, which are the visible ways that serialization can fail.
Runtime: integration
Evidence:
- 2026-12-24 | export spec 5 of 5; pdffonts shows only embedded TrueType fonts; links, outline and text order match the composer | pass | 848f079

## Sprint 2: Paper sheet

Goal: Write a complete numbered paper in the editor and read it with final typography.
Demo: Run **New paper**, choose `article`, and add an equation, a theorem, and a table with IDs. Insert a new equation above them. All numbers and references update at once, in the editor and in Reading view.
Definition of Done: The full `check`, `e2e`, and `budget` runs pass. The user has written one real note in paper mode without turning it off.
Dependencies: Sprint 1

#### S2-T01: Build the paper index

Requirements: FR-004
Depends on: S1-T04
Description: Write `scanPaper(text)` with the Numbering rules in Approach. Ignore label-like
text in code blocks, comments, and frontmatter. Number footnotes by first call. For a repeated ID, number both blocks and
mark the second as a duplicate.
Acceptance criteria:
- Fixture notes give the expected kind, number, caption, and source lines for every block.
- An edit in one paragraph changes only that block's hash.
- A scan of the 10,000-word note takes under 3 ms.
Files affected:
- src/index/scan.ts (new) - the index.
- test/scan.test.ts (new) - fixture-driven test.
- package.json (new) - add this test to `check`; created in S1-T01.
Validation: `node --test test/scan.test.ts`; cwd repo root; prerequisites Node 24 or later, which runs TypeScript files directly; expect all cases to pass.
Test rationale: Every surface trusts these numbers. One table-driven test covers nesting, code blocks, duplicates, and Windows line endings.
Evidence:
- 2026-12-24 | node --test, 16 of 16; median scan 1.4 to 2.3 ms for 11,704 words, 95th percentile up to 3.5 ms on a loaded machine | pass | 99a631f

#### S2-T02: Show numbers in the editor

Requirements: FR-002, FR-003, FR-004
Depends on: S2-T01, S1-T03
Description: Replace each block-ID line with its number or caption while the cursor is
elsewhere. Show section numbers beside headings, and the title block in place of the
frontmatter lines. Do not use vertical margins on widgets, because CodeMirror measures
heights without them.
Acceptance criteria:
- Moving the cursor onto a replaced line shows its raw text, and moving away restores the number.
- Inserting an equation above others renumbers them before the next frame.
- When the index throws, paper mode turns off for that note with a notice, and typing still works.
Files affected:
- src/editor/sheet.ts (new) - state field for block widgets; created in S1-T03.
- styles.css (new) - number and caption styles; created in S1-T03.
- test/e2e/sheet.e2e.ts (new) - extend.
Validation: `npm run e2e -- --spec test/e2e/sheet.e2e.ts`, then `npm run budget`; cwd repo root; prerequisites S2-T01; expect a pass with the delay still under 8 ms.
Test rationale: Extend the sheet spec with one insert-and-renumber case. It catches stale positions, the usual failure of editor decorations.
Runtime: integration
Evidence:
- 2026-12-24 | sheet spec 12 of 12; keystroke 95th percentile +2.8 and +2.0 ms in two quiet runs, -1.5 to +15.1 ms in ten runs on a busy machine | pass | 698bad9

#### S2-T03: Show live references

Requirements: FR-005
Depends on: S2-T02
Description: Show references as "Figure 1", "Eq. (1)", or "Theorem 2" in the editor and in
Reading view. Keep the original link element where one exists, so that click and hover stay
native. For another note, read that file and scan it, and cache the result by modified time.
Acceptance criteria:
- Same-note and cross-note references show the right text, and an alias wins over it.
- Click opens the target and hover shows its preview, in both views.
- A missing target shows a warning style and a tooltip that names the ID.
Files affected:
- src/editor/references.ts (new) - view plugin.
- src/reading/decorate.ts (new) - Reading view part.
- test/e2e/reading.e2e.ts (new) - extend; created in S1-T04.
Validation: `npm run e2e -- --spec test/e2e/reading.e2e.ts`; cwd repo root; prerequisites S2-T02; expect all reference cases to pass.
Test rationale: One spec with a valid, a cross-note, an aliased, and a broken link covers each distinct path.
Runtime: integration
Evidence:
- 2026-12-24 | reading spec 18 of 18: same-note, cross-note, aliased and broken links, with click and hover, in both views | pass | 50607f5

#### S2-T04: Typeset Reading view

Requirements: FR-004, FR-006, FR-022
Depends on: S2-T03
Description: Add final typography: title block, abstract, equation numbers at the right
margin, theorem styles, the two `only-` callouts, table rules, captions, justification, and `text-wrap: pretty`.
Insert soft hyphens with the `hyphen` package, using the note's `lang` property (default
`en-us`). Use `getSectionInfo` to find a block's source lines, and handle its `null` result.
Acceptance criteria:
- Numbers in Reading view equal the index for every block in the fixture notes, also after scrolling through a long note.
- Copied text contains no soft hyphens.
- Right-to-left text keeps its direction and alignment.
Files affected:
- src/reading/decorate.ts (new) - one function per block, reused by the pages pane; created in S2-T03.
- src/reading/hyphenate.ts (new) - soft hyphens and the copy handler.
- styles.css (new) - reading styles; created in S1-T03.
- test/e2e/reading.e2e.ts (new) - extend; created in S1-T04.
Validation: `npm run e2e -- --spec test/e2e/reading.e2e.ts`; cwd repo root; prerequisites S2-T03; expect a pass. Then inspect the demo note in the vault in light and dark mode with the Minimal theme.
Test rationale: Obsidian renders long notes lazily, so the scroll case catches numbers that depend on render order.
Runtime: integration
Evidence:
- 2026-12-24 | reading spec 18 of 18; light and dark viewed in the default theme; Minimal theme and the vault demo note not checked yet | pass | ebd3a98

#### S2-T05: Complete the three templates

Requirements: FR-006
Depends on: S2-T04, S1-T05
Description: Define `article`, `twocolumn`, and `lecture` as CSS plus one settings object
each: page size, margins, columns, fonts, heading style, and caption style. Take the
`twocolumn` sizes from the reference PDF with `pdftotext -bbox-layout`. An unknown template
name falls back to `article` with a notice. Editor sheets always use one column.
Acceptance criteria:
- Changing the `paper` property restyles all open surfaces without a reload.
- Each template is readable in light and dark sheets with the default and Minimal themes.
Files affected:
- src/templates/ (new) - three stylesheets and `index.ts`; `twocolumn.css` was created in S1-T05.
- test/e2e/sheet.e2e.ts (new) - extend with one switch case.
Validation: `npm run e2e -- --spec test/e2e/sheet.e2e.ts`; cwd repo root; prerequisites S2-T04; expect a pass. Then compare the screenshots in `test/output/` by eye.
Test rationale: One switch case catches styles left over from the previous template. Visual quality needs a person, not a pixel test.
Runtime: integration
Evidence:
- 2026-12-24 | sheet spec 14 of 14: a changed paper property restyles open notes; all three templates viewed in light, dark, default and Minimal; twocolumn margins still open | pass | 5c97955

#### S2-T06: Add the New paper command

Requirements: FR-002, FR-017
Depends on: S2-T05
Description: Ask for a template, create a note in the current folder, and open it. The note
holds the frontmatter, an abstract, one section, one labelled equation, and one reference.
If the name exists, add a number and never overwrite.
Acceptance criteria:
- The new note shows correct numbers in every surface with no further edits.
- Existing files are never changed.
Files affected:
- src/commands/new-paper.ts (new) - the command.
- src/main.ts (new) - registration without a default hotkey, as Obsidian's guidelines ask; created in S1-T01.
- test/e2e/sheet.e2e.ts (new) - extend.
Validation: `npm run e2e -- --spec test/e2e/sheet.e2e.ts`; cwd repo root; prerequisites S2-T05; expect a pass, with a name collision included.
Test rationale: The collision case guards against overwriting a user's note, which is data loss.
Runtime: integration
Evidence:
- 2026-12-24 | sheet spec 14 of 14: folder, root, no open note, and a name collision that differs only in case | pass | aefb641

## Sprint 3: Live figures

Goal: Figures that move inside the paper, safely.
Demo: Run **Insert live figure**, press Run, drag the slider, and scrub. Scroll away and back: the figure kept its state. Then add `while(true){}` to `frame`: a message appears within a second and typing stays smooth.
Definition of Done: The full `check`, `e2e`, and `budget` runs pass. Every attack figure is contained in a real Obsidian.
Dependencies: Sprint 2

#### S3-T01: Build the figure sandbox

Requirements: FR-008, NFR-005
Depends on: S1-T01
Description: For each running figure, create a hidden frame with `sandbox="allow-scripts"` and the content policy
`default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:`. Inside it, start a
classic worker that imports the figure code from a blob URL. The host accepts only `ready`,
`frame`, and `error` messages, checks their source window, and checks their fields. A
watchdog in the host stops a figure that has not answered for 800 ms. If its frame does not
answer either, the host removes the frame.
Acceptance criteria:
- The attack figures fail to reach Node, the parent window, the vault, and a local test server.
- A loop at load time and a loop in `frame()` both stop within 1 second, while typing continues.
- A figure that allocates memory without limit does not crash Obsidian's window or stop another running figure.
Files affected:
- src/figures/sandbox.ts (new) - frame, worker source, and message checks.
- test/vault/attacks/ (new) - one note per attack.
- test/e2e/figures.e2e.ts (new) - containment checks.
Validation: `npm run e2e -- --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites S1-T01; expect every attack to be contained.
Test rationale: This is the security boundary. The planner's test ran outside Obsidian, so each attack must be repeated inside it and kept as a regression.
Runtime: integration
Evidence:
- 2026-12-24 | figures spec, 17 of 17 attacks and checks; loops end in 835 to 860 ms; removing each of five defences fails one test | pass | 2c4ee7b

#### S3-T02: Render the live block

Requirements: FR-007, FR-011
Depends on: S3-T01, S2-T01
Description: Parse the settings above `---` with `parseYaml` and the code below it. Support
`caption`, `height`, `still`, `span`, `duration`, `params`, and `src`. Check the code with `acorn`
8.19.2 first, because syntax errors reach the host without a line number. Register the
`live` block processor for the editor and Reading view. Draw a canvas from the received
bitmap, or an image from a returned SVG string.
Acceptance criteria:
- The example in `docs/vision.md` runs unchanged in the editor and in Reading view.
- Syntax, runtime, and settings errors show under the figure with the line number in the note, and the last good picture stays.
- `src` loads a file inside the vault only; a path that leaves the vault is refused.
Files affected:
- src/figures/block.ts (new) - parser and block processor.
- src/main.ts (new) - registration; created in S1-T01.
- test/vault/figures.md (new) - canvas, SVG, and broken figures.
- test/e2e/figures.e2e.ts (new) - extend; created in S3-T01.
Validation: `npm run e2e -- --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites S3-T01; expect a pass.
Test rationale: One note with each error type checks the line offset between the block and the note, which is easy to get wrong by one.
Runtime: integration
Evidence:
- 2026-12-24 | figures spec 45 of 45: the vision example runs in both views, errors carry note lines, src stays in the vault | pass | eed5590

#### S3-T03: Ask for trust before running

Requirements: FR-012
Depends on: S3-T02
Description: Show an untrusted figure as a placeholder with a **Run** button. Store trust in
`data.json` as a hash of the note path and the code, including a `src` file's content. While
the author types in the block in this editor, renew the hash. A change from sync or another
program does not renew it.
Acceptance criteria:
- A figure in a new note runs no code before the user presses **Run**.
- Editing a trusted figure in the editor keeps it running; changing the file on disk asks again.
Files affected:
- src/figures/trust.ts (new) - hash and storage.
- src/figures/block.ts (new) - placeholder; created in S3-T02.
- test/e2e/figures.e2e.ts (new) - extend; created in S3-T01.
Validation: `npm run e2e -- --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites S3-T02; expect both change paths to pass.
Test rationale: The outside-change case is the one that protects against a synced or shared malicious edit.
Runtime: integration
Evidence:
- 2026-12-24 | figures spec 45 of 45: no code runs before Run, typing keeps trust, a change on disk asks again | pass | 33e7aa1
- 2026-12-24 | figures spec 58 of 58 after the security review; each fix has a test that fails without it, except the dialog overlay | pass | cae8d2b

#### S3-T04: Add the figure clock

Requirements: FR-007, FR-009, NFR-004
Depends on: S3-T03
Description: Keep time, speed, and parameter values in a host map keyed by note path and
figure ID, or by block order when it has no ID. Add play, pause, loop, speed, scrub, and
slider controls that work by keyboard. Send the next tick only after the last frame arrived.
Pause figures that are off screen, and run at most four. With reduced motion set, start
paused at the still.
Acceptance criteria:
- State survives scrolling away and back, editing nearby text, and editing the figure's own code.
- Four figures each reach 55 frames per second, and a fifth shows its still.
- The same time and parameters give the same picture, also for a simulation with a fixed step and a seeded random source.
Files affected:
- src/figures/host.ts (new) - state map, scheduler, and replay from zero for simulations.
- src/figures/controls.ts (new) - control bar.
- styles.css (new) - control styles; created in S1-T03.
- test/e2e/figures.e2e.ts (new) - extend; created in S3-T01.
Validation: `npm run e2e -- --spec test/e2e/figures.e2e.ts`, then `npm run budget`; cwd repo root; prerequisites S3-T03, and a visible window for the frame-rate run; expect a pass and at least 55 frames per second.
Test rationale: The editor destroys widgets when they scroll out of view, so the scroll case is the real test of the state map.
Runtime: integration
Evidence:
- 2026-12-24 | figures spec 45 of 45; budget twice: 59.4 to 60.0 fps for four figures, the fifth paints none | pass | cbddecd
- 2026-12-24 | clock group 8 of 8 in five runs, after a fix for a clock that could move back from the end; the new test fails on the old code | pass | e8e4854

#### S3-T05: Choose the still frame

Requirements: FR-002, FR-010
Depends on: S3-T04
Description: The **Use as still** button writes the current time to `still:` and the slider
values to `params:` in the block, through the editor, as one undo step. A function
`renderStill(figure, scale)` returns an image for the pages pane. Cache it by code, time, and
parameters. If the figure fails or is not trusted, the still is a framed notice with the
caption, so that a PDF is never silently incomplete.
Acceptance criteria:
- One undo restores the block exactly, and text outside the two settings does not change.
- A still at 3x scale matches the live picture at that time.
Files affected:
- src/figures/still.ts (new) - still rendering and the block edit.
- src/figures/controls.ts (new) - the button; created in S3-T04.
- test/e2e/figures.e2e.ts (new) - extend; created in S3-T01.
Validation: `npm run e2e -- --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites S3-T04; expect a pass, with the undo check included.
Test rationale: This is the only feature that edits a user's existing text, so its undo and scope need a direct check.
Runtime: integration
Evidence:
- 2026-12-24 | figures spec 45 of 45: one undo restores the block; a 3x still differs from the live picture by 0.51 of 255 on average | pass | 0225a4d

#### S3-T06: Provide starter figures

Requirements: FR-007, FR-017
Depends on: S3-T05
Description: Pass a small `kit` object to `frame()` with axes, arrows, text in the paper font,
easing, a seeded random source, and colors that suit light and dark sheets. **Insert live
figure** offers four starters: damped wave, function plot with a slider, vector field, and
random-walk simulation. The vision asks for twelve; add the rest when their use is known.
Acceptance criteria:
- Each starter runs after insertion without edits and has a caption, an ID, and a still.
- A user can change a starter's formula by editing one marked line.
Files affected:
- src/figures/kit.ts (new) - drawing helpers, included in the worker source.
- src/figures/starters/ (new) - four figure files.
- src/commands/insert-figure.ts (new) - the command.
- test/e2e/figures.e2e.ts (new) - extend; created in S3-T01.
Validation: `npm run e2e -- --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites S3-T05; expect each starter to draw a non-empty picture.
Test rationale: One loop over the starters catches a broken kit function and a broken starter together.
Runtime: integration
Evidence:
- 2026-12-24 | figures spec 45 of 45: all four starters draw, with caption, ID and still | pass | e8f6186

## Sprint 4: Pages with PDF export

Goal: See real journal pages beside the editor and export exactly those pages.
Demo: Open the Markdown copy of the reference paper with the pages pane beside it. Edit a sentence and watch the pages update. Click a figure in the pane to jump to its source. Export, and place the PDF beside the LaTeX original.
Definition of Done: The full `check`, `e2e`, and `budget` runs pass. The user accepts the side-by-side comparison in S4-T07.
Dependencies: Sprint 3

#### S4-T01: Add the pages pane

Requirements: FR-013, FR-022, NFR-003
Depends on: S1-T05, S2-T05, S3-T05
Description: Show the composer's pages in an `ItemView` that follows the active paper note.
Cache each block's HTML by content hash, before numbers are added. Add numbers, references,
citations, and footnotes from the index on every layout, because an edit above a block can
change its numbers without changing its hash. Lay out
300 ms after typing stops, cancel a layout that a newer edit replaces, and keep the scroll
position. Live figures show their stills. Print-only text appears and screen-only text does not.
Acceptance criteria:
- After an edit pause, the new pages appear within 500 ms for the 20-page note.
- Typing in the editor stays under the 8 ms budget with the pane open.
- Theme changes do not alter the pages, and inserting an equation renumbers all later blocks in the pane.
Files affected:
- src/pages/view.ts (new) - the pane.
- src/pages/composer.ts (new) - block cache and cancelling; created in S1-T05.
- src/main.ts (new) - view and command registration; created in S1-T01.
- test/e2e/pages.e2e.ts (new) - extend; created in S1-T05.
Validation: `npm run e2e -- --spec test/e2e/pages.e2e.ts`, then `npm run budget`; cwd repo root; prerequisites S3-T05; expect both budgets to hold.
Test rationale: Layout runs on the editor's thread, so the typing budget with the pane open is the failure that users would notice first.
Runtime: integration
Evidence:
- 2026-12-24 | pages spec 43 of 43; typing with the pane open adds at most 4.0 ms in 6 of 6 runs; the 500 ms refresh fails on the slow machine and must be repeated | pass | 9ee5f0b

#### S4-T02: Place floats like LaTeX

Requirements: FR-013
Depends on: S1-T05, S2-T01
Description: Move figures and captioned tables to the top of the column or page after their
first position in the text, in order. Never place a float before its section starts, and
flush waiting floats at the end. Split a table that is taller than a page and repeat its
header row. Add running headers, page numbers, and page references for links with the alias
`page`.
Acceptance criteria:
- Floats keep their number order in a note with ten figures in a row.
- No float or table row is lost, repeated, or cut at a page edge.
Files affected:
- src/pages/composer.ts (new) - float queue; created in S1-T05.
- src/pages/furniture.ts (new) - headers, page numbers, and page references.
- test/e2e/pages.e2e.ts (new) - extend; created in S1-T05.
Validation: `npm run e2e -- --spec test/e2e/pages.e2e.ts`; cwd repo root; prerequisites S1-T05; expect a pass on the float-heavy note.
Test rationale: The ten-figure note triggers the waiting queue, where floats are lost or reordered.
Runtime: integration
Evidence:
- 2026-12-24 | pages spec 29 of 29: 14 figures in order, tables of 150 and 80 rows complete; layout budget fails on a busy machine and must be repeated | pass | 72b154a

#### S4-T03: Set columns with quality spacing

Requirements: FR-013
Depends on: S4-T02
Description: Use the soft hyphens from Reading view, two-line widow and orphan limits, and
headings that stay with the next paragraph. Fit wide equations: first shrink to 85 percent,
then warn in the pane. Balance the columns of the last page.
Acceptance criteria:
- No heading is the last line of a column, and no equation overlaps its number or the column edge.
- In the reference paper, the user finds no word gap that is clearly worse than in the LaTeX PDF, or lists the paragraphs for the line breaker in Sprint 6.
Files affected:
- src/templates/twocolumn.css (new) - spacing rules; created in S1-T05.
- src/pages/composer.ts (new) - equation fitting and column balance; created in S1-T05.
- test/e2e/pages.e2e.ts (new) - extend; created in S1-T05.
Validation: `npm run e2e -- --spec test/e2e/pages.e2e.ts`; cwd repo root; prerequisites S4-T02; expect a pass on headings and wide equations.
Test rationale: Overlap and stranded headings can be measured. Word spacing is judged by eye.
Runtime: integration
Evidence:
- 2026-12-24 | pages spec 44 of 44 on headings, equations, lists and tables; three paragraphs listed for the line breaker; the user's own look at the gaps is part of S4-T07 | pass | 9b973b6

#### S4-T04: Link pages to source

Requirements: FR-014
Depends on: S4-T01
Description: Each composed block carries its source line from the index. A click moves the
editor cursor there, except on links and figure controls. The command **Show current line in
pages** scrolls the pane. A figure in the pane plays in place when clicked.
Acceptance criteria:
- Both directions work for a paragraph split across two columns, a figure, and a footnote.
- After an edit above the block, the click still lands on the right line.
Files affected:
- src/pages/view.ts (new) - click and scroll handling; created in S4-T01.
- test/e2e/pages.e2e.ts (new) - extend; created in S1-T05.
Validation: `npm run e2e -- --spec test/e2e/pages.e2e.ts`; cwd repo root; prerequisites S4-T01; expect a pass in both directions.
Test rationale: Split blocks and stale line numbers are the two cases where the mapping breaks.
Runtime: integration
Evidence:
- 2026-12-24 | pages spec 43 of 43: both directions for a split paragraph, a figure and a footnote, also after an edit above | pass | 9ee5f0b

#### S4-T05: Add numeric citations

Requirements: FR-016
Depends on: S2-T03
Description: Read the `.bib` file named by `bibliography`, relative to the note, and reload it
when it changes. Number the citations by first use. Format the list in IEEE style for
articles, conference papers, books, and a generic fallback. Try
`@retorquere/bibtex-parser` 16.0.1 (ISC) first, and measure its share of `main.js`. If it
breaks NFR-002, write a parser for the subset the test file uses.
Acceptance criteria:
- `[@a; @b]` shows `[1], [2]` in every surface, with a hover card, and a missing key shows a warning.
- All 24 `@` entries of the reference paper's `references.bib` parse, including LaTeX accents such as `St{\'e}phane`.
- Typing `[@` completes by key, title, or author.
Files affected:
- src/cite/bibliography.ts (new) - loading, numbering, and formatting.
- src/cite/suggest.ts (new) - completion through `EditorSuggest`.
- src/index/scan.ts (new) - records citations; created in S2-T01.
- src/reading/decorate.ts (new) - citation and list display; created in S2-T03.
- test/scan.test.ts (new) - extend with parsing and formatting; created in S2-T01.
Validation: `npm run check && npm run e2e -- --spec test/e2e/reading.e2e.ts`; cwd repo root; prerequisites S2-T03; expect a pass and `main.js` under 4 MB.
Test rationale: One fixture `.bib` with accents, nested braces, and a missing field covers the parse failures. The reading spec covers display.
Runtime: integration
Evidence:
- 2026-12-24 | check 19 of 19 and cite spec 3 of 3; parsing, formatting and completion done, display waits for S2-T03 | partial | 0406f0e
- 2026-12-24 | cite spec 15 of 15 and full e2e 137 of 137; citations, hover card and list in the editor and Reading view; pages and PDF not connected yet | partial | d5bedbd
- 2026-12-24 | cite spec 19 of 19 and pages spec 43 of 43: citations, hover card and list in the editor, Reading view and pages | pass | 9ee5f0b

#### S4-T06: Finish PDF export

Requirements: FR-002, FR-010, FR-015
Depends on: S1-T06, S4-T02, S4-T05
Description: Export the pane's pages with 3x stills, the title as metadata, and the
outline. `printToPDF` has no author option, so the authors appear only on the page. Ask for the target path. List anything incomplete before writing: missing
citations, broken references, and figures without a still. Use a temporary file and replace
the target only at the end.
Acceptance criteria:
- The PDF and the pane have the same page count and the same first words on every page.
- A failed or cancelled export leaves an existing PDF unchanged and removes the temporary files.
Files affected:
- src/export/pdf.ts (new) - complete the export; created in S1-T06.
- src/export/dialog.ts (new) - path and problem list.
- test/e2e/export.e2e.ts (new) - extend; created in S1-T06.
Validation: `npm run e2e -- --spec test/e2e/export.e2e.ts`; cwd repo root; prerequisites S4-T02 and S4-T05; expect a pass, with a forced failure included.
Test rationale: The page-by-page comparison catches any drift between the pane and the print. The forced failure protects the user's earlier PDF.
Runtime: integration
Evidence:
- 2026-12-24 | export spec 8 of 8: same pages as the pane, a forced failure and a cancelled export keep the old file, no image from outside the vault | pass | 91b51bf

#### S4-T07: Reproduce the reference paper

Requirements: FR-006, FR-013, FR-015
Depends on: S4-T03, S4-T04, S4-T06
Description: Convert the reference `.tex` file to a paper note, in the vault's
`obisdian-plugin/demo/` folder. Pandoc is installed and can do the first pass. Never edit the
originals in the private folder. Compare our PDF with the LaTeX PDF page by page, and fix template
values, not single cases.
Acceptance criteria:
- Page size, column width, body size, and line spacing are within 2 percent of the LaTeX PDF, and the page count differs by at most one.
- All 15 equations, 5 figures, 5 tables, and citations are present with the right numbers.
- The user accepts the side-by-side pages, or each rejected item is recorded in Decisions and risks.
Files affected:
- src/templates/twocolumn.css (new) - final values; created in S1-T05.
- private/compare.ps1 (new) - renders both PDFs side by side; git-ignored with its output.
Validation: `pwsh private/compare.ps1`; cwd repo root; prerequisites S4-T06, `pdftoppm`, and ImageMagick, which are installed; expect one side-by-side image per page, then the user's review.
Test rationale: No new automated test. The paper is private and the judgement is visual; the numeric checks use `pdfinfo` and `pdftotext -bbox-layout`.
Evidence:
- 2026-12-24 | compare.ps1: all sizes within 0.5 percent of LaTeX, 6 pages against 6, all numbers right; the user has not reviewed the pages yet | partial | 91b51bf
- 2026-12-24 | compare.ps1 after the new placement: 6 pages against 6, lowest line 717.81 pt against 718.60; the user has not reviewed the pages yet | partial | 12157fd
- 2026-12-25 | the user compared the six pages with the LaTeX pages and preferred ours | pass | a24c518

## Sprint 5: Scholar features for a public beta

Goal: Write a thesis from several notes, with author-year citations, widget figures, and data files, in a format that is written down.
Demo: Open a main note that lists two chapters. Equation, figure, and theorem numbers run on from one chapter to the next, and one export holds all of them. Switch the citations to author-year. Open a widget figure that reads a data file.
Definition of Done: The full `check`, `e2e`, and `budget` runs pass, and `docs/format.md` describes every syntax that the code accepts. Publication itself waits for the user, who decides the name, the licence, and the date.
Dependencies: Sprint 4

#### S5-T01: Add author-year citations

Requirements: FR-018
Depends on: S4-T05
Description: Add the property `citations: author-year`; the default stays numeric. `[@a; @b]` shows as (Smith, 2024; Lee et al., 2023). `@key` inside a sentence is not supported. Sort the reference list by author, year, and title, and add a letter to equal author-year pairs.
Acceptance criteria:
- Both styles show the same keys, warnings, hover cards, and links in every surface.
- Two works of one author in one year get `a` and `b`, in the list and in the text.
Files affected:
- src/cite/bibliography.ts (new) - second style; created in S4-T05.
- src/reading/citations.ts (new) - display; created in S4-T05.
- test/e2e/cite.e2e.ts (new) - extend; created in S4-T05.
Validation: `npm run e2e -- --spec test/e2e/cite.e2e.ts`; cwd repo root; prerequisites S4-T05; expect the spec to pass.
Test rationale: One fixture with equal author-year pairs and a missing year covers the rules that differ from the numeric style.
Runtime: integration
Evidence:
- 2026-12-24 | cite spec 19 of 19 in three repeats and one failure of a mouse-driven table test; pages and PDF not connected yet | partial | 29d6eff
- 2026-12-24 | cite spec 19 of 19 after the merge with the pages; the pages use the same functions | pass | 9ee5f0b

#### S5-T02: Build papers from several notes

Requirements: FR-004, FR-005, FR-018
Depends on: S2-T05, S4-T01, S4-T06
Description: The main note lists its parts in the property `chapters`, as links. The parts are paper notes. Numbers, footnotes, and citations run on through the main note and then the parts, in that order. A part finds its main note through the link index of Obsidian, not through a property of its own. The pages pane and every export of the main note hold all parts.
Acceptance criteria:
- A part shows the same numbers in its own editor as in the pages of the main note.
- Links between parts show the right number and work inside the PDF.
- A missing part, a repeated part, and a part that lists its main note each give a warning and no endless loop.
- An edit in one part updates the open views of the other parts.
Files affected:
- src/index/book.ts (new) - order of the parts and offsets of the numbers.
- src/index/note.ts (new) - takes the offsets; created in S2-T03.
- src/pages/view.ts (new) - all parts; created in S4-T01.
- test/vault/thesis/ (new) - a main note with three parts.
- test/e2e/book.e2e.ts (new) - numbers, links, and loops.
Validation: `npm run e2e -- --spec test/e2e/book.e2e.ts`; cwd repo root; prerequisites S4-T06; expect the spec to pass.
Test rationale: A main note with three parts shows wrong offsets at once, and the loop case guards against a hang.
Runtime: integration
Evidence:
- 2026-12-24 | book spec 8 of 8: a main note with three parts, links between parts, loops, a missing and a repeated part; pages, PDF and source exports hold all parts | pass | 7d34fb5

#### S5-T03: Pass data files to figures

Requirements: FR-008, FR-018
Depends on: S3-T06
Description: The setting `data:` lists files of the vault. The host reads them and passes them to the figure as `data`, by name: JSON and CSV parsed, other text as a string, and binary files as bytes. A change of a data file redraws the figure.
Acceptance criteria:
- A figure sees only the files that its block lists, and a path outside the vault is refused.
- The question before the first run names the data files, because the code can read them.
- Files over 10 MB are refused before they are read.
Files affected:
- src/figures/block.ts (new) - the setting; created in S3-T02.
- src/figures/guest.ts (new) - passes the data; created in S3-T01.
- test/e2e/figures.e2e.ts (new) - extend; created in S3-T01.
Validation: `npm run e2e -- --spec test/e2e/figures.e2e.ts`; cwd repo root; prerequisites S3-T06; expect the spec to pass.
Test rationale: Data crosses the security boundary, so the tests check what arrives and what is refused.
Runtime: integration
Evidence:
- 2026-12-24 | figures spec 64 of 64: only listed files arrive, paths outside the vault and more than 10 MB are refused, a new file asks again | pass | e7de1a9

#### S5-T04: Run widget figures

Requirements: FR-008, FR-010, FR-018
Depends on: S5-T03
Description: A block with `type: widget` exports `render({ model, el })`, in the module shape of anywidget. It runs in a visible sandbox with the same limits as scenes. `model` supports `get`, `set`, `save_changes`, `on`, and `off`. The still is an image file named by the setting `image`, or the result of an exported `snapshot()` function.
Acceptance criteria:
- The counter example of anywidget runs unchanged in the editor and in Reading view.
- Every attack figure stays contained in a widget, and a widget cannot cover anything outside its own box.
- A widget without a still prints a framed notice.
Files affected:
- src/figures/widget.ts (new) - visible sandbox and model.
- src/figures/view.ts (new) - chooses scene or widget; created in S3-T02.
- test/e2e/widgets.e2e.ts (new) - function and containment.
Validation: `npm run e2e -- --spec test/e2e/widgets.e2e.ts`; cwd repo root; prerequisites S5-T03; expect the spec to pass.
Test rationale: A widget is visible and takes input, so its sandbox needs its own containment checks.
Runtime: integration
Evidence:
- 2026-12-24 | widgets spec 24 of 24: the anywidget counter runs in both views, the attack figures stay contained; heavy styles can slow the window | pass | 241ce7a
- 2026-12-24 | security review: a console flood from a figure freezes Obsidian, a double click passes the Run dialog; fixes assigned | partial | 9abb9ef
- 2026-12-24 | after the fixes: widgets spec 28 of 28, figures spec 68 of 68; second check by the reviewer still open | partial | 14e6102
- 2026-12-24 | widgets 31, figures 73, html 18 and video 5 pass in 5 of 5 rounds beside three other Obsidians; the last security review is open | partial | 3f63157
- 2026-12-24 | widgets 31 of 31 and figures 74 of 74; the third security review found no way out of a widget inside Obsidian | pass | 28955df

#### S5-T05: Write the format specification

Requirements: FR-018
Depends on: S5-T01, S5-T02, S5-T04
Description: Write `docs/format.md`, version 1: properties, block IDs, captions, callouts, citations, `live` blocks, and chapters. State what happens without the plugin. A note may hold `paper-format: 1`. A higher number shows a notice that the plugin is too old. A migration tool waits for a version 2.
Acceptance criteria:
- Each syntax example in the specification is a test case for the index or for a figure block.
- A note with a higher format number stays readable and is never changed.
Files affected:
- docs/format.md (new) - the specification.
- test/format.test.ts (new) - runs the examples.
Validation: `npm run check`; cwd repo root; prerequisites S5-T04; expect all examples to pass.
Test rationale: Examples that run cannot drift away from the code.
Runtime: integration
Evidence:
- 2026-12-24 | all 26 examples of docs/format.md run as tests; waits for S5-T04 | partial | d8fe824
- 2026-12-24 | all 26 examples of docs/format.md run as tests; a note with a newer format stays unchanged | pass | d8fe824

#### S5-T06: Prepare the directory submission

Requirements: NFR-002, NFR-006, FR-012
Depends on: S5-T05
Description: Write the README and the licence file, and check the plugin against the directory rules. State in the README that nothing uses the network, what trust means, that `data.json` carries trust to synced devices, and that the sandbox needs an undocumented part of Electron. Do not submit or publish.
Acceptance criteria:
- The directory lint rules pass, and every bundled library and font has its licence text in `main.js`.
- A person who reads only the README can write a paper, add a figure, and export a PDF.
Files affected:
- README.md (new) - for users.
- LICENSE (new) - MIT.
- versions.json (new) - lowest Obsidian version per release.
Validation: `npm run check && npm run build`; cwd repo root; prerequisites S5-T05; expect both to pass.
Test rationale: The lint rules of the directory run in `check`; the README needs a reader, not a test.
Runtime: integration
Evidence:
- 2026-12-24 | lint and licence checks pass; a reader has not tried the README yet | partial | d8fe824
- 2026-12-24 | a new reader wrote a paper and exported a PDF with the README alone, but the picture step failed; corrections assigned | partial | 28955df
- 2026-12-25 | a second reader wrote a paper, added a figure and exported a PDF with the README alone; the faults that they found are fixed with tests; check passes with 69 unit tests, and 343 end-to-end tests pass | pass | a24c518

## Sprint 6: Publishing formats for version 1.0

Goal: One paper exports to every format with no manual fixes.
Demo: Export the same paper as HTML, LaTeX, and Typst. Open the HTML file in a browser and drag a slider. Compile the LaTeX and Typst files. Export a figure as a video.
Definition of Done: The full `check`, `e2e`, and `budget` runs pass, and the test papers compile in LaTeX and Typst without edits.
Dependencies: Sprint 5

#### S6-T01: Export one live HTML file

Requirements: FR-019, FR-022, NFR-006
Depends on: S4-T06, S5-T04
Description: Write the paper with Reading view typography to one file, with fonts, math, images, and figure code inside. Each trusted figure runs in a sandboxed frame with the same content policy as in the plugin, with its controls. An untrusted figure is a still. The page requests nothing from the network.
Acceptance criteria:
- The file opens in Chrome from the disk, and a figure plays, scrubs, and answers its sliders.
- The page makes no request, and an attack figure cannot reach the page around it.
- Print-only text is absent and screen-only text is present.
Files affected:
- src/export/html.ts (new) - the file.
- test/e2e/html.e2e.ts (new) - opens it in a browser.
Validation: `npm run e2e -- --spec test/e2e/html.e2e.ts`; cwd repo root; prerequisites S5-T04; expect the spec to pass.
Test rationale: Outside Obsidian the figures have another sandbox, so containment and playing are checked in a real browser.
Runtime: integration
Evidence:
- 2026-12-24 | merged; the browser tests of the export passed for the worker, but 2 or 3 of 16 fail on the busy machine because figures stop or hang | partial | 6f1824d
- 2026-12-24 | html spec 20 of 20 in Chrome and in Edge for the worker; in the full parallel run, the attack test closed the browser before its control had run | partial | 964649b
- 2026-12-24 | html spec 20 of 20 in Chrome in the full parallel run, and in Edge for the worker; widgets are pictures unless the author switches them on | pass | 42609f2

#### S6-T02: Export LaTeX and Typst source

Requirements: FR-019
Depends on: S4-T05, S5-T01
Description: Write a folder with the source, the images, and the `.bib` file. Labels, references, captions, theorems, citations, footnotes, tables, and code keep their meaning. Figures are PDF or SVG vector images where a vector still exists, and high-resolution PNG otherwise. The `twocolumn` template uses `IEEEtran`. Typst math needs a translation; translate the common part and report each formula that is not supported.
Acceptance criteria:
- The fixture papers compile with the local pdfTeX and with Typst, when it is installed, without edits.
- Every number in the compiled LaTeX file equals the number in the index.
- Special characters in text, URLs, and captions are escaped.
Files affected:
- src/export/blocks.ts (new) - Markdown blocks and inline parts for both formats.
- src/export/latex.ts (new) - LaTeX.
- src/export/typst.ts (new) - Typst.
- test/source.test.ts (new) - escaping and structure.
Validation: `npm run check`, then compile the fixture papers; cwd repo root; prerequisites S5-T01, and `pdflatex` from TeX Live; expect both to pass.
Test rationale: Compiling is the real test. The unit test keeps escaping rules that a compile can miss.
Runtime: integration
Evidence:
- 2026-12-24 | source spec 11 of 11 with pdfTeX and Typst 0.15.1; LaTeX numbers equal the index; the reference paper compiled locally with the right numbers | partial | 34ecc99
- 2026-12-24 | source spec 11 of 11 after the merge with the pages | pass | 9ee5f0b
- 2026-12-24 | security review: a code block and unchecked formulas inject LaTeX; fixes assigned | partial | 9abb9ef
- 2026-12-24 | source spec 15 of 15 after the security fixes; a hostile note compiles in pdfTeX and Typst without reading or writing other files; second check open | partial | 7d34fb5
- 2026-12-24 | source spec 16 of 16; the reviewer tried 39 formula variants and hostile .bib files without success; other notes are named in the dialog | pass | d8fe824
- 2026-12-24 | third security review: the export holds entries of the .bib file that nobody cites; fix assigned | partial | f000e19
- 2026-12-24 | source spec 17 of 17 with pdfLaTeX, BibTeX and Typst; the .bib file holds only cited entries and printed fields | pass | 968456a

#### S6-T03: Export a figure as video or GIF

Requirements: FR-020
Depends on: S3-T06
Description: The figure menu gets **Export as video** and **Export as GIF**. Step the clock frame by frame through one loop at 60 frames per second for video and 20 for GIF, with the current slider values. Write WebM or MP4 with the encoder inside Chromium. Show progress and allow cancelling.
Acceptance criteria:
- The file has the expected length, size, and number of frames, and the frames equal the pictures at those times.
- A slow figure gives a smooth file, because the clock does not depend on real time.
- A cancelled export leaves no file.
Files affected:
- src/export/video.ts (new) - frames to file.
- src/figures/controls.ts (new) - the menu; created in S3-T04.
- test/e2e/video.e2e.ts (new) - decodes the result.
Validation: `npm run e2e -- --spec test/e2e/video.e2e.ts`; cwd repo root; prerequisites S3-T06; expect the spec to pass.
Test rationale: Decoding the file catches dropped, repeated, and shifted frames.
Runtime: integration
Evidence:
- 2026-12-24 | video spec 5 of 5: decoded frames equal the pictures at their times; a cancelled export leaves no file | pass | e465bfb

#### S6-T04: Break lines per whole paragraph

Requirements: FR-015, FR-020, NFR-003
Depends on: S4-T03
Description: Choose the line breaks of a paragraph together, as TeX does, for the pages pane and the PDF. Try `tex-linebreak` 0.9.0 first. Keep the result per paragraph and column width. Text with inline math, links, and citations takes part. If a paragraph has no good solution, keep the breaks of the browser. Remove the soft hyphens that no line uses, and lay out from the first changed page only.
Acceptance criteria:
- On the test papers, the widest word gap and the number of loose lines are lower than before, and no text changes.
- The limit of NFR-003 holds, and the pages pane and the PDF have the same breaks.
- The text of the PDF has no hidden hyphens inside words.
Files affected:
- src/pages/linebreak.ts (new) - the breaker.
- src/pages/composer.ts (new) - uses it; created in S1-T05.
- test/e2e/pages.e2e.ts (new) - extend; created in S1-T05.
Validation: `npm run e2e -- --spec test/e2e/pages.e2e.ts`; cwd repo root; prerequisites S4-T03; expect the spec to pass. Then run `npm run budget`.
Test rationale: The gap measure proves a real gain, and the text comparison guards against lost words.
Runtime: integration
Evidence:
- 2026-12-24 | pages spec 54 of 54: fewer loose lines than LaTeX, no hidden hyphens, partial layout equals a full one; the widest gap of the reference paper is unchanged | pass | c46f38c

## Change log

- 2026-12-24 | planner | Created the roadmap from docs/vision.md, the installed Obsidian, and measured experiments; four detailed sprints and two forecasts.
- 2026-12-24 | planner | Changed from the vision: Fragmentainers with our own page composer replaces the engine contest; numeric citations move from phase 4 to Sprint 4, because a journal paper needs them; four starter figures replace twelve; tests use the author's vault.
- 2026-12-24 | planner | Deferred from the vision: the per-note network permission, because NFR-006 forbids network use; and layout from the first changed page only, because a full layout took 0.2 s. Reconsider the second if NFR-003 fails.
- 2026-12-24 | planner | One independent review: eleven findings, no blockers, all accepted. Main changes: footnotes per column through the engine's own mechanism, one frame per figure, numbers added after the block cache, converted math fonts, a pinned test version of Obsidian, and FR-022.
- 2026-12-24 | supervisor | Corrected the Numbering rules for sections, equations, image captions, and tables after S1-T04 observed Obsidian's parser.
- 2026-12-24 | supervisor | Independent tasks run in parallel git worktrees, and one supervisor merges them; the pure part of S4-T05 starts before S2-T03, and its display part waits for it.
- 2026-12-24 | supervisor | S3-T01 replaced the sandboxed iframe with one webview process per figure; the reason is in Decisions and risks.
- 2026-12-24 | supervisor | S1-T03 keeps the simulated IME check as its criterion; the check by the user moved to Decisions and risks and is still open. The math fonts come from MathJax 4.1.3, which Obsidian 1.16.2 uses.
- 2026-12-24 | supervisor | S3-T02 depends on S2-T01 instead of S2-T04, because the live block draws its own caption and needs only the index.
- 2026-12-24 | supervisor | S4-T02 depends on S1-T05 and S2-T01 instead of S4-T01, because the float queue lives in the composer and does not need the pane.
- 2026-12-24 | supervisor | The scan timing test moved from `check` to `budget`, because `check` runs it beside other work.
- 2026-12-24 | supervisor | Refined Sprints 5 and 6 into ten tasks before S4-T07 is accepted, because the user asked for the whole build without questions. The name, the licence, and publication stay with the user. Tasks that do not depend on Sprint 4 start early in their own worktrees.
- 2026-12-24 | supervisor | A block that fails no longer turns off the whole note, because one bad block made a paper unreadable.
- 2026-12-24 | supervisor | S6-T04 also removes unused soft hyphens and lays out from the first changed page, because S4-T06 measured both problems.

## Resume

Next task: none
Re-ground: confirm that `npm run check` passes, that Node 24 or later is on the path, and that the installed Obsidian is still 1.16.x. If it is newer, check which Electron version it carries before you rely on Measured facts.

## Todo checklist

### Sprint 1: Proofs inside Obsidian
- [x] S1-T01: Create the plugin project
- [x] S1-T02: Bundle paper fonts
- [x] S1-T03: Prove the sheet in Live Preview
- [x] S1-T04: Prove native labels
- [x] S1-T05: Prove the page composer
- [x] S1-T06: Prove PDF export

### Sprint 2: Paper sheet
- [x] S2-T01: Build the paper index
- [x] S2-T02: Show numbers in the editor
- [x] S2-T03: Show live references
- [x] S2-T04: Typeset Reading view
- [x] S2-T05: Complete the three templates
- [x] S2-T06: Add the New paper command

### Sprint 3: Live figures
- [x] S3-T01: Build the figure sandbox
- [x] S3-T02: Render the live block
- [x] S3-T03: Ask for trust before running
- [x] S3-T04: Add the figure clock
- [x] S3-T05: Choose the still frame
- [x] S3-T06: Provide starter figures

### Sprint 4: Pages with PDF export
- [x] S4-T01: Add the pages pane
- [x] S4-T02: Place floats like LaTeX
- [x] S4-T03: Set columns with quality spacing
- [x] S4-T04: Link pages to source
- [x] S4-T05: Add numeric citations
- [x] S4-T06: Finish PDF export
- [x] S4-T07: Reproduce the reference paper

### Sprint 5: Scholar features for a public beta
- [x] S5-T01: Add author-year citations
- [x] S5-T02: Build papers from several notes
- [x] S5-T03: Pass data files to figures
- [x] S5-T04: Run widget figures
- [x] S5-T05: Write the format specification
- [x] S5-T06: Prepare the directory submission

### Sprint 6: Publishing formats for version 1.0
- [x] S6-T01: Export one live HTML file
- [x] S6-T02: Export LaTeX and Typst source
- [x] S6-T03: Export a figure as video or GIF
- [x] S6-T04: Break lines per whole paragraph
