// The code of a figure can have a file of its own.
export function frame({ ctx, w, h, t }) {
  ctx.fillStyle = 'rgb(0, 0, 200)';
  ctx.fillRect(0, h / 2 + 20 * Math.sin(t), w, 4);
}
