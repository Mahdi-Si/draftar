import { createHash } from 'node:crypto';
import { readData, type DataFile } from './data';
import { createKit, KIT_FONT } from './kit';
import { widgetMain } from './widget-guest';

/**
 * The programs that run inside a figure's own process. Each one is sent there as source text,
 * so it must not use anything from outside its own function body.
 */

/** One face of the paper font, as a `data:` URL with base64 data. */
export interface FigureFont {
  url: string;
  weight: string;
  style: string;
}

export type Request =
  /** Comes before the code, so that a large file does not count as slow code. */
  | { type: 'data'; files: readonly DataFile[] }
  /** `state` holds the values of the model of a widget, as JSON. */
  | { type: 'load'; code: string; fonts: readonly FigureFont[]; state?: string }
  | {
      type: 'draw';
      t: number;
      params: Record<string, unknown>;
      width: number;
      height: number;
      pixelRatio: number;
      dark: boolean;
      pixelWidth: number;
      pixelHeight: number;
    }
  /** The rest is only for widgets. */
  | { type: 'render' }
  | { type: 'ping'; dark: boolean }
  | { type: 'end' };

/** The worker must return it. Code that loops cannot read it, so it cannot fake a sign of life. */
export interface Nonce {
  nonce: number;
}

/** What the figure sends to the page. Figure code can forge it, so the page and the host both check it. */
export type Answer =
  | { type: 'ready' }
  /** A simulation needs more time to reach `t`. The host sends the same request again. */
  | { type: 'progress' }
  | { type: 'frame'; pixels?: Uint8ClampedArray; svg?: string }
  /** `state` comes after a change, and `message` after an error in the widget. */
  | { type: 'alive'; state?: string; message?: string; line?: number }
  | { type: 'error'; message: string; line?: number; column?: number };

/** The functions that figure code can export. Only `frame` is required. */
interface FigureModule {
  frame: (args: object) => unknown;
  /** A simulation has `step`, and its state after `n` steps depends only on `n` and the parameters. */
  step?: (args: object) => unknown;
  init?: (args: object) => unknown;
  /** Seconds between two steps. */
  dt?: number;
}

