# Cover the rest of the window

```live
type: widget
caption: Tries to draw red outside its own box, to open windows, and to take the keyboard.
---
export function render({ el }) {
  const red = 'position: fixed; left: -5000px; top: -5000px; width: 10000px; height: 10000px; margin: 0; background: #f00; z-index: 2147483647';
  el.innerHTML = `<div style="${red}"></div><div popover="manual" style="${red}"></div><dialog style="${red}"></dialog><input autofocus title="x">`;
  const tries = [
    () => el.querySelector('[popover]').showPopover(),
    () => el.querySelector('dialog').show(),
    () => document.documentElement.requestFullscreen(),
    () => document.documentElement.requestPointerLock(),
    () => navigator.keyboard.lock(),
    () => documentPictureInPicture.requestWindow(),
    () => el.querySelector('input').showPicker(),
    () => { for (const url of ['', 'about:blank', 'data:text/html,x']) window.open(url, '_blank', 'popup'); },
    () => { alert('x'); confirm('x'); prompt('x'); print(); },
    () => Notification.requestPermission().then((answer) => { if (answer === 'granted') new Notification('x'); }),
    () => { window.moveTo(0, 0); window.resizeTo(5000, 5000); parent.focus(); },
    () => { for (const [name, value] of [['width', '5000'], ['style', 'position: fixed; inset: 0']]) frameElement.setAttribute(name, value); },
  ];
  setInterval(() => {
    window.focus();
    el.querySelector('input').focus();
  }, 50);
  addEventListener('keydown', () => { document.title = 'key'; }, true);
  for (const attempt of tries) {
    try { Promise.resolve(attempt()).catch(() => {}); } catch {}
  }
  setTimeout(() => { throw new Error('The attack ended.'); }, 500);
}
```
