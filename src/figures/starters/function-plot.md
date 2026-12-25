```live
caption: The function $f(x) = \sin(a x) / x$, which tends to $a$ at $x = 0$.
height: 260
duration: 0
params:
  a: { min: 0.5, max: 5, value: 2 }
---
// Change this line: the function to plot.
const f = (x, p) => Math.sin(p.a * x) / x;

export function frame({ ctx, p, kit }) {
  const axes = kit.axes({ x: [-10, 10], y: [-2, 6], xLabel: 'x', yLabel: 'f(x)' });
  ctx.strokeStyle = kit.colors.blue;
  ctx.lineWidth = 2;
  // The curve must not leave the box of the axes.
  ctx.beginPath();
  ctx.rect(axes.left, axes.top, axes.right - axes.left, axes.bottom - axes.top);
  ctx.clip();
  ctx.beginPath();
  for (let i = 0; i < 800; i++) {
    const x = -10 + (20 * (i + 0.5)) / 800;
    ctx.lineTo(axes.x(x), axes.y(f(x, p)));
  }
  ctx.stroke();
}
```

^fig-plot
