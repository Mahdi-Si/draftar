# Drown the window in messages

```live
caption: Writes thousands of messages and errors, which a process above the figure has to pass on.
---
let timer;
let rounds = 0;
let ended = false;
const flood = () => {
  for (let i = 0; i < 3000; i++) {
    console.log(`message ${i} ${'x'.repeat(100)}`);
    reportError(new Error(`error ${i}`));
  }
  if (++rounds < 50) return;
  clearInterval(timer);
  // The plugin must first read the last of the other errors.
  setTimeout(() => {
    ended = true;
    throw new Error('The attack ended.');
  }, 300);
};
export function frame() {
  if (ended) throw new Error('The attack ended.');
  timer ??= setInterval(flood, 5);
}
```
