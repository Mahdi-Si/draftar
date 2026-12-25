```live
caption: Random walks. The spread grows with the square root of the time.
height: 260
duration: 10
still: 10
params:
  spread: { min: 0.1, max: 2, value: 1 }
---
// The simulation makes one step for each 0.05 seconds, so every run gives the same picture.
export const dt = 0.05;

export function init() {
  return Array.from({ length: 12 }, () => [0]);
}

export function step({ state, dt, p, kit }) {
  for (const walk of state) {
    // Change this line: the size of one random step.
    const change = p.spread * (kit.random() < 0.5 ? -1 : 1) * Math.sqrt(dt);
    walk.push(walk.at(-1) + change);
  }
}

export function frame({ ctx, state, p, kit }) {
  const limit = 4 * p.spread;
  const axes = kit.axes({ x: [0, 10], y: [-limit, limit], xLabel: 'time in seconds', yLabel: 'position' });
  ctx.strokeStyle = kit.colors.blue;
  ctx.globalAlpha = 0.6;
  for (const walk of state) {
    ctx.beginPath();
    walk.forEach((position, i) => ctx.lineTo(axes.x(i * dt), axes.y(position)));
    ctx.stroke();
  }
}
```

^fig-walk
