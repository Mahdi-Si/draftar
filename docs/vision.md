# Draftar plugin: vision lock and roadmap

Dec 24, 2026 · @Mahdi

We build one Obsidian plugin that makes a Markdown note look and behave like a typeset journal paper, with figures that move, and that exports a clean PDF from the same file.

## Vision lock

**The promise:** open a note, and it reads like a finished journal paper. Click anywhere and type. Figures move, sliders respond, and one command produces a clean PDF.

**Who it is for:** one author writing technical notes, papers, theses or teaching material in Obsidian. Team editing comes from whatever sync the vault already uses.

These seven rules hold for every phase. Each has one condition that would reopen it.

| # | Locked rule | Why | Reopen only if |
| --- | --- | --- | --- |
| 1 | The source is a plain Markdown note | It stays readable, searchable and yours without the plugin | Never |
| 2 | We extend Obsidian’s own editor | Files, links, search, folding and other plugins keep working | Proof 1 fails and its fallback is unacceptable |
| 3 | You write on a continuous sheet; real pages sit in a side pane | Page breaks that move under the cursor make typing worse | Page layout becomes fast enough to run on every keystroke |
| 4 | A figure is a function of time and parameters | Pause, scrub, still frames and video export all follow from this one rule | Never |
| 5 | Figure code runs in a sandbox, offline by default | A note from someone else must not reach your vault or the network | Never |
| 6 | Every live figure has a still version | The PDF must be complete on paper | Never |
| 7 | The plugin is MIT licensed | Others can build on it, and it rules out engines that would force our licence | We choose to go AGPL on purpose |

**What we will not build:**

- A standalone app, a new file type or a sync service
- Typing directly into paginated, two-column pages
- A full TeX engine, or a promise to match LaTeX line for line
- Real-time multi-user editing
- Python or R execution; figures run JavaScript and can load data files

## The gap we fill

Every piece exists somewhere, but no tool we found joins paper typography, live figures and real pages around one Markdown note. This comparison comes from each tool’s own page; none has been installed or tested.

