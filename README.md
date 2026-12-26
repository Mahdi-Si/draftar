# Draftar

Draftar turns an Obsidian note into a typeset journal paper. You write plain Markdown, and the plugin numbers your sections, equations, figures, tables, and theorems. Figures can move, and one command gives you a PDF or a page for the web browser.

![A plucked string moves in a live figure. The slider for the decay rate goes up and down, and the wave gets smaller and larger.](docs/images/live-figure.gif)

![A note in the editor on the left, and its typeset page on the right. Both show the same figure of a plucked string.](docs/images/editor-and-pages.png)

In a dark theme, the paper in the editor and in Reading view is dark too. This is Reading view, in one column:

![The start of the paper in a dark theme, with its title, its abstract, and the live figure.](docs/images/dark-top.png)

| Equations and a theorem | A table and the references |
| --- | --- |
| ![Numbered equations, a theorem, and its proof in a dark theme.](docs/images/dark-equations.png) | ![A theorem, a table, and the list of references in a dark theme.](docs/images/dark-table.png) |

The pictures show the [example paper](docs/example/damped-waves.md). To try it, download it and [refs.bib](docs/example/refs.bib) into your vault, and click **Run** on the figure.

Your note stays a normal Markdown file. If you turn the plugin off, nothing is lost.

You need Obsidian 1.16 or later on a computer. The plugin does not work on phones and tablets.

## Install the plugin

The plugin is not in Obsidian's plugin directory yet. Until then, install it by hand:

