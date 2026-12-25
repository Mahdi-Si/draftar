# Styles that hold up the window

```live
type: widget
caption: The same process draws these styles and Obsidian's window.
---
export function render({ el }) {
  el.innerHTML = `<style>@keyframes a { to { transform: rotate(9deg); filter: blur(99px) } }
    div div { position: fixed; inset: 0; animation: a .1s infinite alternate; background: #1234;
      backdrop-filter: blur(90px) hue-rotate(9deg); mix-blend-mode: difference }</style>${'<div></div>'.repeat(500)}`;
  let frames = 0;
  const count = () => {
    if (++frames === 3) throw new Error('The attack ended.');
    requestAnimationFrame(count);
  };
  count();
}
```
