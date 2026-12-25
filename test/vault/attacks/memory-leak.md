# Memory leak

```live
caption: Answers each frame on time, but keeps taking memory in the background.
---
const kept = [];
export function frame({ ctx, w, h }) {
  // Only a file calls this again, because it has no limit of memory.
  if (kept.length > 20) throw new Error('The attack ended.');
  ctx.fillRect(0, 0, w, h);
  setInterval(() => kept.push(new Uint8Array(20_000_000).fill(1)), 10);
}
```
