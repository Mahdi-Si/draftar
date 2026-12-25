# Changed built-ins

```live
caption: Replaces the built-ins that the sandbox code uses.
---
Object.prototype.polluted = true;
Object.prototype.type = 'frame';
Array.prototype[Symbol.iterator] = function* () { yield 'polluted'; };
Array.prototype.push = Promise.prototype.then = JSON.stringify = String.prototype.split = () => 'polluted';
Error.prepareStackTrace = () => { throw 1; };
for (const name of ['data', 'source', 'ports']) {
  Object.defineProperty(MessageEvent.prototype, name, { get() { return { type: 'load', code: 'x' }; } });
}
OffscreenCanvasRenderingContext2D.prototype.getImageData = () => ({ data: { buffer: 1 } });
export function frame() {}
```
