# Close the worker

```live
caption: Ends its own worker instead of answering.
---
export function frame() {
  self.close();
  return new Promise(() => {});
}
```
