---
paper: article
title: Damped waves on a plucked string
authors: [First Author, Second Author]
keywords: [waves, damping, strings]
---

> [!abstract]
> A plucked string loses energy to the air. We measure how fast its amplitude decays, and we show that a single rate describes the decay of every string in [[#^tbl-rates]].

## Introduction

A plucked string loses energy to the surrounding air, so its amplitude decreases over time, as [[#^fig-rest]] shows. The displacement follows [[#^eq-wave]], and [[#^thm-decay|the main theorem]] gives its limit. [[#^sec-model]] derives the approximation, and [[labels#^thm-decay]] repeats it for another geometry. A reference to [[#^fig-missing]] has no target.

![[string.svg|A string at rest, with amplitude $A_0$. The caption is long enough to need a second line on a sheet of normal width|300]]

^fig-rest

## Model ^sec-model

The displacement of a string with damping rate $\gamma$ is

$$
u(x,t) = A_0 e^{-\gamma t}\sin(kx - \omega t),
$$

^eq-wave

where $k$ is the wave number. The energy has no number:

$$
E(t) = \int_0^L \left(\frac{\partial u}{\partial t}\right)^2 dx
$$

### Limits

In one paragraph $$a = b$$ stays inside, and the next line counts:
$$ \omega = \sqrt{c^2 k^2 - \gamma^2} $$
^eq-omega

> [!theorem] Decay
> For $\gamma > 0$ the wave in [[#^eq-wave]] tends to zero:
>
> $$
> \lim_{t \to \infty} u(x,t) = 0.
> $$
> ^eq-limit
>
> The limit [[#^eq-limit]] holds uniformly.

^thm-decay

> [!proof]
> The exponential factor in [[#^eq-wave]] bounds the displacement.

> [!definition]
> A string is *quiet* when its amplitude is below one percent.

^def-quiet

## Results

Table: Decay rates of three strings, with $\gamma$ in inverse seconds

| String | Rate | Source |
| ------ | ---- | ------ |
| Steel  | 0.4  | [[#^eq-wave]] |
| Nylon  | 1.1  | [[#^def-quiet]] |

^tbl-rates

- A list item with an equation

  $$ \gamma = 0.4 $$
  ^eq-list

- [[#^eq-list]] closes the list.

| A | B |
| - | - |
| 1 | 2 |

^tbl-plain

> [!only-print]
> This remark is only on paper.

> [!only-screen]
> This remark is only on a screen.

## Thanks ^nonum-thanks

We thank the reviewers.

نص عربي يختبر اتجاه الفقرة من اليمين إلى اليسار داخل الورقة.