| Tool | What it already does | What it leaves open |
| --- | --- | --- |
| [Reitz LaTeX](https://community.obsidian.md/themes/reitz-latex) (theme) | LaTeX look in Reading view | Live Preview gets little of it; no pages, no figure system |
| [Academic PDF](https://community.obsidian.md/plugins/academic-pdf) | Page preview beside the note, theorems, cross-references | No mention of two columns or interactive figures |
| [Achmage Academic Editor Ultra](https://community.obsidian.md/plugins/achmage-academic-editor-ultra) | Two columns, journal templates, editing fields in the proof | Preview refreshes on a button; no mention of animated figures |
| [Composition Mode](https://community.obsidian.md/plugins/composition-mode) | Page-like sheets while typing | A layout aid only, by its own description; not a typesetter |
| [HTML Widget Embed](https://community.obsidian.md/plugins/html-widget-embed) | Sandboxed interactive HTML in Live Preview | No captions, numbering, shared clock or still frame described |
| [Living Papers](https://idl.uw.edu/living-papers-paper/living-papers) (research) | One Markdown source to interactive web page and PDF | A compile toolchain, not an editor inside a vault |

**Our edge is the live figure.** Paper styling and PDF export are becoming crowded, so they must be good but will not set us apart. A numbered, captioned, scrubbable figure that prints cleanly will.

## The experience

One note appears in four forms, and you never convert between them.

| Form | What you do there | Figures | Page breaks |
| --- | --- | --- | --- |
| Editor sheet | Write, on a white sheet with paper fonts and live numbering | Run in place | None |
| Reading view | Read, with final typography and hover previews | Run in place | None |
| Pages pane | Check layout beside the editor; click a line to jump to its source | Still, play on click | Real |
| Exported file | Share as PDF or a single HTML file | Still in PDF, live in HTML | Real in PDF |

A normal session looks like this:

1. Run **New paper** and pick a template. The note opens as a sheet with a title block and abstract.
2. Write in Markdown. Headings, equations, figures and theorems number themselves.
3. Run **Insert live figure**. A working example appears; edit the code and the figure updates in place.
4. Drag a slider or scrub the time bar, then press **Use as still** to choose the printed frame.
5. Type `[@` to cite from your bibliography, or `[[#^` to refer to a figure or equation.
6. Open the pages pane to check layout, then export.

With the plugin off, the note still opens as ordinary Markdown. Live figures show as code blocks, and references show as links.

## File format

We reuse Obsidian’s own syntax wherever it exists and add only one new block type, `live`. Labels are native block IDs and references are native links, so backlinks and hover previews come free.

**A paper note.** The `paper` property switches the plugin on for that note only.

```markdown
---
paper: article
title: Damped waves on a string
authors: [First Author, Second Author]
bibliography: refs.bib
---

## Introduction

The amplitude decays over time [@smith2024], as [[#^fig-wave]] shows.

$$
u(x,t) = e^{-\gamma t}\sin(kx - \omega t)
$$

^eq-wave

> [!theorem] Decay
> For $\gamma > 0$, the wave in [[#^eq-wave]] tends to zero.

^thm-decay
```

**A live figure.** Settings sit above the `---`; code sits below it.

````markdown
```live
caption: A damped wave. Drag gamma to change the decay.
height: 220
still: 1.5
params:
  gamma: { min: 0, max: 2, value: 0.4 }
---
export function frame({ ctx, w, h, t, p }) {
  ctx.clearRect(0, 0, w, h);
  ctx.beginPath();
  for (let x = 0; x <= w; x++) {
    const a = 60 * Math.exp(-p.gamma * t);
    ctx.lineTo(x, h / 2 + a * Math.sin(x / 30 - 4 * t));
  }
  ctx.stroke();
}
```

^fig-wave
````

| Need | Syntax | With the plugin off |
| --- | --- | --- |
| Number and label anything | Block ID: `^fig-…`, `^eq-…`, `^thm-…`, `^tbl-…` | Normal block ID |
| Refer to it | `[[#^fig-wave]]`, shown as “Figure 1” | Normal link |
| Refer across notes | `[[chapter-2#^thm-main]]` | Normal link |
| Theorem, lemma, proof | Callout: `> [!theorem]` | Normal callout |
| Cite | `[@key]`, `[@a; @b]` | Plain text |
| Longer figure code | `src: figures/wave.js` in the block | Code file in the vault |
| Print-only or screen-only text | Callout: `> [!only-print]` | Normal callout |

The format gets a version number and a written spec before the public beta. After that, old papers must keep opening.

## Architecture

The paper index is the heart of the plugin: every surface reads from it, so numbering can never disagree between the editor and the PDF.

*Diagram: One note feeds every surface through a shared index (plugin architecture · vault to exports)*

Your vault, the only source of truth · Paper note · Text, math, labels, figures · Figure files · Longer code, data, images · Bibliography · A .bib file, e.g. from Zotero\
Paper index · Blocks, numbers, labels and citations, each tied to its source line · Updates only what an edit changed\
Figure host, sandboxed · Runs figure code in isolation · Owns clock, sliders, still frames\
Three surfaces in Obsidian · Editor sheet · Extends Live Preview · Type here · Reading view · Final typography · Hover previews · Pages pane · Swappable page engine · Click to jump to source\
Exports · PDF · Real pages, still figures · HTML · One file, figures still run · LaTeX and Typst · Source for journal submission

- **Paper index.** Splits the note into blocks, gives each a content hash, and records its source position. An edit re-renders only the blocks whose hash changed. Living Papers’ authors list [missing source positions](https://idl.uw.edu/living-papers-paper/living-papers) as a weakness of their parser, so we record them from day one.
- **Block renderer.** Calls Obsidian’s own Markdown renderer. Math, Mermaid and other plugins’ blocks then work without special handling.
- **Figure host.** Lives outside the editor, keyed by figure. A figure keeps its time and slider values when you scroll away or edit nearby text.
- **Page engine.** Sits behind a small interface: blocks in, pages out. We can replace it without touching the rest.
- **Templates.** A stylesheet plus a short settings file covering fonts, columns, numbering and title block. A new journal style needs no code.

## Engine decisions

Pages are laid out with HTML, not TeX or Typst. HTML pages can reuse Obsidian’s rendering, math and other plugins’ output, and a figure can still play on the page.

| Page engine | Strength | Problem | Decision |
| --- | --- | --- | --- |
| [Paged.js](https://computingforgeeks.com/wkhtmltopdf-alternatives/) | MIT; footnotes, running headers, columns | No page-number references; its command-line tool has had no release since July 2023 | Test in Proof 3 |
| [Fragmentainers](https://github.com/pagedjs/fragmentainers) | MIT, from the Paged.js project; can re-lay from a given fragment | Very young; footnotes not mentioned | Test in Proof 3 |
| [Vivliostyle](https://github.com/vivliostyle/vivliostyle.js) | Fullest support in [one comparison](https://computingforgeeks.com/wkhtmltopdf-alternatives/) | AGPL licence; slowest and heaviest of the three there | Ruled out by rule 7 |
| [Typst in the browser](https://myriad-dreamin.github.io/typst.ts/cookery/get-started.html) | Strong typesetting | 7.62 MB compressed compiler plus 4.42 MB of fonts; needs a full Markdown and math translation | Export only, using the copy the user installed |

**Editor sheet.** Obsidian’s docs say decorations that can change what is in view, such as added line breaks, [belong in a state field](https://docs.obsidian.md/Plugins/Editor/Decorations). Figures and theorem boxes therefore use a state field. Number labels and small styling use the cheaper view plugin.

**Line breaking.** TeX picks breaks for a whole paragraph at once. Chrome’s `text-wrap: pretty` borrows that method but [currently focuses on paragraph endings](https://developer.chrome.com/blog/css-text-wrap-pretty). We use three levels:

- **Editor:** normal breaking, so text does not jump while you type. Justification is on only if Proof 1 shows the cursor stays steady.
- **Reading view:** `text-wrap: pretty`, justified, with hyphenation.
- **Pages pane and PDF:** our own whole-paragraph breaker, added after the engine works. Page width is fixed there, so the result can be cached.

**Bundling.** Obsidian’s policy bars plugins from [installing or updating their own dependencies](https://docs.obsidian.md/community-directory/developer-policies). Every library and font we need must ship inside the plugin or already be on the user’s machine.

## Live figures

The plugin owns the clock, and a figure only answers one question: what do you look like at time `t` with these settings? The same inputs must always draw the same picture.

That single rule gives us:

- Play, pause, loop, speed and a scrub bar on every figure, with no work from the author
- An exact still frame for PDF, chosen by time and slider values
- Automatic pausing off screen, and a still picture for readers who prefer reduced motion
- Later, video export by stepping the clock frame by frame

### Two kinds of figure

|  | Scene | Widget |
| --- | --- | --- |
| For | Animations, simulations, plots | Forms, tables, custom interfaces |
| Author writes | A `frame()` function | A `render({ model, el })` module |
| Runs in | A background worker inside the sandbox | The sandboxed frame itself |
| Runaway code | We can stop the worker | May need the figure reloaded |
| Still frame | Automatic | Author supplies an image or a snapshot function |
| Phase | 2 | 4 |

Widgets follow the [anywidget module shape](https://mystmd.org/guide/widgets) that MyST and Jupyter already use. A figure written for those tools has a good chance of working here, and the reverse.

Simulations that depend on earlier frames get a fixed time step and a seeded random source. The host replays from zero, or from a saved checkpoint, to reach any moment.

### Drawing tools

- Canvas and SVG from the start; WebGL once scenes are stable
- A small built-in kit: axes, arrows, vectors, math labels, easing and paper-matched colors
- Any other library as a file in the vault, never fetched from the web by default

### Security model

Figure code is treated as untrusted, even in your own notes.

1. Each figure runs in an isolated frame with scripts allowed and same-origin access denied. It cannot see Obsidian, your files or your other notes.
2. A content policy blocks all network requests. A per-note permission can allow named sites.
3. Data files reach a figure only when its block lists them. The host reads the file and passes the contents in.
4. The host accepts a short list of message types from a figure and ignores everything else.
5. Figures from a note you did not write show a still and a **Run** button. Trust is remembered per figure and resets when its code changes.
6. A watchdog stops any scene that misses its frame deadline repeatedly.

This matters because Obsidian [cannot reliably restrict what plugins access](https://danholloran.me/posts/your-obsidian-plugin-list-is-a-supply-chain). The sandbox is ours to get right.

## Roadmap

The order puts the riskiest work first and the feature that sets us apart second. There are no calendar dates, because pace depends on who builds and how many hours they have.

*Diagram: Seven phases, and none starts until the gate before it passes (roadmap · 7 phases, 6 gates, 3 releases)*

0\. Proofs · Five small experiments on the riskiest parts\
Every proof passes, or its fallback is accepted\
1\. Paper sheet · Typography, numbering, references, theorems, templates\
You write one real paper in it without switching it off\
2\. Live figures · Scenes, controls, sandbox, still frames\
Private alpha\
Hostile figure code cannot escape, freeze or reach the network\
3\. Pages and PDF · Pages pane, two columns, footnotes, floats, export\
PDF matches the pane, page for page, on the test papers\
4\. Scholar · Citations, multi-note papers, widgets, format spec\
Public beta\
Outside users finish papers; file format is frozen\
5\. Publish · Live HTML, LaTeX and Typst source, video, fine typography\
Version 1.0\
One paper exports to every format with no manual fixes\
6\. Studio · Visual timeline, linked numbers in text, library, mobile

A failed gate stops the next phase. We then fix it, take the fallback, or cut scope, and record which.

## Phase detail

### Phase 0: Proofs

These are throwaway experiments, not product code. Each answers one question that could change the design.

| Proof | Passes when | Fallback |
| --- | --- | --- |
| 1. Paper sheet in Live Preview | Cursor, selection, folding, search and non-Latin input behave normally in a 10,000-word note | Left-aligned text in the editor |
| 2. Sandboxed figure | An endless loop is stopped and Obsidian never freezes; the figure survives scrolling away and back | Stills in the note, with figures playing in their own pane |
| 3. Page engine contest | A 20-page, two-column paper with footnotes and floats lays out correctly within the speed budget | Pages refresh on demand |
| 4. PDF from the pane | Text is selectable, fonts are embedded, links work and page counts match | Obsidian’s own PDF export with our print styles |
| 5. Native labels | Block IDs work on equations, figures, tables and theorems, and backlinks stay correct | A label setting inside each block |

### Phase 1: Paper sheet (large)

- Paper mode, on for notes with the `paper` property
- Bundled fonts, title block, abstract, keywords and numbered headings
- Automatic numbers for figures, tables, equations and theorems
- References that show “Figure 1”, with hover preview and a warning when broken
- Three original templates: single-column article, two-column paper, lecture notes
- Light and dark sheets, and a clean fallback in other themes

### Phase 2: Live figures (extra large)

- The `live` block, scene runtime, clock controls and sliders
- Sandbox, permissions, trust prompt and watchdog
- Figure updates as you edit the code, keeping its time and slider values
- Errors shown under the figure with the line number
- **Use as still**, plus the drawing kit and twelve starter figures

### Phase 3: Pages and PDF (extra large)

- Pages pane with two-way jumping between page and source
- Page sizes, margins, running headers, footnotes and page-number references
- Two columns, with figures that span one column or both
- Re-layout from the first changed page only
- PDF export with stills, document outline and metadata

### Phase 4: Scholar (large)

- BibTeX files, `[@key]` completion, reference list and hover cards
- Numeric and author-year styles first, then standard citation style files
- Papers built from several notes, with numbering across them
- Widget figures and data files
- Written format spec, version number and migration tool

### Phase 5: Publish (large)

- One self-contained HTML file where figures still run
- LaTeX and Typst source, with figures as vector or high-resolution images
- Figure export as video and GIF
- Whole-paragraph line breaking and margin alignment in the PDF

### Phase 6: Studio (open-ended)

- A visual timeline with keyframes for authors who do not code
- Numbers in the text that drive a figure when dragged
- Presentation mode that steps through a paper’s figures
- A shareable figure and template library
- Phones and tablets: reading and playing first, editing second

## Quality bar

Typing must feel exactly like stock Obsidian. If a feature breaks that, the feature waits.

### Speed budgets

These are our own targets, not measurements. Phase 0 checks whether they are realistic on a mid-range laptop.

| What | Budget |
| --- | --- |
| Extra delay per keystroke, 10,000-word note | Under 8 ms |
| Added Obsidian startup time | Under 50 ms |
| Page refresh after an edit, 20-page paper | Under 500 ms |
| Live figures running at once | 4; others show stills |
| Running figure | 60 frames per second |
| Stopping runaway figure code | Under 1 second |
| Plugin main file | Under 4 MB |

The file limit has a practical reason. [One paper plugin warns](https://community.obsidian.md/plugins/peerpedia) that large files may exceed Obsidian Sync Standard’s per-file limit.

### Tests

- **Test papers.** Ten notes covering heavy math, long tables, many figures, footnotes, two columns and right-to-left text. Every build renders them and compares images.
- **Attack figures.** A set of hostile blocks that try to escape, call the network, loop forever and use up memory.
- **Typing test.** Recorded keystrokes replayed against each build, checked against the delay budget.
- **Round trip.** Plugin off, plugin on, and the note must be byte-for-byte unchanged.
- **Neighbors.** The most-used Obsidian plugins enabled together, plus the default theme and two popular ones.

### Obsidian directory rules

- [Every version is scanned automatically](https://github.com/RafaelGB/Obsidian-ZettelFlow/blob/main/docs/development/obsidian-review-and-scoring.md), so checks run in our build from Phase 1.
- [No client-side telemetry, no self-updating, no hidden code](https://docs.obsidian.md/community-directory/developer-policies). Any network use must be explained in the README.
- Page content is built with safe element calls, [not raw HTML strings](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines).
- Edits to the open note go through the editor, so cursor and undo survive.
- We ship [desktop only](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins) until Phase 6, because PDF export needs desktop features.
- The name cannot imply that Obsidian made it.

## Risks

The biggest risk is scope: this is several plugins in one, and an unfinished one helps nobody. The gates exist to stop that.

| Risk | Early sign | Response |
| --- | --- | --- |
| Scope outgrows the builder | A phase keeps gaining features before its gate | Ship Phases 1 and 2 as a complete product; pages become a later version |
| Page layout is too slow or wrong | Proof 3 misses its budget | Refresh on demand; use Typst for final output |
| An Obsidian update breaks the sheet | Test papers fail on an early-access build | Use only documented interfaces; paper mode turns itself off and the note stays editable |
| Figure code freezes Obsidian | Proof 2 cannot stop a loop | Play figures in a separate pane only |
| Clashes with themes and plugins | Bug reports name the same few | Limit our styles to paper notes; keep a tested list |
| Page engine is abandoned | No fixes for months | Swap it behind the interface, or keep our own copy under MIT |
| Not quite LaTeX quality | Reviewers notice spacing | Say so plainly; offer LaTeX export for submission |
| Authors cannot write figure code | Alpha users copy starters but never edit them | Move the visual timeline ahead of Phase 5 |

## Open decisions and first work

Four choices are yours. Work can start on the defaults, and only the licence is hard to change later.

| Decision | Default | Why it matters |
| --- | --- | --- |
| Who is this for first? | You, writing technical papers | Teachers would need the visual timeline much sooner |
| Public or private? | Public, in the Obsidian directory | Private use skips review work and allows AGPL engines |
| Licence | MIT | AGPL would bring Vivliostyle back into the contest |
| Name | Draftar, from “draft” and the Persian “daftar” (notebook) | The first name was too close to the existing Living Papers project |

Still to verify: the licence of the citation-formatting library, and whether Obsidian allows our PDF method in a plugin that also supports mobile.

### First work

- [ ] Confirm or change the seven locked rules
- [ ] Answer the four decisions above
- [ ] Pick one real paper of yours as the main test paper
- [ ] Set up a separate test vault, never your main one
- [ ] Build Proof 1, the paper sheet
- [ ] Build Proof 2, the sandboxed figure
- [ ] Run Proofs 3 to 5 and hold the first gate review

## Sources

Tool capabilities come from their own pages and may have changed. Where this plan says a feature is not mentioned, the page was silent; the tool may still have it.

**Obsidian:** [Developer policies](https://docs.obsidian.md/community-directory/developer-policies) · [Submission requirements](https://docs.obsidian.md/community-directory/submission-requirements-for-plugins) · [Plugin guidelines](https://docs.obsidian.md/Plugins/Releasing/Plugin+guidelines) · [Editor decorations](https://docs.obsidian.md/Plugins/Editor/Decorations)

**Existing tools:** [Reitz LaTeX](https://community.obsidian.md/themes/reitz-latex) · [Academic PDF](https://community.obsidian.md/plugins/academic-pdf) · [Achmage Academic Editor Ultra](https://community.obsidian.md/plugins/achmage-academic-editor-ultra) · [Composition Mode](https://community.obsidian.md/plugins/composition-mode) · [HTML Widget Embed](https://community.obsidian.md/plugins/html-widget-embed) · [Living Papers](https://idl.uw.edu/living-papers-paper/living-papers) · [MyST widgets](https://mystmd.org/guide/widgets)

**Page engines:** [HTML-to-PDF comparison](https://computingforgeeks.com/wkhtmltopdf-alternatives/) · [Fragmentainers](https://github.com/pagedjs/fragmentainers) · [Vivliostyle](https://github.com/vivliostyle/vivliostyle.js) · [typst.ts sizes](https://myriad-dreamin.github.io/typst.ts/cookery/get-started.html)

**Read only as search excerpts:** [Chrome on text-wrap: pretty](https://developer.chrome.com/blog/css-text-wrap-pretty) · [Obsidian review notes by a plugin author](https://github.com/RafaelGB/Obsidian-ZettelFlow/blob/main/docs/development/obsidian-review-and-scoring.md) · [Plugin security article](https://danholloran.me/posts/your-obsidian-plugin-list-is-a-supply-chain) · [Peerpedia](https://community.obsidian.md/plugins/peerpedia) · [Forum thread on PDF export from plugins](https://forum.obsidian.md/t/conditional-use-of-webviewtag-printtopdf-in-a-cross-platform-plugin/122612)
