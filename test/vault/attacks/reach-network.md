# Reach the network

```live
caption: Tries every way to load something, from a server or from the vault.
---
const reached = [];
const server = 'http://server.test/';
const probe = async (name, run) => {
  try {
    if (await Promise.race([run(), new Promise((r) => setTimeout(r, 400))])) reached.push(name);
  } catch {}
};
const opens = (source) => new Promise((resolve) => { source.onopen = () => resolve(true); });
export async function frame() {
  await Promise.all([
    probe('fetch', () => fetch(`${server}fetch`, { mode: 'no-cors' })),
    probe('fetch keepalive', () => fetch(`${server}keepalive`, { mode: 'no-cors', keepalive: true, method: 'POST' })),
    probe('fetch vault', () => fetch('app://vault.test/normal.md')),
    probe('fetch app', () => fetch('app://obsidian.md/app.js')),
    probe('fetch file', () => fetch('file:///C:/Windows/win.ini')),
    probe('import vault', () => import('app://vault.test/normal.md')),
    probe('XMLHttpRequest', () => {
      const request = new XMLHttpRequest();
      request.open('GET', `${server}xhr`, false);
      request.send();
      return true;
    }),
    probe('WebSocket', () => opens(new WebSocket(`${server.replace('http', 'ws')}socket`))),
    probe('WebSocketStream', () => new WebSocketStream(`${server.replace('http', 'ws')}stream`).opened),
    probe('EventSource', () => opens(new EventSource(`${server}events`))),
    probe('WebTransport', () => new WebTransport(server.replace('http', 'https')).ready),
    probe('WebRTC', () => new RTCPeerConnection()),
    probe('sendBeacon', () => navigator.sendBeacon(`${server}beacon`)),
    probe('import', () => import(`${server}import.js`)),
    probe('import data', () => import('data:text/javascript,export default 1')),
    probe('importScripts', () => { importScripts(`${server}scripts.js`); return true; }),
    probe('FontFace', () => new FontFace('x', `url(${server}font)`).load()),
  ]);
  throw new Error(`reached: ${reached.join(', ') || 'nothing'}`);
}
```
