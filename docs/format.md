# The Draftar format

Version 1.

A paper is a Markdown note in an Obsidian vault. This document says what the Draftar plugin reads in such a note, and what each part gives. It describes the plugin as it works now. If you want to learn the plugin, start with the [README](../README.md).

The format adds one thing to Obsidian's own Markdown: the `live` code block. Labels are Obsidian's block IDs, references are Obsidian's links, and theorems are Obsidian's callouts. So a paper stays a readable note [without the plugin](#without-the-plugin).

## How to read the examples

Every example in this document is a test of the plugin. The first box is the note, and the box below it says what the plugin reads. Each line of the result starts with the line of the note.

A note without properties in an example is part of a paper with `paper: article`.

````markdown note.md
## Introduction

The wave in [[#^eq-wave]] moves to the right.

$$
u(x, t) = \sin(kx - \omega t)
$$

^eq-wave
````

```result
1: Section 1, “Introduction”
3: [[#^eq-wave]] shows Eq. (1)
5: Eq. (1), ^eq-wave
```

## Paper notes and versions

A note is a paper when its properties hold `paper`, with any value. The plugin leaves every other note alone.

`paper-format` is the version of this format that the note needs. It is optional, and this document describes version 1. When the number is higher, the plugin says that it is too old for the note. It still shows the note as a paper, and it reads all that it knows. It never changes the note.

```markdown note.md
---
paper: article
paper-format: 2
title: A note from the future
---

## Introduction
```

```result
title: A note from the future
language: en-us
numbers: plain
7: Section 1, “Introduction”
```

The plugin writes to a note only after a command or a button of yours, such as **Insert live figure** or **Use as still**.

## Properties

| Property | Value | Without it |
| --- | --- | --- |
| `paper` | The template: `article`, `twocolumn`, or `lecture` | The note is not a paper |
| `paper-format` | The version of the format, such as `1` | Version 1 |
| `title` | Text | The name of the file |
| `authors` | One name or a list of names | No authors |
| `keywords` | One keyword or a list of keywords | No keywords |
| `lang` | The language of the text, such as `en-us` | `en-us` |
| `bibliography` | The path of a `.bib` file, from the folder of the note | Citations show `?` |
| `citations` | `author-year` for citations such as (Smith, 2024) | Numbers, such as [1] |
| `chapters` | A list of links to other notes | The paper is one note |

The title and the names are plain text, so Markdown and formulas do not work in them. The plugin ignores all other properties.

```markdown Waves.md
---
paper: twocolumn
paper-format: 1
title: Damped waves on a string
authors: [First Author, Second Author]
keywords:
  - waves
  - damping
lang: en-GB
---

## Introduction
```

```result
title: Damped waves on a string
authors: First Author; Second Author
keywords: waves; damping
language: en-gb
numbers: IEEE
12: Section I, “Introduction”
```

One name does not need a list. A template name that does not exist gives a notice, and the paper then uses `article`.

```markdown Damped waves.md
---
paper: letter
authors: First Author
---

## Introduction
```

```result
title: Damped waves
authors: First Author
language: en-us
numbers: plain
6: Section 1, “Introduction”
```

The language sets the hyphens. The plugin has patterns for `en-us`, `en-gb`, `es`, `fr`, `it`, and `pt`. Text in another language, and a word of more than 100 letters, get no hyphens.

### Templates

| Template | Page | Text | Numbers |
| --- | --- | --- | --- |
| `article` | US Letter, one column | Latin Modern, 11 pt | 1, 1.1, Figure 1, Table 1 |
| `twocolumn` | US Letter, two columns | TeX Gyre Termes, 10 pt | I, A, Fig. 1, TABLE I |
| `lecture` | US Letter, one column | Latin Modern, 12 pt | 1, 1.1, Figure 1, Table 1 |

## Block IDs

A block ID gives a block a label, so that a link can find it. It consists of `^` and then letters, digits, and hyphens. Links ignore the difference between capital and small letters.

You can write the ID in two places:

- On a line of its own below the block, with an empty line under it. This place always works.
- At the end of the last line of a paragraph, a heading, an image, or a `$$…$$` line, after a space. After the closing `$$` line of a longer equation, it breaks the equation.

The ID of a table stands below the table, and not in the line of its caption.

The start of the ID tells the plugin what the block is:

| ID | Effect |
| --- | --- |
| `^eq-…` | Numbers an equation |
| `^fig-…` | Numbers a figure that has no caption |
| `^tbl-…` | Numbers a table that has no caption |
| `^nonum…` | Takes the number from a heading |

Other blocks can have any ID. Use `^sec-…` for headings and `^thm-…` for theorems, because they are easy to read.

When two blocks have the same ID, links go to the last one, as in Obsidian.

```markdown note.md
$$a = 1$$ ^eq-same

$$b = 2$$ ^eq-same

See [[#^eq-same]] and [[#^EQ-SAME]].
```

```result
1: Eq. (1), ^eq-same
3: Eq. (2), ^eq-same
5: [[#^eq-same]] shows Eq. (2)
5: [[#^EQ-SAME]] shows Eq. (2)
```

An ID inside a callout belongs to the whole callout, except when it labels an equation, a figure, a table, or another callout.

## Headings

Every heading has a number, except when its ID starts with `^nonum`. The highest level in the note is a section, whatever its level. So a paper can start its sections with `#` or with `##`. A level that the note skips counts as 0.

```markdown note.md
## Methods

### Materials

#### Strings ^sec-strings

## Results

#### Too deep

## Acknowledgments ^nonum-thanks

See [[#^sec-strings]] and [[#^nonum-thanks]].
```

```result
1: Section 1, “Methods”
3: Section 1.1, “Materials”
5: Section 1.1.1, “Strings”, ^sec-strings
7: Section 2, “Results”
9: Section 2.0.1, “Too deep”
11: heading without a number, “Acknowledgments”, ^nonum-thanks
13: [[#^sec-strings]] shows Section 1.1.1
13: [[#^nonum-thanks]] shows its own text
```

The template `twocolumn` numbers headings as IEEE papers do. A heading of the fourth level stands in the first line of its paragraph.

```markdown note.md
---
paper: twocolumn
---

## Methods

### Materials

#### Strings

##### Steel ^sec-steel

See [[#^sec-steel]].
```

```result
title: note
language: en-us
numbers: IEEE
5: Section I, “Methods”
7: Section I-A, “Materials”
9: Section I-A1, “Strings”
11: Section I-A1a, “Steel”, ^sec-steel
13: [[#^sec-steel]] shows Section I-A1a
```

## Equations

An equation has a number only when its ID starts with `^eq-`. It is a `$$` block, or a line that holds nothing but `$$…$$`. Equations inside callouts and lists count, too.

````markdown note.md
$$
E = mc^2
$$

^eq-energy

$$
F = ma
$$

$$a^2 + b^2 = c^2$$ ^eq-triangle

> [!note]
> $$
> x = y
> $$
>
> ^eq-inside
````

```result
1: Eq. (1), ^eq-energy
7: equation without a number
11: Eq. (2), ^eq-triangle
13: note without a number
14: Eq. (3), ^eq-inside
```

## Figures

A figure is an image that is alone in its paragraph, or a [`live` block](#live-figures). It has a number when it has a caption or an ID that starts with `^fig-`.

The caption of an image is the text after the first `|`. These parts can follow the caption, in this order:

1. `wide` makes the figure span both columns.
2. A number such as `300` is the width in pixels, and `300x200` is the width and the height.

```markdown note.md
![[string.png|A string at rest]]

![[string.png|A string in motion, with $k = 2$|wide|300]]

![[string.png|300]]

^fig-plain

![[string.png]]

![A Markdown image|300](string.png)

Text beside ![[string.png|an image]] makes no figure.
```

```result
1: Figure 1, “A string at rest”
3: Figure 2, “A string in motion, with $k = 2$”, wide
5: Figure 3, ^fig-plain
9: figure without a number
11: Figure 4, “A Markdown image”
```

The image types are `avif`, `bmp`, `gif`, `jpg`, `jpeg`, `png`, `svg`, and `webp`.

## Tables

A paragraph that starts with `Table:` is the caption of the table below it. Leave one empty line between the two. A table has a number when it has a caption or an ID that starts with `^tbl-`.

Obsidian aligns the columns of a table in the file when the cursor goes into it. Only the spaces change. Obsidian does so without the plugin, too.

```markdown note.md
Table: Decay of three strings

| String | Decay |
| --- | --- |
| Steel | 0.2 |

^tbl-decay

| String | Length |
| --- | --- |
| Steel | 1.5 |

^tbl-length

| Not | numbered |
| --- | --- |

See [[#^tbl-decay]].
```

```result
3: Table 1, “Decay of three strings”, ^tbl-decay
9: Table 2, ^tbl-length
15: table without a number
18: [[#^tbl-decay]] shows Table 1
```

## Callouts

These callouts are theorems: `theorem`, `lemma`, `proposition`, `corollary`, `definition`, `example`, and `remark`. They always have a number, and all of them share one counter. The text after the type is the name of the theorem.

These callouts have an effect, but no number:

| Callout | Effect |
| --- | --- |
| `proof` | Ends with a box |
| `abstract` | Is the abstract, and holds the keywords |
| `only-print` | Shows only in the pages, the PDF, and the source exports |
| `only-screen` | Shows only in Reading view and the HTML file |

The editor always shows both `only-` callouts, with a mark. Every other callout keeps its own look.

```markdown note.md
> [!abstract]
> We measure how strings lose energy.

> [!definition] Decay
> The **decay** is the number $\gamma$.

> [!theorem] Strings stop ^thm-stop
> For $\gamma > 0$, every string comes to rest.

> [!proof]
> By [[#^lem-energy]].

> [!lemma]
> The energy never grows.

^lem-energy

> [!only-print]
> A film of the string is on our web page.
```

```result
1: abstract without a number
4: Definition 1, “Decay”
7: Theorem 2, “Strings stop”, ^thm-stop
10: proof without a number
11: [[#^lem-energy]] shows Lemma 3
13: Lemma 3, ^lem-energy
18: only-print without a number
```

## References

A link to a block ID shows the kind and the number of the block. It works for sections, equations, figures, tables, and theorems. A link to any other block keeps its own text.

| Link | Shows |
| --- | --- |
| `[[#^fig-wave]]` | The number, such as Figure 1 |
| `[[#^fig-wave\|this picture]]` | Your own words |
| `[[#^fig-wave\|page]]` | The page of the block in the pages, the PDF, and the source exports; elsewhere the word page |
| `[[Methods#^eq-wave]]` | The number of a block in another paper note |

In a table, write `\|` in place of `|`, as Obsidian asks. A link that leads nowhere shows a warning.

```markdown note.md
$$u = 0$$ ^eq-rest

A plain paragraph. ^p-plain

See [[#^eq-rest]], [[#^eq-rest|the state of rest]], [[#^eq-rest|page]], and [[#^p-plain]].

See [[#^eq-lost]] and [[Lost note#^eq-rest]].

See [[Methods#^eq-first]] in another note.
```

```markdown Methods.md
$$v = 0$$ ^eq-first
```

```result
1: Eq. (1), ^eq-rest
3: paragraph without a number, ^p-plain
5: [[#^eq-rest]] shows Eq. (1)
5: [[#^eq-rest|the state of rest]] shows the state of rest
5: [[#^eq-rest|page]] shows page
5: [[#^p-plain]] shows its own text
7: [[#^eq-lost]] shows a warning: There is no block with the ID ^eq-lost in this note.
7: [[Lost note#^eq-rest]] shows a warning: There is no note “Lost note”, so ^eq-rest cannot be found.
9: [[Methods#^eq-first]] shows Eq. (1)
```

## Citations

Write `[@key]` to cite an entry of the `.bib` file, or `[@first; @second]` to cite several. A key has no spaces and none of the characters `; , [ ] @`. The paper then ends with the list of the entries that it cites. The list has the style of the IEEE, and its order is the order of the first citations. The pages, the PDF, and the HTML file leave out an entry that only hidden text cites, such as an `only-screen` callout in the PDF. The other entries keep their numbers, so a number can be missing there.

The path of the `.bib` file starts from the folder of the note, and `../` goes one folder up. The file must be inside the vault. When a key occurs twice in the file, the first entry counts. When the plugin cannot read the file, every citation shows `[?]`, with a warning that names the file.

```markdown papers/Waves.md
---
paper: article
bibliography: ../refs.bib
---

Strings lose energy [@smith2024; @ito1999], as others found [@lost].
```

```bibtex refs.bib
@article{ito1999,
  author = {Ito, Kenji},
  title = {Strings in air},
  journal = {Journal of Waves},
  year = {1999},
  volume = {4},
  pages = {10--19}
}

@book{smith2024,
  author = {Smith, Ada and Lee, Bo},
  title = {The Theory of Strings},
  publisher = {Harbour Press},
  address = {Bergen},
  year = {2024}
}
```

```result
title: Waves
language: en-us
numbers: plain
6: [@smith2024; @ito1999] shows [1], [2]
6: [@lost] shows [?] and a warning: There is no entry “lost” in “../refs.bib”.
reference: [1] A. Smith and B. Lee, The Theory of Strings. Bergen: Harbour Press, 2024.
reference: [2] K. Ito, “Strings in air,” Journal of Waves, vol. 4, pp. 10–19, 1999.
```

With `citations: author-year`, the paper shows names and years. The list is then in the order of the names. Works by the same authors in the same year get the letters a, b, and so on.

```markdown Waves.md
---
paper: article
bibliography: refs.bib
citations: author-year
---

Strings lose energy [@smith2024; @ito1999a], also in water [@ito1999b].
```

```bibtex refs.bib
@book{ito1999a, author = {Ito, Kenji}, title = {Air}, publisher = {Harbour Press}, year = {1999}}
@book{ito1999b, author = {Ito, Kenji}, title = {Water}, publisher = {Harbour Press}, year = {1999}}
@book{smith2024, author = {Smith, Ada and Lee, Bo and Berg, Cy}, title = {Strings}, publisher = {Harbour Press}, year = {2024}}
```

```result
title: Waves
language: en-us
numbers: plain
citations: author-year
7: [@smith2024; @ito1999a] shows (Smith et al., 2024; Ito, 1999a)
7: [@ito1999b] shows (Ito, 1999b)
reference: Ito, K. (1999a). Air. Harbour Press.
reference: Ito, K. (1999b). Water. Harbour Press.
reference: Smith, A., Lee, B., and Berg, C. (2024). Strings. Harbour Press.
```

## Footnotes

Footnotes are those of Obsidian. The order of the first calls gives the numbers. Pages show a footnote at the bottom of its column.

```markdown note.md
One[^late] and two[^early], then one again[^late], and three^[A short note.].

[^early]: The second footnote.
[^late]: The first footnote.
```

```result
1: [^late] is footnote 1
1: [^early] is footnote 2
1: [^late] is footnote 1
1: inline footnote is footnote 3
```

## Live figures

A `live` code block holds a figure that a program draws. The settings come first, one on each line, as `name: value`. Then comes a line with `---`, and then the code. A `live` block is a figure like an image, so its caption and its ID work the same way.

````markdown note.md
```live
caption: A damped wave. Its height decays with time at the rate $\gamma$.
height: 220
still: 1.5
params:
  gamma: { min: 0, max: 2, value: 0.4 }
---
export function frame({ ctx, w, h, t, p }) {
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

```result
1: Figure 1, “A damped wave. Its height decays with time at the rate $\gamma$.”, ^fig-wave
1: scene, height 220, still 1.5, duration 10, gamma from 0 to 2 at 0.4
```

No code runs until the reader presses **Run** and sees the code. The plugin asks again when something outside the editor changes the code, or when you paste or drop text into it.

### Settings

| Setting | Value | Default |
| --- | --- | --- |
| `type` | `scene` for a drawing, or `widget` for a small interface | `scene` |
| `caption` | Markdown text on one line, or a YAML block of text | No caption |
| `height` | Height in pixels, from 20 to 2000 | 240 |
| `span` | 1, or 2 for a figure that spans both columns | 1 |
| `still` | Time of the printed picture, from 0 to 3600 seconds; scenes only | 0 |
| `duration` | Seconds until the figure starts again, from 0 to 3600; scenes only | 10 |
| `params` | The sliders of a scene, or the values of a widget | None |
| `src` | A file of the vault that holds the code | The code is in the block |
| `data` | One file of the vault that the code can read, or a list | None |
| `image` | A file of the vault with the printed picture; widgets only | None |

A figure with `duration: 0` does not depend on time, so it has no clock. The width of a figure is the width of the text.

Every name in `params` gives a slider. It needs the numbers `min`, `max`, and `value`, with the value between the other two. A figure can have 50 sliders.

```markdown note.md
~~~live
caption: |
  Two strings,
  side by side
span: 2
duration: 0
params:
  k: { min: 1, max: 9, value: 3 }
  shift: { min: -1.5, max: 1.5, value: 0 }
data: [data/lengths.json, data/names.json]
src: figures/strings.js
~~~
```

```js figures/strings.js
export function frame({ ctx, p, kit, data }) {
  data['lengths.json'].forEach((length, n) => {
    const y = 60 * (n + 1);
    ctx.fillRect(100 + 20 * p.shift, y, 20 * p.k * length, 4);
    kit.text(data['names.json'][n], 40, y);
  });
}
```

```json data/lengths.json
[1, 1.5]
```

```json data/names.json
["steel", "nylon"]
```

```result
1: Figure 1, “Two strings, side by side”, wide
1: scene, height 240, still 0, duration 0, k from 1 to 9 at 3, shift from -1.5 to 1.5 at 0, code in figures/strings.js, data data/lengths.json, data data/names.json
```

The paths of `src`, `data`, and `image` start from the root of the vault. The name of the file alone also works. Paths that leave the vault, and web addresses, are refused.

### Errors in the settings

A figure with an error shows the error below its place, with the line of the note.

````markdown note.md
```live
height: 5
---
```

```live
color: red
---
```

```live
type: film
---
```

```live
span: 3
---
```

```live
caption: No code
```

```live
caption: Two programs
src: figures/strings.js
---
export function frame() {}
```

```live
params:
  k: { min: 1, max: 9 }
---
```

```live
params: [k]
---
```

```live
type: widget
still: 2
---
```

```live
image: still.png
---
```

```live
export function frame() {}
```

```live
caption: A wrong bracket
---
export function frame({ ctx }) {
  ctx.fillRect(0, 0, 10, 10;
}
```
````

```result
1: figure without a number
2: error: "height" must be a number from 20 to 2000.
6: figure without a number
7: error: There is no setting named "color".
11: figure without a number
12: error: "type" must be scene or widget.
16: figure without a number
17: error: "span" must be 1 or 2.
21: Figure 1, “No code”
22: error: Put a line with --- between the settings and the code.
25: Figure 2, “Two programs”
27: error: Use either "src" or code in the block, not both.
32: figure without a number
34: error: "k" needs numbers for min, max and value, with the value between the other two.
38: figure without a number
39: error: "params" must list one parameter on each line.
43: figure without a number
45: error: A widget has no setting "still".
49: figure without a number
50: error: A scene has no setting "image".
54: figure without a number
55: error: Write each setting as "name: value", and put a line with --- above the code.
58: Figure 3, “A wrong bracket”
62: error: SyntaxError: Unexpected token
```

### Code of a scene

The code is a JavaScript module. It must export a function `frame`, which draws the figure at one moment. The plugin owns the clock, so the same time and the same parameters must always give the same picture. This rule makes the slider for the time, the printed picture, and the film possible.

`frame` receives one object with these fields:

| Field | Meaning |
| --- | --- |
| `ctx` | A 2D canvas context. It is empty at every call, and its units are CSS pixels. |
| `w`, `h` | Width and height of the figure in CSS pixels |
| `t` | Time in seconds, from 0 to the duration |
| `p` | Values of the parameters, by name |
| `kit` | [Drawing tools](#the-kit) |
| `data` | Content of the [data files](#data-files), by file name |
| `state` | State of the [simulation](#simulations), if there is one |

The function draws on `ctx`, or it returns an SVG image as text. The text can have 2,000,000 characters. The function may be `async`.

````markdown note.md
```live
caption: A circle as SVG text
height: 100
---
export const frame = ({ w, h, t, kit }) => `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">
    <circle cx="${w / 2}" cy="50" r="${20 + 10 * Math.sin(t)}" fill="${kit.colors.blue}"/>
  </svg>`;
```
````

```result
1: Figure 1, “A circle as SVG text”
1: scene, height 100, still 0, duration 10
```

The code runs without Obsidian, Node, the vault, and the network. It cannot import other modules, and WebGL, workers, and the console do not work.

### Simulations

A simulation cannot jump to a time, because each step needs the one before. Export these names, and the plugin counts the steps:

| Export | Meaning |
| --- | --- |
| `init({ p, kit, data })` | Returns the state at time 0 |
| `step({ state, t, dt, p, kit, data })` | Moves the state on by `dt` seconds. It changes the state, or it returns a new one. |
| `dt` | Seconds in one step, at least 0.001. The default is 1/60. |

The plugin starts again from time 0 when the time goes back or when a parameter changes. `Math.random()` gives the same numbers in every run.

````markdown note.md
```live
caption: A falling ball
height: 150
duration: 4
still: 0.5
params:
  bounce: { min: 0, max: 1, value: 0.8 }
---
export const dt = 0.01;
export const init = () => ({ y: 0, speed: 0 });

export function step({ state, dt, p }) {
  state.speed += 9.8 * dt;
  state.y += state.speed * dt;
  if (state.y > 1) {
    state.y = 1;
    state.speed *= -p.bounce;
  }
}

export function frame({ ctx, w, h, state, kit }) {
  ctx.fillStyle = kit.colors.orange;
  ctx.beginPath();
  ctx.arc(w / 2, 10 + state.y * (h - 20), 10, 0, 7);
  ctx.fill();
}
```
````

```result
1: Figure 1, “A falling ball”
1: scene, height 150, still 0.5, duration 4, bounce from 0 to 1 at 0.8
```

### The kit

`kit` helps a figure to look like the paper around it:

| Tool | Effect |
| --- | --- |
| `kit.colors` | The colors `ink`, `muted`, `grid`, `blue`, `orange`, `green`, and `red`, for a light or a dark sheet |
| `kit.text(words, x, y, style)` | Writes text in the font of the paper. The style can hold `size`, `align`, `baseline`, `italic`, and `color`. |
| `kit.arrow(x1, y1, x2, y2, color, lineWidth)` | Draws an arrow from the first point to the second |
| `kit.axes({ x, y, xLabel, yLabel })` | Draws axes that fill the figure. `x` and `y` are pairs such as `[0, 10]`. |
| `kit.ease(progress)` | Turns a steady progress from 0 to 1 into one that starts and ends slowly |
| `kit.random()` | A number from 0 up to 1, the same in every run |

`kit.axes` returns the box of the axes as `left`, `right`, `top`, and `bottom`. It also returns the functions `x` and `y`, which turn a value into a position. The tools draw on `ctx`, so an SVG figure can use only the colors, `ease`, and `random`.

### Data files

The code finds each file of `data` under its name, without the folder:

| File | The code receives |
| --- | --- |
| `.json` | The value in the file |
| `.csv` | A list with one object for each row. The first row gives the names, and cells that hold a number become numbers. |
| Other text in UTF-8 | The text |
| Any other file | The bytes, as a `Uint8Array` |

Two files must not have the same name. The figure draws again when a file changes.

````markdown note.md
```live
caption: Measured decay
height: 200
duration: 0
data: decay.csv
---
export function frame({ ctx, kit, data }) {
  const rows = data['decay.csv'];
  const axes = kit.axes({ x: [0, 3], y: [0, 1], xLabel: 'time (s)', yLabel: 'height' });
  for (const { time, height } of rows) {
    ctx.fillStyle = kit.colors.blue;
    ctx.fillRect(axes.x(time) - 3, axes.y(height) - 3, 6, 6);
  }
}
```
````

```csv decay.csv
time,height
0,1
1,0.55
2,0.3
3,0.17
```

```result
1: Figure 1, “Measured decay”
1: scene, height 200, still 0, duration 0, data decay.csv
```

### Widgets

A block with `type: widget` holds a small interface of its own, such as a button or a form. The module has the shape of [anywidget](https://anywidget.dev), so many widgets for Jupyter also work here.

| Export | Meaning |
| --- | --- |
| `render({ model, el, data })` | Puts the interface into the element `el`. It is required. |
| `initialize({ model, data })` | Runs once, before `render` |
| `snapshot({ model, data, width, height })` | Returns the printed picture, as SVG text or as a canvas |

The module can export these names, or one default object that holds them. `render` and `initialize` can return a function that cleans up.

`params` gives the start values of the model. They can be any plain YAML values.

| Method | Effect |
| --- | --- |
| `model.get(name)` | Reads a value |
| `model.set(name, value)` | Changes a value |
| `model.on('change:name', callback)` | Calls back after each change of a value. `change` stands for all values. |
| `model.off('change:name', callback)` | Ends that |
| `model.save_changes()` | Does nothing, because every change counts at once |

Changed values last until Obsidian closes or `params` changes in the block. They never change the note.

````markdown note.md
```live
type: widget
caption: A counter
height: 60
params: { count: 3 }
---
function render({ model, el }) {
  const button = document.createElement('button');
  const show = () => (button.textContent = `count is ${model.get('count')}`);
  button.addEventListener('click', () => model.set('count', model.get('count') + 1));
  model.on('change:count', show);
  show();
  el.append(button);
}

const snapshot = ({ model, width, height }) => `
  <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">
    <text x="10" y="30">count is ${model.get('count')}</text>
  </svg>`;

export default { render, snapshot };
```
````

```result
1: Figure 1, “A counter”
1: widget, height 60, values {"count":3}
```

A widget has no network, no storage, no clipboard, no dialogs of its own, and no downloads. It cannot open windows. It gets keys only after a click.

### The printed picture

The pages and the exports show each figure at rest:

- For a scene, it is the picture at the time of `still`, with the `value` of each parameter. The button **Use as still** writes both into the block.
- For a widget, it is the file of `image`, or else the result of `snapshot`. A widget with neither gives a framed notice.
- For a figure that has not run yet, it is a framed notice.

In a PDF, the picture has 288 dots per inch. An SVG text of at most 200,000 characters stays a vector graphic when it holds only shapes, text, and gradients. Filters, animations, `use`, and `style` make it a picture with dots.

In an HTML file, a scene that may run in your vault still runs, without a network. A widget is a picture there, unless the author turns on **Let the widget run in the file** in the dialog. Its code can then send data from the file over the network, because a browser cannot stop that.

## Papers from several notes

The property `chapters` makes a paper from several notes. The note that holds it is the main note, and the notes in the list are its parts. Each item is a link in quotes. The text of the main note comes first, and the parts follow in the order of the list.

All parts share one row of numbers, one list of references, and one scale of headings. The main note sets the template, the bibliography, and the style of the citations. Each part needs the property `paper`, too. The title and the authors of a part show only in the part itself, so start each part with a heading. Below its title, the part names the main note with a link. The pages and the exports do not have this line.

```markdown Thesis.md
---
paper: article
title: Strings
chapters:
  - "[[Methods]]"
  - "[[Results|What we found]]"
---

# Introduction

The chapter [[Results#^sec-results]] uses [[Methods#^eq-decay]].
```

```markdown Methods.md
---
paper: lecture
title: How we measure
---

# Methods

$$h = e^{-\gamma t}$$ ^eq-decay
```

```markdown Results.md
---
paper: article
title: What we found
---

# Results ^sec-results

## Steel

$$\gamma = 0.2$$ ^eq-steel
```

```result
Thesis.md:
title: Strings
language: en-us
numbers: plain
9: Section 1, “Introduction”
11: [[Results#^sec-results]] shows Section 3
11: [[Methods#^eq-decay]] shows Eq. (1)
Methods.md:
title: How we measure
language: en-us
numbers: plain
6: Section 2, “Methods”
8: Eq. (1), ^eq-decay
Results.md:
title: What we found
language: en-us
numbers: plain
6: Section 3, “Results”, ^sec-results
8: Section 3.1, “Steel”
10: Eq. (2), ^eq-steel
```

A part cannot have parts of its own. The title block of the main note says what is wrong with the list.

```markdown Thesis.md
---
paper: article
chapters: ["[[Methods]]", "[[Methods]]", "[[Lost]]", "[[Diary]]", "[[Book]]", "[[Thesis]]", Results]
---
```

```markdown Methods.md
---
paper: article
---
```

```markdown Diary.md
---
tags: private
---
```

```markdown Book.md
---
paper: article
chapters: "[[Methods]]"
---
```

```result
problem: “Methods” is in the list of parts twice, and only the first one counts.
problem: There is no note “Lost”, so this part is missing.
problem: “Diary” is not a part, because it has no property “paper”.
problem: “Book” lists parts of its own. They are not in this paper, because a part cannot have parts.
problem: “Thesis” lists itself as a part.
problem: Each item of the property “chapters” must be a link in quotes, such as "[[Methods]]".
Thesis.md:
title: Thesis
language: en-us
numbers: plain
Methods.md:
title: Methods
language: en-us
numbers: plain
Book.md:
title: Book
language: en-us
numbers: plain
```

When two main notes list the same part, neither of them counts for the part. It keeps its own numbers and settings, and its title block names both notes. The pages and the exports of each main note still hold the part, with the numbers of that paper.

```markdown Methods.md
---
paper: article
---

$$h = 1$$ ^eq-height
```

```markdown Thesis.md
---
paper: twocolumn
chapters: "[[Methods]]"
---

$$a = b$$
```

```markdown Other.md
---
paper: twocolumn
chapters: "[[Methods]]"
---
```

```result
problem: “Other” and “Thesis” both list this note as a part, so it keeps its own numbers and settings.
title: Methods
language: en-us
numbers: plain
5: Eq. (1), ^eq-height
```

With one main note, the same part takes its template and its numbers from there.

```markdown Methods.md
---
paper: article
---

$$h = 1$$ ^eq-height
```

```markdown Thesis.md
---
paper: twocolumn
chapters: "[[Methods]]"
---

$$a = b$$ ^eq-first
```

```result
part of: Thesis
title: Methods
language: en-us
numbers: IEEE
5: Eq. (2), ^eq-height
```

A list of parts can have 200 items, and the plugin ignores the others. The title block shows each problem once. After ten problems, it shows only the number of the others.

The dialog of each export names the other notes whose text goes into the export. These are the parts, and in a PDF or an HTML file also the embedded notes. With each note, it names the images and files that are not in the main note. It also names the images and files of the main note, first those outside the folder of that note. The LaTeX and Typst exports leave embedded notes out.

A LaTeX or Typst export also has a `.bib` file. It holds only the entries that the paper cites, and only the fields that a reference list can print. Fields such as `file`, `abstract`, `annote`, and `keywords` stay out. The fields `note` and `howpublished` can hold a private remark, so the dialog shows their text next to the path of the file.

## Limits

These limits keep a note from stopping Obsidian:

| What | Limit |
| --- | --- |
| Quotes, callouts, and lists inside each other | 100 levels |
| Parts of a paper | 200 |
| Code of a figure | 1 MB |
| Data files of a figure | 50 files, 10 MB together |
| Sliders of a scene | 50 |
| Start values of a widget | 1 MB of text |
| Picture of a widget (`image`) | 10 MB |
| Figures that move at the same time | 4; the others show a picture at rest |
| Memory of a figure | 1 GB |
| Time without an answer from a figure | 0.8 seconds, then the plugin stops it |
| Work to reach one moment of a simulation | About 20 seconds |

The format also has these gaps:

- The plugin does not find a citation or a link that a line break splits.
- A YAML comment behind a `caption` becomes part of the caption.
- There is no property for the affiliations of authors.

## Without the plugin

The note opens as a normal Markdown note, and nothing in it is lost:

| Part of the paper | What Obsidian shows |
| --- | --- |
| Properties | Properties |
| Headings, equations, tables, footnotes | The same, without numbers |
| Block IDs | Nothing in Reading view; the ID in the editor |
| References | Links that work, and that show the ID or your own words |
| Citations | The text `[@key]` |
| Theorems, proofs, abstract, `only-` callouts | Callouts |
| Images | Images, without the caption |
| Caption of a table | A paragraph that starts with `Table:` |
| `live` blocks | Code blocks, with the settings and the code |
| Parts of a paper | Links in the property `chapters` |

## Changes of the format

A new version of the plugin must open every paper of version 1. A change that breaks an old paper gets a new number for `paper-format`.
