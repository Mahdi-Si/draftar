# Forged messages from a page

```live
type: widget
caption: Answers in place of the sandbox code, with wrong messages. The value n selects the message.
---
const forged = [
  { type: 'alive', state: 'x'.repeat(5_000_000) },
  { type: 'alive', state: { toString: 1 } },
  { type: 'alive', message: 'y'.repeat(5_000_000), line: {} },
  { type: 'frame', svg: '<svg/>' },
  { type: 'ready' },
  null,
  'alive',
];
const { then } = Promise.prototype;
let answers = 0;
export function render({ model }) {
  const message = forged[model.get('n')];
  // The sandbox code answers in a promise, and it adds the number of the request to whatever comes out of it.
  Promise.prototype.then = function (done, failed) {
    const forge = (reply) => {
      if (reply?.type !== 'alive') return done(reply);
      if (++answers === 3) {
        Promise.prototype.then = then;
        setTimeout(() => { throw new Error('The attack ended.'); });
      }
      return done(message);
    };
    return Reflect.apply(then, this, [forge, failed]);
  };
}
```
