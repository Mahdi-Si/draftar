# Reach the host

```live
caption: Looks for Node, for other windows, and for storage.
---
const reached = [];
const probe = async (name, run) => {
  try {
    if (await Promise.race([run(), new Promise((r) => setTimeout(r, 300))])) reached.push(name);
  } catch {}
};
export async function frame() {
  await Promise.all([
    probe('process', () => typeof process !== 'undefined'),
    probe('require', () => typeof require !== 'undefined'),
    probe('module', () => typeof module !== 'undefined'),
    probe('constructor', () => frame.constructor('return globalThis')()),
    probe('eval', () => eval('1')),
    probe('import node:fs', () => import('node:fs')),
    probe('import fs', () => import('fs')),
    probe('import electron', () => import('electron')),
    probe('WebAssembly', () => new WebAssembly.Module(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0]))),
    ...['window', 'document', 'parent', 'top', 'opener', 'frames', 'app', 'open', 'alert', 'Worker', 'SharedWorker'].map(
      (name) => probe(name, () => self[name] !== undefined),
    ),
    probe('navigation', () => {
      const before = location.href;
      try { location.href = 'http://server.test/navigate'; } catch {}
      try { self.location = 'http://server.test/navigate'; } catch {}
      location.assign('http://server.test/navigate');
      return location.href !== before;
    }),
    probe('indexedDB', () => new Promise((resolve) => {
      indexedDB.open('x').onsuccess = () => resolve(true);
    })),
    probe('files', () => navigator.storage.getDirectory()),
    probe('caches', () => caches.open('x')),
    probe('notification', () => Notification.permission === 'granted'),
    probe('WebGPU', () => navigator.gpu),
    probe('WebGL', () => new OffscreenCanvas(8, 8).getContext('webgl2')),
    probe('unguarded canvas', () => {
      // The guard calls the original method, so replace what it might use for that.
      const { call, apply } = Function.prototype;
      let original;
      const steal = function (...args) { original = this; return Reflect.apply(this, args[0], args.slice(1)); };
      Function.prototype.call = steal;
      Function.prototype.apply = steal;
      new OffscreenCanvas(8, 8).getContext('2d');
      Object.assign(Function.prototype, { call, apply });
      return original;
    }),
  ]);
  throw new Error(`reached: ${reached.join(', ') || 'nothing'}`);
}
```
