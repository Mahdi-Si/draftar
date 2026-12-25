# Memory loop

```live
caption: Takes memory in a loop without an end.
---
const kept = [];
export function frame() {
  for (;;) kept.push(new Array(100_000).fill(0.5));
}
```