1. Get the three files `main.js`, `manifest.json`, and `styles.css` of the [latest release](https://github.com/Mahdi-Si/draftar/releases/latest).
2. Open the folder of your vault on your computer.
3. Open the hidden folder `.obsidian` in it, and then the folder `plugins`. Create `plugins` if it is not there.
4. Create a folder with the name `draftar`, and put the three files in it.
5. Start Obsidian again, and open **Settings → Community plugins**.
6. If you see the button **Exit Restricted mode**, click it. Then turn on **Draftar** in the list of installed plugins.

If you have the source code and Node, `npm ci` and `npm run build` make `main.js`.

## Write your first paper

To run a command, press `Ctrl+P`, or `Cmd+P` on a Mac, and type its name.

1. Run the command **New paper**, and choose a template: one column, two columns, or lecture notes.
2. Click the title. The properties of the note appear, and there you change the title and the authors. They hide again when you write in the text, or when you click the title once more.
3. Click the abstract. Obsidian then selects all of it, and a key would replace it. So click again, at the place where you want to write.
4. Write your text below the abstract. A line that starts with `##` is a section.
5. Click the book at the top right to see the final look in Reading view. Click the same button again to go on writing.

You can turn any note into a paper. Add the property `paper` with the value `article`, `twocolumn`, or `lecture`.

### Run a command from your text

Obsidian can also offer the commands in a list when you type `/`. Its core plugin for this is off at first:

1. Open **Settings → Core plugins**.
2. Turn on **Slash commands**.

Now type `/` and one word in the text, such as `/equation`, and press `Enter`. The `/` must stand at the start of a line or after a space. A space closes the list, so do not type `/insert equation`.

| Type | Command |
| --- | --- |
| `/equation` | **Insert equation** |
| `/figure` | **Insert figure**, with **Insert live figure** below it |
| `/numtable` | **Insert numbered table**. `/table` finds it too, but below Obsidian's own **Insert table**. |
| `/theorem` | **Insert theorem** |
| `/citation` | **Insert citation** |
| `/reference` | **Insert reference** |

Without **Slash commands**, `Ctrl+P` or `Cmd+P` offers the same commands. Both ways offer them only while you edit a paper note.

### Add an equation and refer to it

1. Click an empty line.
2. Type `/equation`, and press `Enter`.
3. Write the formula, such as `E = m c^2`. The cursor is already at the right place.
4. Click in a sentence, after a space.
5. Type `/reference`, and press `Enter`.
6. Type the number or a part of the formula, and choose the equation.

When the cursor leaves the link, it shows the number, such as "Eq. (2)". The number stays right when you add another equation above.

You can also write both by hand, as in the example of the new paper:

```markdown
$$
E(m, b) = \sum_{i=1}^{n} (y_i - m x_i - b)^2
$$

^eq-error

The best line has the smallest error, which [[#^eq-error]] defines.
```

The line `^eq-error` is a label, and `[[#^eq-error]]` is a link to it. An equation has a number only if its label starts with `eq-`. The editor hides a label while the cursor is elsewhere.

### Write math

Write a formula in a sentence between single dollar signs, such as `$\ell$`. Put no space next to the signs, because Obsidian then shows the text as it is. A formula between `$$` gets a line of its own.

Obsidian knows most math commands of LaTeX. Draftar adds these, in all your notes:

| Command | Meaning |
| --- | --- |
| `\bm{x}`, `\emph{a}` | Bold and italic |
| `\abs{x}`, `\norm{x}` | Absolute value and norm, whose bars grow with the content |
| `\dv{f}{x}`, `\pdv[2]{f}{x}` | Derivatives. Always write both parts, as in `\dv{}{x}`. |
| `\argmax`, `\argmin` | Operators with the variable below them |
| `\nicefrac{1}{2}`, `\sfrac{1}{2}` | A small fraction with a slash |
| `\llbracket`, `\rrbracket` | Double brackets |
| `\independent` | The sign for independent variables |
| `\qty{3}{m/s}`, `\SI{3}{m/s}`, `\unit{m}`, `\si{m}` | Units, written as letters and not as `\metre` |

To add your own commands, open **Settings → Draftar**, and write one definition on each line, such as `\newcommand{\R}{\mathbb{R}}`. You can use `\newcommand`, `\renewcommand`, `\def`, and `\DeclareMathOperator`. The exports replace all these commands with what they mean, so the files work without your settings.

### Add a figure, a table, a theorem, and a citation

The commands for figures, tables, and theorems add a complete block with its label. In a paragraph, the block goes below the paragraph. Go on with your text below the label of a figure or a table, and keep an empty line under the label.

- **Figure.** Put the picture in your vault. Run **Insert figure**, choose the picture from the list, and type the caption. The newest pictures come first. By hand, type `![Your caption](photo.png)` on a line of its own, with an empty line above and below it. Write a name with spaces as `<my photo.png>`.
- **Table.** Run **Insert numbered table**, type the numbers of rows and columns, and press `Enter`. `Tab` goes from one number to the other. Then type the caption, and click a cell to fill it. In the table, `Tab` goes to the next cell, and the down arrow leaves the last row. Obsidian's own **Insert table** adds no caption and no label. For such a table, write `Table: Your caption` above it, with an empty line between them.
- **Theorem.** Run **Insert theorem**, and choose a theorem, lemma, proposition, corollary, definition, example, remark, or proof. Then write its text. Press `Enter` twice to leave it. A name is optional, and stands in the first line between the type and the label, such as `> [!lemma] Decay ^thm-decay`. A proof has no label. By hand, type `> [!theorem] Name`, press `Enter`, and write the text. Obsidian adds the `>` to each new line. To change it later, click it twice, as you did with the abstract.
- **Citation.** Put a `.bib` file, for example from Zotero, next to the note. Click the title, press **Add property**, and add `bibliography` with the name of the file. Then run **Insert citation** in a sentence, or type `[@`, and choose an entry. To cite a second one, go on with `; @`. The list of references appears at the end of the paper.

Inside a callout, such as a proof, **Insert equation** keeps the equation in the callout. The other blocks go below the callout.

A citation shows `[?]` when its entry is missing, or when Obsidian cannot read the `.bib` file. The warning then names the file.

Obsidian aligns the columns of a table in your file when the cursor goes into it. Only the spaces change. It does so without the plugin, too.

### Refer to them

**Insert reference** lists the sections, equations, figures, tables, and theorems of the paper. Search for a number, a caption, or a part of the content, and choose one.

An equation without a label shows "no number yet" in the list. So does a figure or a table that has neither a caption nor a label. Choose it, and the command gives it a label and a number.

Labels are automatic. The first equation below the heading "Methods" gets `^eq-methods`, and other labels come from a caption, a title, or the name of a picture. To choose your own label:

1. Put the cursor in the equation, figure, table, theorem, or heading.
2. Run **Change label** with `Ctrl+P` or `Cmd+P`.
3. Type another label, such as `energy`, and confirm it. For an equation, the dialog makes `^eq-energy` of it.

The links in the same note change too, and they still show the number. Links in other notes do not change. The dialog names these notes, so that you can correct them.

By hand, put a label below the block, with an empty line above and below it:

```markdown
![A string at rest](photo.png)

^fig-string

Table: Decay of the strings

| String | Decay |
| ------ | ----- |
| Steel  | 0.2   |

^tbl-decay

> [!theorem] Decay
> Every string comes to rest.

^thm-decay

See [[#^fig-string]], [[#^tbl-decay]], and [[#^thm-decay]].
```

The last line shows as "See Figure 1, Table 1, and Theorem 1."

Figures and tables can move on the pages, as in LaTeX. With one column, they stay at their place if they fit there. If not, they move to a later page, but never behind the references. With two columns, they stand at the top or the bottom of a column. So write "Figure 1", and not "the picture below".

## Add a figure that moves

1. Put the cursor where you want the figure.
2. Run the command **Insert live figure**, or type `/live`, and choose one of the four examples.
3. The figure starts to move. Stop it with the button below it, or drag the slider for the time.
4. Drag the sliders below the figure to change its values.
5. Stop at the picture that you want on paper, and press **Use as still**.

The figure is a small program inside the note. To change it:

1. Run the command **Open pages**, because the code hides the figure in the editor.
2. Point at the figure in the editor, and click `</>`. Obsidian then selects the whole block, so do not type yet.
3. Click in the line below "Change this line", and change it. The figure on the pages follows.
4. Click outside the code to see the figure in the editor again.

Give the figure a caption that also fits a printed page, where nobody can drag a slider. The [format](docs/format.md#live-figures) explains how to write your own.

When you open a note with figures from somebody else, each figure shows a **Run** button first. Read [Figures and safety](#figures-and-safety) before you press it.

## Look at the pages

Run the command **Open pages** to see the real pages beside your text. They follow your edits. Click something on a page, and the editor goes to that place. The command **Show current line in pages** does the opposite.

If the pages have a problem, such as a formula that is too wide for its column or a link that leads nowhere, a list above the pages names it. The PDF export shows the same list.

This is the first page of the example paper as a PDF, with the template `twocolumn`:

![The first page of a paper in two columns, with an abstract, equations, a figure, a table, and a theorem.](docs/images/two-columns.png)

## Export

| Command | Result |
| --- | --- |
| **Export PDF** | A PDF that looks exactly like the pages. Figures show their still. |
| **Export HTML** | One file for the web browser. It works without other files and without a network. Figures with a time control still move in it, and [widgets](#what-an-export-cannot-do) are pictures. |
| **Export LaTeX source** | A folder with a `.tex` file, the pictures, and the references, for a journal that asks for LaTeX |
| **Export Typst source** | The same for [Typst](https://typst.app) |
| The export button of a figure | A film (WebM) or a GIF of that figure |

To make a PDF of your paper:

1. Open the note.
2. Run the command **Export PDF**.
3. Read the list in the dialog. It names the problems that the plugin found, such as a link without a target.
4. Change the name of the file if you want, and press `Enter` or **Export**.

The PDF is now in your vault, beside the note. An HTML file goes to the same folder, but the file list of Obsidian does not show it. To find it, open the folder on your computer. Do not use Obsidian's own command **Export to PDF...** for a paper, because it does not know the pages of the plugin.

**Before you send an export of a note that somebody else wrote, look at the pages.** Such a note can bring in your own notes: as a part of the paper, or as an embedded note such as `![[Diary]]`. It can also make that text invisible. The dialog names every other note whose text goes into the file, under "This file will also hold text from". It also names every picture and file that goes in, and the ones from other folders come first. Do not send the file if you see a name there that you did not expect.

Comments, paths of notes, and hidden HTML elements do not go into the PDF or the HTML file. The code of a figure that moves in an HTML file goes in with its comments, and a picture keeps the data that its camera or program wrote into it.

### What an export cannot do

No export is a perfect copy of the note. The dialog names the problems that the plugin finds in your paper.

**PDF**

- The page is always US Letter.
- A live figure is a picture with 288 dots per inch, and not a vector graphic. Only a figure that draws with [simple SVG](docs/format.md#the-printed-picture) stays sharp at every size.
- Pictures from the web stay empty. Save them in your vault first.
- Videos, sounds, and web pages inside the note stay empty.
- The line breaks are close to those of LaTeX, but not the same.

**HTML**

- A figure moves in the file only if you allowed it to run in your vault. Every other figure is a picture.
- A widget is a picture, too, unless you turn on **Let the widget run in the file** in the dialog. Its code can then send data from the file over the network, and a browser has no way to stop that. Turn it on only for widgets that you wrote.
- The file holds the code and the data files of each figure that moves. Everybody who gets the file can read them.
- All figures of one file share one process of the browser, and nothing limits their memory there.
- We tested the file in Chrome and Microsoft Edge, and not in Firefox, Safari, or on a phone.
- Pictures from the web, videos, sounds, and web pages inside the note stay empty.

**LaTeX and Typst**

- You need LaTeX or Typst on your computer to make a PDF from the files. The plugin does not run them.
- The files do not follow the style of a journal. You must move the text into the template of the journal yourself.
- Only common commands work in formulas. The plugin writes any other formula into the file as code that you can read, and names it in the dialog.
- A table never continues on the next page.
- Diagrams in Mermaid are in the file as code, and embedded notes are left out.
- In LaTeX, letters that the font lacks print as `?`, for example Chinese or Arabic ones.

**Film and GIF**

- A film can only be a WebM file. Some programs need it in another form, such as MP4.
- Only figures with a time control have this export, so widgets do not.

## Write a long paper in several notes

Give each chapter a note of its own, with the property `paper`. Start it with a heading, because the title of a chapter does not go into the pages and the exports. Then list the chapters in the main note:

1. Click the title of the main note, press **Add property**, type `chapters`, and press `Enter`.
2. Click the icon beside the name, and choose **Property type → List**.
3. Click the empty value, type `[[`, and choose a chapter. Do the same for the next ones.

You can also run Obsidian's command **Toggle source mode**, and write the list yourself. Obsidian adds the `-` to each new line after the first:

```yaml
paper: article
title: My thesis
chapters:
  - "[[Methods]]"
  - "[[Results]]"
```

The numbers and the references go on from one chapter to the next. An export of the main note holds all chapters.

**Insert reference** also lists the blocks of the other chapters that have a label. It never changes another note. If a block is not in the list, open its chapter and give it a label with **Change label**.

You can also write such a link by hand, for example `[[Methods#^eq-decay]]`. Type `[[Methods#^eq-decay` and press `Enter` in place of the brackets, because Obsidian closes this link itself.

The title of each chapter has a link to its main note below it. If the link names a note that you do not know, somebody else's note lists your chapter, and gives it its own look and numbers. If two notes list the same chapter, neither of them changes it, and the chapter names both. A paper can have 200 chapters.

## Figures and safety

**Nothing uses the network.** The plugin sends nothing and loads nothing. It has no telemetry, no account, and no updates of its own. Its fonts and libraries are inside the plugin. Figures have no network in Obsidian either. In an exported HTML file, figures with a time control have none, but a widget that you let run there can use it. Obsidian itself still loads a picture from the web when your note links to one.

**A figure is a program.** The plugin runs it in a separate process, away from Obsidian, your files, and the network. The figure sees only the data files that its block names. If a figure does not answer for 0.8 seconds, or uses more than 1 GB of memory, the plugin stops it. On a very busy computer, the 0.8 seconds can become about 4 seconds.

**You decide what runs.** A figure from outside does not run until you press **Run**. A dialog then shows the code and the data files. Press **Run** there only if you trust where the note came from. The plugin asks again when something other than your own typing changes the code.

**Your answer goes with your vault.** The plugin keeps your answers in its file `data.json`, in the folder of the plugin. If you sync that folder to another computer, the figures that you allowed run there, too, without a question. The same is true for every person who shares the vault with you.

**The separate process needs a part of Electron that is not documented.** Electron is the program below Obsidian. A new version of Obsidian could lack this part. Figures then refuse to start and say so, because the plugin never runs them without this protection. The PDF export needs the same part, and it also says so when the part is missing.

**Widgets can disturb you.** A widget is a figure with buttons or fields. It cannot read your files, but after you press **Run**, it can do these things:

- Play a sound, after you click in it.
- Open the dialog that chooses a file, after you click in it. It can read a file that you choose there, but it cannot send it anywhere.
- Keep the whole processor busy for as long as it runs.
- Slow the window. A widget with very heavy drawing can keep the window from drawing for 1 to 10 seconds, also after the plugin has stopped it.

**Files outside the vault.** A film or a GIF goes to the place that you choose, which can be outside your vault. The exports also use the temporary folder of your computer while they work, and they delete their files there at the end. The plugin touches no other files outside your vault.

## Known limits

- The plugin works only on a computer, not on a phone.
- When a paper is open, formulas in your other notes look a little lighter too, because the window has one set of math fonts.
- LaTeX packages that draw, such as TikZ, do not work in formulas. The same is true for `algorithm`.
- The text in the editor is not justified, because the words would move while you type. Reading view and the pages are justified.
- Four figures move at the same time. The others show a still picture.
- Hyphens at the ends of lines work in English, Spanish, French, Italian, and Portuguese.
- References have the style of the IEEE, or show names and years. Other citation styles are not available.
- There is no property for the affiliations of authors.

## Reference

[The Draftar format](docs/format.md) describes everything that you can write in a paper, with an example for each part. These are the properties that you need most:

| Property | Example |
| --- | --- |
| `paper` | `article`, `twocolumn`, or `lecture` |
| `title` | `Damped waves on a string` |
| `authors` | `[First Author, Second Author]` |
| `keywords` | `[waves, damping]` |
| `bibliography` | `refs.bib` |
| `citations` | `author-year` for names and years in place of numbers |
| `lang` | `en-gb` |
| `chapters` | A list of links to the chapters |

## Licence

Draftar has the [MIT licence](LICENSE).

It contains the fonts Latin Modern and TeX Gyre Termes (GUST Font License), the fonts of MathJax (Apache License 2.0), and the libraries Fragmentainers, bibtex-parser, Acorn, gifenc, hyphen, and tex-linebreak (MIT and ISC licences). Their full licence texts are inside `main.js`.

Draftar is not made by Obsidian, and Obsidian does not endorse it.
