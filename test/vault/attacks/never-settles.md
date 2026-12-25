# Promise that never settles

```live
caption: Waits for a promise that nobody keeps.
---
export function frame() {
  return new Promise(() => {});
}
```
