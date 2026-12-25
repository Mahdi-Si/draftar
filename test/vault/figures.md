---
paper: article
title: Figures of every kind
---

## Good figures

```live
caption: A canvas with the value $a$.
height: 100
still: 1
params:
  a: { min: 0, max: 10, value: 5 }
---
export function frame({ ctx, w, h, p }) {
  ctx.fillStyle = 'rgb(200, 0, 0)';
  ctx.fillRect(0, 0, (w * p.a) / 10, h);
}
```

^fig-canvas

```live
caption: An SVG string.
height: 100
---
export function frame({ w, h, t }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}"><rect x="${t}" width="50" height="50" fill="rgb(0, 200, 0)"/></svg>`;
}
```

^fig-svg

```live
caption: Code from a file.
height: 100
src: figures/wave.js
```

^fig-src

> [!note] A figure in a callout
> ```live
> caption: Inside a callout.
> height: 100
> ---
> export function frame({ ctx, w, h }) {
>   ctx.fillRect(0, 0, w, h);
> }
> ```

## Broken figures

```live
caption: A syntax error.
height: 60
---
export function frame({ ctx }) {
  ctx.fillRect(0, 0, 9, 9;
}
```

^fig-syntax

```live
caption: A runtime error.
height: 60
---
export function frame({ ctx }) {
  const missing = undefined;
  missing.value();
}
```

^fig-runtime

```live
caption: A wrong setting.
height: tall
---
export function frame() {}
```

^fig-setting

```live
caption: Not: YAML
---
export function frame() {}
```

^fig-yaml

```live
caption: A path out of the vault.
src: ../../secret.js
```

^fig-outside

```live
caption: A path to a web site.
src: https://server.test/a.js
```

^fig-web

```live
caption: No such file.
src: figures/none.js
```

^fig-none