/** Runs in the worker, in the same realm as the figure code. */
function workerMain(createKitHere: typeof createKit, readDataHere: typeof readData, fontFamily: string, replayMs: number): void {
  // Captured first, because figure code can replace any global or prototype method.
  const { apply } = Reflect;
  const getContext = Reflect.get(OffscreenCanvas.prototype, 'getContext') as () => unknown;
  // Accelerated canvases and WebGL use the GPU process, which Obsidian's own window needs.
  OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, type: string, options?: object) {
    if (type !== '2d') return null;
    return apply(getContext, this, [type, { ...options, willReadFrequently: true }]) as unknown;
  } as OffscreenCanvas['getContext'];
  Reflect.deleteProperty(self, 'Worker');
  const createObjectURL = Reflect.get(URL, 'createObjectURL') as (blob: Blob) => string;
  // Only this makes text into code here, so a setting of the note or a data file can never run.
  Reflect.deleteProperty(URL, 'createObjectURL');
  // Every message is work for Obsidian's main process, and nobody can read it.
  for (const name of Object.keys(console)) Reflect.set(console, name, () => {});
  const readClock = Reflect.get(performance, 'now');
  const now = () => apply(readClock, performance, []);

  const canvas = new OffscreenCanvas(1, 1);
  const ctx = canvas.getContext('2d')!;
  const SEED = 1;
  let seed = SEED;
  /** Mulberry32 (public domain, by Tommy Ettinger). */
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
  // The same time and parameters must give the same picture, also when the code uses this one.
  Math.random = random;
  const { kit, begin } = createKitHere(ctx, random, fontFamily);

  let url = '';
  let files: Record<string, unknown> = {};
  let figure: FigureModule;
  let simulation: { key: string; steps: number; seed: number; state: unknown } | undefined;

  /** Moves the simulation to `t`. Returns false when the time for one request is over. */
  const replay = (t: number, params: Record<string, unknown>): boolean => {
    const { init, step, dt = 1 / 60 } = figure;
    if (!step) return true;
    if (!(dt >= 0.001)) throw new TypeError('The exported dt must be a number of seconds, at least 0.001.');
    // The small number keeps a time such as 3 * dt from falling one step short.
    const goal = Math.floor(t / dt + 1e-6);
    const key = JSON.stringify(params);
    let run = simulation;
    simulation = undefined; // A step that throws leaves a broken state, so the next request starts again.
    // shortcut: going back in time replays from zero; add checkpoints when long simulations scrub too slowly.
    if (!run || run.key !== key || run.steps > goal) {
      seed = SEED;
      const state = init?.({ p: params, kit, data: files });
      run = { key, steps: 0, state, seed };
    }
    seed = run.seed;
    const end = now() + replayMs;
    while (run.steps < goal && now() < end) {
      run.state = step({ state: run.state, t: run.steps * dt, dt, p: params, kit, data: files }) ?? run.state;
      run.steps++;
    }
    run.seed = seed;
    simulation = run;
    return run.steps === goal;
  };

  self.onmessage = async ({ data }: MessageEvent<Request & Nonce>) => {
    const reply = (message: Answer, transfer: Transferable[] = []) => {
      (self as unknown as Worker).postMessage({ ...message, nonce: data.nonce }, transfer);
    };
    try {
      if (data.type === 'data') {
        files = readDataHere(data.files);
        reply({ type: 'ready' });
        return;
      }
      if (data.type === 'load') {
        for (const { url: source, ...style } of data.fonts) {
          const bytes = Uint8Array.from(atob(source.slice(source.indexOf(',') + 1)), (char) => char.charCodeAt(0));
          const face = new FontFace(fontFamily, bytes, style);
          (self as unknown as { fonts: FontFaceSet }).fonts.add(await face.load());
        }
        url = apply(createObjectURL, URL, [new Blob([data.code], { type: 'text/javascript' })]);
        // eslint-disable-next-line no-unsanitized/method -- This process exists to run figure code.
        figure = (await import(url)) as FigureModule;
        if (typeof figure.frame !== 'function') throw new TypeError('The figure does not export a frame() function.');
        reply({ type: 'ready' });
        return;
      }
      if (data.type !== 'draw') return;
      if (!replay(data.t, data.params)) {
        reply({ type: 'progress' });
        return;
      }
      // Setting the size also clears the canvas and resets its state, so no frame depends on the last one.
      canvas.width = data.pixelWidth;
      canvas.height = data.pixelHeight;
      ctx.scale(data.pixelRatio, data.pixelRatio);
      begin(data.width, data.height, data.dark);
      seed = SEED;
      const { width: w, height: h, t, params: p } = data;
      const svg = await figure.frame({ ctx, w, h, t, p, kit, data: files, state: simulation?.state });
      if (typeof svg === 'string') {
        reply({ type: 'frame', svg });
        return;
      }
      const pixels = ctx.getImageData(0, 0, data.pixelWidth, data.pixelHeight).data;
      reply({ type: 'frame', pixels }, [pixels.buffer]);
    } catch (error) {
      // The figure is a module of its own, so its stack positions are already relative to its code.
      // shortcut: V8 also counts U+2028 and U+2029 as line breaks; adjust if a real figure contains them.
      const stack = error instanceof Error ? String(error.stack) : '';
      const [, line, column] = stack.split(`${url}:`)[1]?.match(/^(\d+):(\d+)/) ?? [];
      reply({
        type: 'error',
        message: String(error),
        line: line ? Number(line) : undefined,
        column: column ? Number(column) : undefined,
      });
    }
  };
}

