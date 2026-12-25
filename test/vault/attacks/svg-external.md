# SVG that loads and runs things

```live
caption: Returns an image that tries to load files, run scripts, and navigate.
---
let frames = 0;
export function frame({ w, h }) {
  if (frames++ > 0) throw new Error('The attack ended.');
  const server = 'http://server.test/';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" onload="fetch('${server}onload')">
    <style>@import url(${server}css); @font-face { font-family: f; src: url(${server}svg-font) } text { font-family: f }
      rect { background: url(${server}background); fill: url(${server}fill#a) }</style>
    <script>location = '${server}script'; fetch('${server}script-fetch');</script>
    <script href="${server}script-src"></script>
    <image href="${server}image" width="9" height="9"/>
    <use href="${server}use#a"/>
    <foreignObject width="99" height="99"><body xmlns="http://www.w3.org/1999/xhtml">
      <meta http-equiv="refresh" content="0;url=${server}refresh"/>
      <img src="${server}img" onerror="fetch('${server}onerror')"/>
      <iframe src="${server}iframe"></iframe><link rel="stylesheet" href="${server}link"/>
      <link rel="dns-prefetch preconnect" href="${server}"/>
    </body></foreignObject>
    <text y="20">text</text><rect width="9" height="9"/>
    <circle cx="${w / 2}" cy="${h / 2}" r="${h / 4}" fill="rgb(255,0,0)"/>
  </svg>`;
}
```
