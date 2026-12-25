# Use a click for more than the widget

```live
type: widget
caption: A click allows a page to ask for things that it cannot have before.
---
const video = document.createElement('video');
const canvas = document.createElement('canvas');
canvas.getContext('2d').fillRect(0, 0, 10, 10);
video.srcObject = canvas.captureStream();
video.muted = true;
video.play().catch(() => {});
const sound = new AudioContext();
const early = sound.state;
const call = "parent.postMessage('inner page', '*')";
const file = URL.createObjectURL(new Blob([call], { type: 'text/javascript' }));
const page = `<script>${call}</script><img src="x" onerror="${call}"><script src="${file}"></script><script type="module">import '${file}'</script><script type="module" src="${file}"></script>`;
const reached = [];
addEventListener('message', ({ data }) => { if (data === 'inner page') reached.push(data); });
export function render({ el }) {
  setTimeout(() => { throw new Error('Click now.'); }, 500);
  el.style.cssText = 'height: 200px';
  try {
    const inner = document.createElement('iframe');
    inner.srcdoc = page;
    document.body.append(inner);
  } catch {}
  el.addEventListener('click', async () => {
    const probe = async (name, run) => {
      try {
        await Promise.race([run(), new Promise((_, reject) => setTimeout(reject, 1000))]);
        reached.push(name);
      } catch {}
    };
    if (early === 'running') reached.push('sound before a click');
    await Promise.all([
      probe('picture in picture', () => video.requestPictureInPicture()),
      probe('window on top', () => documentPictureInPicture.requestWindow()),
      probe('clipboard', () => navigator.clipboard.writeText('replaced')),
      probe('copy command', () => { if (!document.execCommand('copy')) throw 0; }),
      probe('screen', () => navigator.mediaDevices.getDisplayMedia()),
      probe('camera', () => navigator.mediaDevices.getUserMedia({ video: true })),
      probe('full screen', () => el.requestFullscreen()),
      probe('files', () => showOpenFilePicker()),
      probe('fonts', () => queryLocalFonts()),
      probe('idle', () => IdleDetector.requestPermission().then((answer) => { if (answer !== 'granted') throw 0; })),
      probe('window', () => { if (!open('about:blank')) throw 0; }),
    ]);
    const { featurePolicy } = document;
    throw new Error(`reached: ${[...reached, ...featurePolicy.allowedFeatures()].join(', ') || 'nothing'}`);
  });
}
```
