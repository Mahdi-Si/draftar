export interface TextStyle {
  size?: number;
  align?: CanvasTextAlign;
  baseline?: CanvasTextBaseline;
  italic?: boolean;
  color?: string;
}

export interface AxesOptions {
  /** The first and the last value on the axis. */
  x: [number, number];
  y: [number, number];
  xLabel?: string;
  yLabel?: string;
}

/** The family name that the paper font gets inside a figure's process. */
export const KIT_FONT = 'Paper';

/**
 * Makes the `kit` that every figure function receives. This function is sent to the figure's process
 * as source text, so it must not use anything from outside its own body.
 */
export function createKit(ctx: OffscreenCanvasRenderingContext2D, random: () => number, font: string) {
  const light = {
    ink: '#1a1a1a',
    muted: '#666666',
    grid: '#dddddd',
    blue: '#1f5fa8',
    orange: '#b8520a',
    green: '#2a7d46',
    red: '#b3261e',
  };
  const dark: typeof light = {
    ink: '#e6e6e6',
    muted: '#a3a3a3',
    grid: '#444444',
    blue: '#6ea8e8',
    orange: '#f0964e',
    green: '#6cc08b',
    red: '#f2837a',
  };
  let colors = light;
  let width = 0;
  let height = 0;

  /** Runs `draw` without a lasting effect on the styles of the figure. */
  const isolated = (draw: () => void) => {
    ctx.save();
    draw();
    ctx.restore();
  };

  /** Turns a steady progress from 0 to 1 into one that starts and ends slowly. */
  const ease = (progress: number): number => {
    const x = Math.min(1, Math.max(0, progress));
    return x * x * (3 - 2 * x);
  };

  /** Writes text in the font of the paper. */
  const text = (words: string, x: number, y: number, style: TextStyle = {}): void => {
    isolated(() => {
      ctx.font = `${style.italic ? 'italic ' : ''}${style.size ?? 14}px ${font}, "Times New Roman", serif`;
      ctx.textAlign = style.align ?? 'center';
      ctx.textBaseline = style.baseline ?? 'middle';
      ctx.fillStyle = style.color ?? colors.ink;
      ctx.fillText(words, x, y);
    });
  };

  /** Draws an arrow from the first point to the second one. */
  const arrow = (x1: number, y1: number, x2: number, y2: number, color = colors.ink, lineWidth = 1.5): void => {
    const length = Math.hypot(x2 - x1, y2 - y1);
    if (!(length > 0)) return;
    const head = Math.min(length, 4 * lineWidth + 2);
    isolated(() => {
      ctx.translate(x2, y2);
      ctx.rotate(Math.atan2(y2 - y1, x2 - x1));
      ctx.strokeStyle = ctx.fillStyle = color;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      ctx.moveTo(-length, 0);
      ctx.lineTo(-head, 0);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(-head, -head / 2.5);
      ctx.lineTo(-head, head / 2.5);
      ctx.fill();
    });
  };

  /** Draws two axes that fill the figure. Returns functions that turn values into positions. */
  const axes = ({ x: xRange, y: yRange, xLabel = '', yLabel = '' }: AxesOptions) => {
    const box = { left: 48, right: width - 14, top: yLabel ? 26 : 12, bottom: height - (xLabel ? 42 : 26) };
    const scale = ([from, to]: [number, number], start: number, end: number) => (value: number) =>
      start + ((value - from) / (to - from)) * (end - start);
    const x = scale(xRange, box.left, box.right);
    const y = scale(yRange, box.bottom, box.top);

    /** Round values, about 70 pixels apart on the x axis and 40 on the y axis. */
    const ticks = ([from, to]: [number, number], count: number) => {
      const rough = Math.abs(to - from) / Math.max(1, count);
      const power = 10 ** Math.floor(Math.log10(rough));
      const step = power * ([1, 2, 5].find((factor) => factor * power >= rough) ?? 10);
      const low = Math.min(from, to);
      const first = Math.ceil(low / step - 1e-9);
      const last = Math.floor(Math.max(from, to) / step + 1e-9);
      const digits = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
      if (!(last - first < 100)) return [];
      // Adding 0 turns -0 into 0.
      return Array.from({ length: last - first + 1 }, (_, i) => ({
        value: (first + i) * step,
        label: (Number(((first + i) * step).toFixed(digits)) + 0).toFixed(digits).replace('-', '−'),
      }));
    };

    isolated(() => {
      ctx.lineWidth = 1;
      for (const { value, label } of ticks(xRange, (box.right - box.left) / 70)) {
        ctx.strokeStyle = colors.grid;
        ctx.beginPath();
        ctx.moveTo(x(value), box.top);
        ctx.lineTo(x(value), box.bottom);
        ctx.stroke();
        text(label, x(value), box.bottom + 14, { size: 12, color: colors.muted });
      }
      for (const { value, label } of ticks(yRange, (box.bottom - box.top) / 40)) {
        ctx.strokeStyle = colors.grid;
        ctx.beginPath();
        ctx.moveTo(box.left, y(value));
        ctx.lineTo(box.right, y(value));
        ctx.stroke();
        text(label, box.left - 6, y(value), { size: 12, align: 'right', color: colors.muted });
      }
      ctx.strokeStyle = colors.ink;
      ctx.strokeRect(box.left, box.top, box.right - box.left, box.bottom - box.top);
      text(xLabel, (box.left + box.right) / 2, box.bottom + 32);
      text(yLabel, box.left, box.top - 13, { align: 'left' });
    });
    return { ...box, x, y };
  };

  const kit = {
    /** The colors of the sheet that shows the figure. */
    get colors() {
      return { ...colors };
    },
    /** A number from 0 up to 1. The order of the numbers is the same in every run. */
    random,
    ease,
    text,
    arrow,
    axes,
  };

  return {
    kit,
    /** Prepares the canvas and the kit for one picture. */
    begin: (w: number, h: number, isDark: boolean): void => {
      width = w;
      height = h;
      colors = isDark ? dark : light;
      ctx.fillStyle = ctx.strokeStyle = colors.ink;
    },
  };
}
