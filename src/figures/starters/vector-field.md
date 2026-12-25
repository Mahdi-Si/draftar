```live
caption: A vector field that turns with time.
height: 300
duration: 6
still: 1
---
// Change this line: the vector at the point (x, y) and the time t.
const field = (x, y, t) => [Math.cos(y + t), Math.sin(x + t)];

export function frame({ t, kit }) {
  const axes = kit.axes({ x: [-3, 3], y: [-2, 2], xLabel: 'x', yLabel: 'y' });
  for (let x = -2.75; x < 3; x += 0.5) {
    for (let y = -1.75; y < 2; y += 0.5) {
      const [u, v] = field(x, y, t);
      // The middle of each arrow is at its point.
      const [dx, dy] = [u * 0.2, v * 0.2];
      const color = Math.hypot(u, v) > 1 ? kit.colors.orange : kit.colors.blue;
      kit.arrow(axes.x(x - dx), axes.y(y - dy), axes.x(x + dx), axes.y(y + dy), color);
    }
  }
}
```

^fig-field
