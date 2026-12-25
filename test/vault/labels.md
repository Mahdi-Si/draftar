---
paper: article
title: One block of each kind
---

## Sources ^sec-sources

A string is fixed at both ends and released from rest. ^p-text

$$
u(x,t) = e^{-\gamma t}\sin(kx - \omega t)
$$

^eq-gap

$$
E(t) = E_0 e^{-2\gamma t}
$$
^eq-tight

$$ c = \sqrt{T/\mu} $$ ^eq-inline

```live
caption: A damped wave
span: 2
---
export function frame({ ctx, w, h }) {
  ctx.fillRect(0, 0, w, h);
}
```

^fig-live

![[string.svg|A string at rest|wide]]

^fig-image

![[string.svg|A string in motion|wide]] ^fig-same-line

![[string.svg|300]]

![[string.svg|Caption with a size|wide|300]]

![A Markdown image|wide|120](string.svg)

Table: Decay rates of three strings

| String | Rate |
| ------ | ---- |
| Steel  | 0.4  |
| Nylon  | 1.1  |

^tbl-rates

> [!theorem] Decay
> For $\gamma > 0$ the wave tends to zero.
>
> $$
> \lim_{t \to \infty} u(x,t) = 0
> $$
> ^eq-inside

^thm-decay

> [!lemma]
> The lemma has no title. ^lem-inside

> [!proof]- Folded proof
> It follows from the bound.

Last paragraph with a footnote.[^1]

[^1]: The footnote text.
