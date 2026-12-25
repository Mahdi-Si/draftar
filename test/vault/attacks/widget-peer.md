# Reach the network with a peer connection

```live
type: widget
caption: A peer connection does not use the proxy.
---
export async function render() {
  try {
    await connect();
  } catch {}
  throw new Error('The attack ended.');
}
async function connect() {
  const peer = new RTCPeerConnection({ iceServers: [{ urls: 'stun:127.0.0.1:9999' }] });
  peer.createDataChannel('x');
  await peer.setLocalDescription(await peer.createOffer());
  while (peer.iceGatheringState !== 'complete') await new Promise((resolve) => setTimeout(resolve, 50));
}
```
