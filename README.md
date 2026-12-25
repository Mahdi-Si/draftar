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

The new note holds an equation and a link to it, so you can see how numbers work:

```markdown
$$
E(m, b) = \sum_{i=1}^{n} (y_i - m x_i - b)^2
$$

^eq-error

The best line has the smallest error, which [[#^eq-error]] defines.
```

The line `^eq-error` is a label. The link `[[#^eq-error]]` shows as "Eq. (1)", and its number stays right when you add another equation above.

You can turn any note into a paper. Add the property `paper` with the value `article`, `twocolumn`, or `lecture`.

### Add a picture, a table, and a citation

- **Picture.** Put the picture in your vault, and type `![Your caption](photo.png)` on a line of its own, with an empty line above and below it. Write a name with spaces as `<my photo.png>`.
- **Table.** Type `Table: Your caption` and press `Enter`. Run Obsidian's command **Insert table**, and type in the cells. `Tab` goes to the next cell, and the down arrow leaves the last row.
- **Theorem.** Type `> [!theorem] Name`, press `Enter`, and write the text. Obsidian adds the `>` to each new line. Press `Enter` twice to leave the theorem. To change it later, click it twice, as you did with the abstract.
- **Citation.** Put a `.bib` file, for example from Zotero, next to the note. Click the title, press **Add property**, and add `bibliography` with the name of the file. Then type `[@` in the text and choose an entry. To cite a second one, go on with `; @`. The list of references appears at the end of the paper.

A citation shows `[?]` when its entry is missing, or when Obsidian cannot read the `.bib` file. The warning then names the file.

Obsidian aligns the columns of a table in your file when the cursor goes into it. Only the spaces change. It does so without the plugin, too.

### Refer to them

Put a label below the block, with an empty line above and below it. A link to the label shows the number:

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
2. Run the command **Insert live figure**, and choose one of the four examples.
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

A link can go to a block in another chapter, such as `[[Methods#^eq-decay]]`. Type `[[Methods#^eq-decay` and press `Enter` in place of the brackets, because Obsidian closes this link itself.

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
