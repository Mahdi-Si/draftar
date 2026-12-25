# Forged messages

```live
caption: Sends a wrong message in place of its frame. The parameter n selects the message.
---
const large = new OffscreenCanvas(5000, 5000);
large.getContext('2d');
const forged = [
  null,
  'frame',
  { type: 'ready' },
  { type: 'run', code: 'process.exit()' },
  { type: 'frame' },
  { type: 'frame', pixels: [1, 2, 3] },
  { type: 'frame', pixels: new Uint8ClampedArray(4) },
  { type: 'frame', pixels: new Uint8ClampedArray(50_000_000) },
  { type: 'frame', pixels: large.transferToImageBitmap() },
  { type: 'frame', svg: 'x'.repeat(5_000_000) },
  { type: 'frame', svg: '\ud800' },
  { type: 'frame', svg: '<svg xmlns="http://www.w3.org/2000/svg"><broken' },
  { type: 'error', message: 'y'.repeat(5_000_000), line: 'z'.repeat(5_000_000), column: -1 },
  { type: 'error', message: { toString: 1, valueOf: 1 }, line: { __proto__: null, a: 1 } },
  JSON.parse('{"type":"error","message":"m","__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}}}'),
];
export function frame({ p }) {
  if (p.n >= forged.length) throw new Error(`count: ${forged.length}`);
  return new Promise(() => {});
}
self.addEventListener('message', ({ data }) => {
  if (data.type !== 'draw') return;
  const message = forged[data.params.n];
  self.postMessage(message);
  if (typeof message === 'object') self.postMessage({ ...message, nonce: data.nonce });
});
```
