---
paper: article
title: Damped waves on a string
authors: [Lena Marsh, Tomas Eikeland]
keywords: [waves, damping, plucked string]
bibliography: refs.bib
---

> [!abstract]
> A plucked string moves strongly at first and then comes to rest. We describe this motion with one linear equation, in which a single number, the decay rate, stands for all losses. We solve the equation for a string with fixed ends, and we show that its energy never grows. A figure lets the reader change the decay rate and see the result.

## Introduction

A guitar string sounds for a few seconds after the finger leaves it. Its energy goes into the air, into the bridge, and into the string itself [@brandal2019]. Each of these losses is complicated, but their sum often acts like a simple friction that is proportional to the speed of the string [@castellan2015; @okonjo2022].

This paper follows that idea. [[#^sec-model]] states the equation and its solution, and [[#^sec-energy]] shows where the energy goes. [[#^fig-string]] shows the motion.

```live
caption: A string of length 1 m after a pluck, with the wave speed 2 m/s. The blue line is the string, and the pale lines are its last positions. The dashed lines are the first shape and its mirror image, multiplied by $e^{-\gamma t}$.
height: 260
duration: 6
still: 0.8
params:
  gamma: { min: 0, max: 2, value: 0.4 }
  pluck: { min: 0.1, max: 0.9, value: 0.3 }
---
const c = 2;

// The string at rest in the hand: a triangle with its corner at d.
const start = (x, d) => (x < d ? x / d : (1 - x) / (1 - d));

// The sum of the first 60 modes at place x and time t.
function string(x, t, { gamma, pluck: d }) {
  let u = 0;
  for (let n = 1; n <= 60; n++) {
    const k = n * Math.PI;
    const omega = Math.sqrt((k * c) ** 2 - gamma ** 2);
    const a = (2 * Math.sin(k * d)) / (k * k * d * (1 - d));
    u += a * Math.sin(k * x) * (Math.cos(omega * t) + (gamma / omega) * Math.sin(omega * t));
  }
  return u * Math.exp(-gamma * t);
}

export function frame({ ctx, t, p, kit }) {
  const axes = kit.axes({ x: [0, 1], y: [-1.1, 1.1], xLabel: 'place x (m)', yLabel: 'displacement u (mm)' });
  const curve = (f) => {
    ctx.beginPath();
    for (let i = 0; i <= 200; i++) ctx.lineTo(axes.x(i / 200), axes.y(f(i / 200)));
    ctx.stroke();
  };

  const height = Math.exp(-p.gamma * t);
  ctx.strokeStyle = kit.colors.orange;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  curve((x) => height * start(x, p.pluck));
  curve((x) => -height * start(1 - x, p.pluck));
  ctx.setLineDash([]);

  ctx.strokeStyle = kit.colors.blue;
  for (let n = 6; n >= 0; n--) {
    const then = t - 0.025 * n;
    if (then < 0) continue;
    ctx.globalAlpha = n ? 0.4 - 0.055 * n : 1;
    ctx.lineWidth = n ? 1.5 : 3;
    curve((x) => string(x, then, p));
  }

  ctx.fillStyle = kit.colors.ink;
  for (const x of [0, 1]) {
    ctx.beginPath();
    ctx.arc(axes.x(x), axes.y(0), 5, 0, 7);
    ctx.fill();
  }
}
```

^fig-string

## Model and solution ^sec-model

Let $u(x, t)$ be the displacement of the string at the place $x$ and the time $t$. The string has the length $L$, the wave speed $c$, and the decay rate $\gamma \ge 0$. It obeys

$$
\frac{\partial^2 u}{\partial t^2} + 2\gamma \frac{\partial u}{\partial t} = c^2 \frac{\partial^2 u}{\partial x^2},
$$

^eq-wave

with $u(0, t) = u(L, t) = 0$ at the fixed ends. A finger pulls the string to the height $h$ at the place $d$ and lets it go at $t = 0$. If $\gamma < \pi c / L$, the motion is a sum of modes $q_n(t) \sin(n \pi x / L)$, and [[#^eq-wave]] gives

$$
q_n(t) = a_n e^{-\gamma t} \left( \cos \omega_n t + \frac{\gamma}{\omega_n} \sin \omega_n t \right).
$$

^eq-modes

The frequencies and the first heights of the modes are

$$
\omega_n = \sqrt{\left( \frac{n \pi c}{L} \right)^2 - \gamma^2}, \quad a_n = \frac{2 h L^2 \sin(n \pi d / L)}{n^2 \pi^2 d (L - d)}.
$$

^eq-frequencies

Every mode has the same factor $e^{-\gamma t}$. The damping therefore makes the sound weaker, but it hardly changes the pitch when $\gamma$ is small.

## Energy ^sec-energy

Let $\mu$ be the mass of the string per unit length. The energy is the sum of a part from the motion and a part from the tension:

$$
E(t) = \frac{\mu}{2} \int_0^L \left[ \left( \frac{\partial u}{\partial t} \right)^2 + c^2 \left( \frac{\partial u}{\partial x} \right)^2 \right] dx.
$$

^eq-energy

> [!theorem] The energy never grows
> Every smooth solution of [[#^eq-wave]] with fixed ends satisfies
> $$
> \frac{dE}{dt} = -2 \gamma \mu \int_0^L \left( \frac{\partial u}{\partial t} \right)^2 dx \le 0 .
> $$

^thm-energy

> [!proof]
> Differentiate [[#^eq-energy]] under the integral, and integrate the second term by parts. The boundary terms vanish, because the ends do not move. Then replace the second time derivative with the help of [[#^eq-wave]].

## Example

[[#^tbl-decay]] compares three strings of the same pitch, 220 Hz. The time in which the amplitude falls to one half is $\ln 2 / \gamma$, and the quality factor is $Q = \omega_1 / (2 \gamma)$. The decay rates are example values, and not measurements.

Table: Decay of three strings with the pitch 220 Hz

| String | $\gamma$ (1/s) | Half-life (s) | $Q$  |
| ------ | -------------- | ------------- | ---- |
| Steel  | 0.5            | 1.39          | 1382 |
| Nylon  | 1.5            | 0.46          | 461  |
| Gut    | 2.0            | 0.35          | 346  |

^tbl-decay

The steel string sounds four times as long as the gut string. By [[#^thm-energy]], no choice of $\gamma \ge 0$ can make a string louder after the pluck.

## Conclusion

One number is enough to describe how a string comes to rest in this model. Real strings lose their high modes faster than their low ones. A decay rate that depends on $n$ would be the next step.