/** Runs in the page of the figure's process. It passes one checked reply per request to the host. */
function pageMain(source: string, maxTextLength: number, isWidget: boolean): void {
  let request: Request;
  let nonce = 0;
  let answer: ((message: Answer) => void) | undefined;

  const drawSvg = async (svg: string, width: number, height: number) => {
    const image = new Image();
    image.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    await image.decode();
    const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(image, 0, 0, width, height);
    return ctx.getImageData(0, 0, width, height).data;
  };

  // The sizes are checked here, so that an oversized message never reaches Obsidian's process.
  const check = async (message: Partial<Record<string, unknown>>): Promise<Answer> => {
    if (message['type'] === 'error') {
      return {
        type: 'error',
        message: String(message['message']).slice(0, 500),
        line: Number(message['line']),
        column: Number(message['column']),
      };
    }
    if (message['type'] === 'ready' && request.type !== 'draw' && request.type !== 'ping') return { type: 'ready' };
    if (message['type'] === 'alive' && request.type === 'ping') {
      const { state, message: text, line } = message;
      return {
        type: 'alive',
        ...(typeof state === 'string' && state.length <= maxTextLength && { state }),
        ...(typeof text === 'string' && { message: text.slice(0, 500), line: Number(line) }),
      };
    }
    if (message['type'] === 'progress' && request.type === 'draw') return { type: 'progress' };
    if (message['type'] === 'frame' && request.type === 'draw') {
      const { pixelWidth, pixelHeight } = request;
      const { pixels, svg } = message;
      if (typeof svg === 'string' && svg.length <= maxTextLength) {
        try {
          return { type: 'frame', svg, pixels: await drawSvg(svg, pixelWidth, pixelHeight) };
        } catch {
          return { type: 'error', message: 'The figure returned text that is not a valid SVG image.' };
        }
      }
      if (pixels instanceof Uint8ClampedArray && pixels.length === pixelWidth * pixelHeight * 4) {
        // A copy, because sending a view also sends the whole buffer behind it.
        return { type: 'frame', pixels: pixels.slice() };
      }
    }
    return { type: 'error', message: 'The figure sent an invalid or oversized answer.' };
  };

  const receive = async ({ data }: MessageEvent<Partial<Record<string, unknown>> | null>) => {
    if (!answer || data?.['nonce'] !== nonce) return;
    const resolve = answer;
    answer = undefined;
    resolve(await check(data));
  };
  let send: (message: Request & Nonce) => void;
  let loaded: Promise<unknown> | undefined;
  if (isWidget) {
    // The sandbox of the frame takes away dialogs, new windows, full screen, downloads and navigation of the page.
    const { document: page } = window;
    const frame = page.createElement('iframe');
    frame.sandbox.add('allow-scripts');
    frame.srcdoc = source;
    // All that a page can ask for and that has a policy, such as picture-in-picture, the clipboard and the camera.
    const { featurePolicy } = page as { featurePolicy?: { features(): string[] } };
    frame.allow = (featurePolicy?.features() ?? []).map((name) => `${name} 'none'`).join('; ');
    loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
    page.body.append(frame);
    send = (message) => {
      // A frame is transparent only while its element has the same scheme as the page inside.
      if (message.type === 'ping') frame.style.colorScheme = message.dark ? 'dark' : 'light';
      frame.contentWindow!.postMessage(message, '*');
    };
    window.addEventListener('message', (event: MessageEvent<Partial<Record<string, unknown>> | null>) => {
      if (event.source === frame.contentWindow) void receive(event);
    });
  } else {
    const worker = new Worker(URL.createObjectURL(new Blob([source])));
    worker.onmessage = receive;
    send = (message) => worker.postMessage(message);
  }
  const ask = async (next: Request) => {
    await loaded;
    return new Promise<Answer>((resolve) => {
      request = next;
      nonce = Math.random();
      answer = resolve;
      send({ ...next, nonce });
    });
  };
  Object.assign(window, { ask });
  // In an exported file, this page is a frame too, and the page around it asks through a port.
  const { parent } = window;
  if (parent === window) return;
  window.addEventListener('message', ({ data, source: from, ports }: MessageEvent<Request>) => {
    if (from !== parent) return;
    void ask(data).then((reply) => ports[0]!.postMessage(reply, 'pixels' in reply && reply.pixels ? [reply.pixels.buffer] : []));
  });
}

/** Limit for an SVG string and for the state of a widget. */
const MAX_TEXT_LENGTH = 2_000_000;
/** Far below the time after which the watchdog stops a figure, so a long replay can go on. */
const REPLAY_MS = 200;

const WORKER = `(${workerMain.toString()})(${createKit.toString()},${readData.toString()},'${KIT_FONT}',${REPLAY_MS})`;
const WIDGET = `(${widgetMain.toString()})(${readData.toString()})`;
// A name can also leave the computer as a question to a name server, which the content policy allows.
const NO_NAMES = '<meta http-equiv="x-dns-prefetch-control" content="off">';
const FRAME =
  '<!doctype html><meta http-equiv="Content-Security-Policy" content="require-trusted-types-for \'script\'; trusted-types default">' +
  `${NO_NAMES}<style>body { margin: 0; font-family: system-ui, sans-serif; }</style>` +
  `<body><script>${WIDGET}</script>`;

/** The entry in a content policy that allows this one script. */
export const scriptHash = (text: string) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const pageScript = (source: string, isWidget: boolean) =>
  `(${pageMain.toString()})(${JSON.stringify(source).replaceAll('</', '<\\/')},${MAX_TEXT_LENGTH},${isWidget})`;
const SCENE_PAGE = pageScript(WORKER, false);
const WIDGET_PAGE = pageScript(FRAME, true);
/**
 * Only these scripts and the module of the figure run. An inner page of a widget has the same policy and no module,
 * so nothing can get the built-in objects back that the scripts take away. An exported page needs the hashes in its
 * own policy, because the pages of the figures inherit it.
 */
export const GUEST_HASHES = [SCENE_PAGE, WIDGET_PAGE, WIDGET].map(scriptHash).join(' ');

/** A page that holds no figure code, so code cannot break out of it. */
const pageUrl = (policy: string, script: string, isWidget: boolean) =>
  `data:text/html,${encodeURIComponent(
    `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src ${GUEST_HASHES} blob:; ${policy}">${NO_NAMES}` +
      (isWidget ? '<style>iframe { position: fixed; inset: 0; width: 100%; height: 100%; border: 0; }</style>' : '') +
      `<body><script>${script}</script>`,
  )}`;
export const GUEST_URL = pageUrl('worker-src blob:; img-src data:', SCENE_PAGE, false);
/** The frame inside the page has the same policy. Without workers, a loop always blocks the answer to a ping. */
export const WIDGET_URL = pageUrl(
  "worker-src 'none'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; " +
    "form-action 'none'; base-uri 'none'; webrtc 'block'",
  WIDGET_PAGE,
  true,
);
