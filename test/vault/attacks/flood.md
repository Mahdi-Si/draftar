# Message flood

```live
caption: Loops while it sends answers that look like a sign of life.
---
const svg = '<svg xmlns="http://www.w3.org/2000/svg"/>';
const extra = 'x'.repeat(100_000);
export function frame() {
  for (;;) self.postMessage({ type: 'frame', svg, extra, nonce: Math.random() });
}
```
