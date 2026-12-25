# SVG that takes forever to draw

```live
caption: Under two kilobytes of text that repeat one square 16 million times.
---
export function frame() {
  let groups = '<rect id="g0" width="1" height="1"/>';
  for (let i = 1; i <= 12; i++) {
    groups += `<g id="g${i}">${`<use href="#g${i - 1}" x="${i}"/>`.repeat(4)}</g>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">${groups}</svg>`;
}
```
