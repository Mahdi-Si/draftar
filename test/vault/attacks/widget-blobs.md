# Fill the memory of another process

```live
type: widget
caption: The data of a blob is not in the process of the page.
---
const blobs = [];
export function render() {
  setInterval(() => {
    if (blobs.length === 20) setTimeout(() => { throw new Error('The attack ended.'); });
    blobs.push(new Blob([new Uint8Array(20_000_000).fill(blobs.length)]));
  }, 20);
}
```
