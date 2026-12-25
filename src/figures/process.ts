import type { Request } from './guest';
import { FigureError } from './problem';

export const TICK_MS = 100;
/** A figure that needs more than 800 ms is stopped at the next tick. */
const ANSWER_TICKS = 8;
/** Starting the process runs no figure code, and it can be slow on a busy machine. */
export const START_TICKS = 100;
/** One request replays a simulation for 0.2 seconds, so this ends a replay after about 20 seconds. */
const MAX_REPLAYS = 100;
/** 64 MB for each picture. A larger one is drawn with fewer pixels, at the same size on the page. */
const MAX_PIXELS = 16_000_000;

export interface DrawOptions {
  t: number;
  params: Record<string, unknown>;
  /** The size in CSS pixels. */
  width: number;
  height: number;
  pixelRatio: number;
  /** Whether the sheet behind the picture is dark. */
  dark?: boolean;
}

export interface Picture {
  /** Always safe to paint. The caller closes it. */
  bitmap: ImageBitmap;
  /** Set when the figure returned an SVG string. Show it only as an image, never as page content. */
  svg?: string;
}

/** What a widget says about itself. `state` comes only after a change. */
export interface WidgetNews {
  state?: string;
  message?: string;
  line?: number;
}

/**
 * Electron does not load a view that has `display: none`. A view that counts as hidden, also one without a
 * size, gets a process that Windows runs only when no other program wants the processor. On a busy computer
 * a healthy figure would then miss its time limit.
 */
export const HIDDEN = 'position: fixed; width: 1px; height: 1px; opacity: 0; pointer-events: none';

/**
 * The conversation with a program that runs somewhere else: one request at a time, checked answers, and a
 * watchdog. The subclass starts the program, in a process of Obsidian or in a frame of a browser.
 */
export abstract class FigureProcess<View extends HTMLElement = HTMLElement> {
  /** Resolves when the code has loaded. Rejects with a FigureError. */
  abstract readonly ready: Promise<void>;
  /** Whether it ended because its element left the page, which ends the process too. */
  isMoved = false;
  /** Why the figure ended. It answers no more requests after that. */
  stopped?: FigureError;

  /** The element that holds the program. */
  protected view?: View;
  private ticks = START_TICKS;
  private ticksLeft = START_TICKS;
  private abort?: (error: FigureError) => void;
  private pinging?: Promise<WidgetNews>;
  /** The window that shows the widget. */
  private win?: Window;
  private waitsForFrame = false;
  private lateTicks = 0;

  /** Passes a request to the program. The answer can be anything. */
  protected abstract send(request: Request): Promise<unknown>;

  /** Draws one picture. Wait for the answer before the next call. */
  async draw({ width, height, pixelRatio: wanted, dark = false, ...rest }: DrawOptions): Promise<Picture> {
    const pixelRatio = Math.min(wanted, Math.sqrt(MAX_PIXELS / (width * height)));
    const pixelWidth = Math.round(width * pixelRatio);
    const pixelHeight = Math.round(height * pixelRatio);
    const request: Request = {
      type: 'draw',
      ...rest,
      width,
      height,
      pixelRatio,
      dark,
      pixelWidth,
      pixelHeight,
    };
    let reply = await this.ask(request);
    for (let replays = 1; reply.type === 'progress'; replays++) {
      if (replays === MAX_REPLAYS) throw new FigureError('The simulation takes too long to reach this time.');
      reply = await this.ask(request);
    }
    const { type, pixels, svg } = reply;
    if (
      type !== 'frame' ||
      !(pixels instanceof Uint8ClampedArray) ||
      pixels.length !== pixelWidth * pixelHeight * 4 ||
      (svg !== undefined && typeof svg !== 'string')
    ) {
      throw new FigureError('The figure sent an invalid answer.');
    }
    const image = new ImageData(pixels as Uint8ClampedArray<ArrayBuffer>, pixelWidth, pixelHeight);
    return { bitmap: await createImageBitmap(image), svg };
  }

  /** Shows a widget in its parent, and lets it draw. */
  async show(): Promise<void> {
    this.view!.removeAttribute('aria-hidden');
    this.view!.removeAttribute('style');
    this.win = this.view!.ownerDocument.defaultView!;
    await this.prepare({ type: 'render' });
  }

  /** Asks a widget for its news. A widget that is stuck does not answer, and the watchdog stops it. */
  ping(dark: boolean): Promise<WidgetNews> {
    this.pinging = this.ask({ type: 'ping', dark });
    return this.pinging;
  }

  /** Hides a widget and lets it clean up before it ends. */
  async end(): Promise<WidgetNews> {
    this.view?.setAttribute('style', HIDDEN);
    this.view?.blur();
    try {
      await this.pinging;
      await this.ask({ type: 'end' });
      return await this.ask({ type: 'ping', dark: false });
    } finally {
      this.dispose();
    }
  }

  dispose(): void {
    this.stop('The figure was closed.');
  }

  /**
   * The watchdog. It counts ticks, not time, so a pause of the window around the figure stops no figure.
   * `share` is the part of the tick in which the program could run.
   */
  protected countTick(share = 1): void {
    if (this.abort && (this.ticksLeft -= share) < 0) {
      this.stop(`The figure was stopped because it did not answer within ${(this.ticks * TICK_MS) / 1000} seconds.`);
    } else if (this.win) {
      this.checkFrames(this.win, share);
    }
  }

  protected async prepare(request: Request, ticks?: number): Promise<void> {
    const { type } = await this.ask(request, ticks);
    if (type !== 'ready') throw new FigureError('The figure sent an invalid answer.');
  }

  private async ask(request: Request, ticks = ANSWER_TICKS): Promise<Partial<Record<string, unknown>>> {
    const reply = await this.limit(ticks, () => this.send(request));
    const { type, message, line, column } = (reply ?? {}) as Partial<Record<string, unknown>>;
    if (type === 'error') throw new FigureError(String(message), position(line), position(column));
    return reply as Partial<Record<string, unknown>>;
  }

  /** Runs one step that ends early, with an error, when the figure is stopped. */
  protected async limit<T>(ticks: number, step: () => Promise<T>): Promise<T> {
    if (this.stopped) throw this.stopped;
    if (this.abort) throw new Error('The figure is still busy with the last request.');
    this.ticks = this.ticksLeft = ticks;
    try {
      return await new Promise<T>((resolve, reject) => {
        this.abort = reject;
        step().then(resolve, reject);
      });
    } finally {
      this.abort = undefined;
    }
  }

  protected stop(message: string): void {
    if (this.stopped) return;
    this.stopped = new FigureError(message);
    // This ends the program at once, also in the middle of an endless loop.
    this.view?.remove();
    this.abort?.(this.stopped);
  }

  /**
   * The GPU process draws a widget and the window around it, so heavy styles can hold up both.
   * shortcut: the GPU still finishes the work it has, for seconds after the end; draw widgets in software if that matters.
   */
  private checkFrames(win: Window, share: number): void {
    if (!this.waitsForFrame) {
      this.waitsForFrame = true;
      win.requestAnimationFrame(() => {
        this.waitsForFrame = false;
        this.lateTicks = 0;
      });
    } else if (win.document.hidden) {
      this.lateTicks = 0;
    } else if ((this.lateTicks += share) > ANSWER_TICKS) {
      this.stop('The figure was stopped because it held up the window for 0.8 seconds.');
    }
  }
}

function position(value: unknown): number | undefined {
  return Number.isSafeInteger(value) && (value as number) > 0 ? (value as number) : undefined;
}
