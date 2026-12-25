```live
caption: A damped wave. Its height decays with time at the rate $\gamma$.
height: 220
duration: 10
still: 1.5
params:
  gamma: { min: 0, max: 2, value: 0.4 }
---
// Change this line: the height of the wave at place x and time t.
const wave = (x, t, p) => Math.exp(-p.gamma * t) * Math.sin(2 * x - 4 * t);

export function frame({ ctx, t, p, kit }) {
  const axes = kit.axes({ x: [0, 12], y: [-1, 1], xLabel: 'x', yLabel: 'u(x, t)' });
  ctx.strokeStyle = kit.colors.blue;
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let x = 0; x <= 12; x += 0.03) ctx.lineTo(axes.x(x), axes.y(wave(x, t, p)));
  ctx.stroke();
}
```

^fig-wave
