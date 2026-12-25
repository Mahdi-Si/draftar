import type * as System from 'node:os';
import type * as Timers from 'node:timers';
import { remote, type Remote, type WebContents, type WebviewTag } from 'electron';
import type { DataFile } from './data';
import { GUEST_URL, WIDGET_URL, type FigureFont, type Request } from './guest';
import { FigureError } from './problem';
import { FigureProcess, HIDDEN, START_TICKS, TICK_MS } from './process';

/** Lasts until Obsidian closes. Figures share it, but each one has its own process. */
const PARTITION = 'draftar-figures';
const MAX_MEMORY_KB = 1024 * 1024;
const REST_MS = 5000;
/**
 * Electron sends each of these events of a figure to Obsidian's window. Figure code can cause thousands of
 * them in a second, and then the window does nothing else, not even run the watchdog.
 */
const FORWARDED = [
  'console-message',
  'load-commit',
  'did-start-loading',
  'did-stop-loading',
  'did-finish-load',
  'did-fail-load',
  'did-frame-finish-load',
  'did-start-navigation',
  'did-redirect-navigation',
  'did-navigate',
  'did-frame-navigate',
  'did-navigate-in-page',
  'page-title-updated',
  'page-favicon-updated',
  'media-started-playing',
  'media-paused',
  'did-change-theme-color',
  'update-target-url',
  'found-in-page',
];

export interface FigureOptions {
  fonts?: readonly FigureFont[];
  data?: Promise<DataFile[]>;
  /** The values of the model as JSON. The code is a widget when they are set. */
  state?: string;
}

const live = new Set<Figure>();
let timer: number | undefined;
let offline: Promise<void> | undefined;

/** The content policy already blocks requests. This also blocks navigation, which a policy cannot. */
function goOffline(): Promise<void> {
  // Port 9 is the discard port, so every connection of the figure processes fails.
  if (offline) return offline;
  const session = remote.session.fromPartition(PARTITION);
  // Without these, a widget could show notifications of the system.
  session.setPermissionRequestHandler((_contents, _permission, answer) => answer(false));
  session.setPermissionCheckHandler(() => false);
  offline = session.setProxy({ proxyRules: 'http://127.0.0.1:9', proxyBypassRules: '<-loopback>' });
  return offline;
}

/**
 * A page can ask a name server for any name with `<link rel="dns-prefetch">`, whatever its policy and the
 * proxy say, and a name can carry data. Only this setting stops that. Processes read it when they start.
 * It stays, because another window of Obsidian can start a process at any moment. For Obsidian itself it
 * only takes away a small gain in speed for links to web pages.
 */
const NO_LOOKUPS = 'dnsPrefetchingEnabled=false';

function stopLookups(): void {
  const { commandLine } = remote.app;
  const settings = commandLine.getSwitchValue('blink-settings');
  if (!settings.includes(NO_LOOKUPS)) commandLine.appendSwitch('blink-settings', [settings, NO_LOOKUPS].filter(Boolean).join(','));
}

/** The memory of each process in KB, by its ID, and that of Obsidian's main process. */
let memory = new Map<number, number>();
let mainMemory = 0;
/** The main process holds the blobs of all figures. This is its memory without them. */
let mainMemoryBefore: number | undefined;
let stopReport: (() => void) | undefined;

/** Whether other programs can keep a figure from the processor. */
let isBusy = false;
/** The seconds of processor time that each process has used, and the part of the last tick that this was. */
let used = new Map<number, { seconds: number; share: number }>();
/** What counts of a tick on a full processor, at least. A figure that only waits then ends after 4 seconds. */
const MIN_SHARE = 0.2;

/** Runs in Obsidian's main process, so it must not use anything from outside its own body. */
function reportUse(
  app: Remote['app'],
  timers: typeof Timers,
  os: typeof System,
  win: WebContents,
  ms: number,
  tell: (json: string) => void,
): () => void {
  let before = [0, 0];
  const timer = timers.setInterval(() => {
    const times = os.cpus().map((core) => core.times);
    const now = [times.reduce((sum, { idle }) => sum + idle, 0), times.reduce((sum, { user, nice, sys, irq }) => sum + user + nice + sys + irq, 0)];
    const [idle = 0, busy = 0] = now.map((sum, n) => sum - before[n]!);
    before = now;
    const processes = app.getAppMetrics().map(({ pid, type, memory: m, cpu }) => [pid, type, m.privateBytes ?? m.workingSetSize, cpu.cumulativeCPUUsage]);
    tell(JSON.stringify({ isBusy: idle < (idle + busy) * 0.1, processes }));
  }, ms);
  // A window that reloads or crashes cannot end the report itself.
  const ends = ['did-navigate', 'render-process-gone', 'destroyed'];
  const stop = () => {
    timers.clearInterval(timer);
    for (const name of ends) win.removeListener(name, stop);
  };
  for (const name of ends) win.on(name, stop);
  return stop;
}

/** Each question to the main process would stop this window until the answer, so the numbers come without one. */
function watchUse(): void {
  const report = remote.require('node:vm').runInThisContext(`(${reportUse.toString()})`) as typeof reportUse;
  stopReport = report(remote.app, remote.require('node:timers'), remote.require('node:os'), remote.getCurrentWebContents(), TICK_MS, (json) => {
    const news = JSON.parse(json) as { isBusy: boolean; processes: [pid: number, type: string, size: number, seconds?: number][] };
    isBusy = news.isBusy;
    memory = new Map(news.processes.map(([pid, , size]) => [pid, size]));
    used = new Map(
      news.processes.map(([pid, , , seconds]) => {
        // Older versions of Electron do not know the time, and then each tick counts in full.
        if (seconds === undefined) return [pid, { seconds: 0, share: 1 }];
        return [pid, { seconds, share: ((seconds - (used.get(pid)?.seconds ?? 0)) * 1000) / TICK_MS }];
      }),
    );
    mainMemory = news.processes.find(([, type]) => type === 'Browser')![2];
    mainMemoryBefore ??= mainMemory;
  });
}

function start(figure: Figure): void {
  if (live.size === 0) mainMemoryBefore = undefined;
  live.add(figure);
  if (timer !== undefined) return;
  timer = window.setInterval(() => {
    for (const each of live) each.tick();
  }, TICK_MS);
  watchUse();
}

/** Ends the watchdog when no figure is left. This asks the main process, which can be busy with the last figure. */
function rest(): void {
  if (live.size > 0 || timer === undefined) return;
  window.clearInterval(timer);
  stopReport!();
  timer = undefined;
}

/**
 * Runs one piece of untrusted figure code in a process of its own, without Node, Obsidian, or a
 * network. To replace the code, create a new figure and dispose of the old one: time and
 * parameters belong to the caller.
 *
 * A sandboxed frame is not enough: all frames share one process, so one figure could crash the others.
 */
export class Figure extends FigureProcess<WebviewTag> {
  override readonly ready: Promise<void>;

  /** The frame of a widget has a second process. */
  private pids: number[] = [];
  private id?: number;

  /** `parent` holds the process view, which is hidden at first. Use `workspace.containerEl` for one that stays hidden: a pop-out window can close. */
  constructor(parent: HTMLElement, code: string, options: FigureOptions = {}) {
    super();
    // Electron does not document `remote`, so a later version can lack it, and nothing else isolates the figure.
    const canIsolate = (remote as Remote | undefined) !== undefined;
    if (canIsolate) start(this);
    this.ready = canIsolate
      ? this.start(parent, code, options)
      : Promise.reject(new FigureError('Figures cannot run here, because this version of Obsidian lacks the part that isolates them.'));
    this.ready.catch(() => this.dispose());
  }

  tick(): void {
    const own = this.pids.reduce((sum, pid) => sum + (memory.get(pid) ?? 0), 0);
    // Nothing tells which figure made a blob, so all figures stop then.
    if (own + mainMemory - (mainMemoryBefore ?? mainMemory) > MAX_MEMORY_KB) {
      this.stop('The figure was stopped because it used more than 1 GB of memory.');
    } else if (this.view?.isConnected === false) {
      this.crash();
    } else {
      const share = this.pids.reduce((sum, pid) => sum + (used.get(pid)?.share ?? 0), 0);
      this.countTick(isBusy ? Math.min(1, Math.max(MIN_SHARE, share)) : 1);
    }
  }

  private async start(parent: HTMLElement, code: string, options: FigureOptions): Promise<void> {
    const { fonts = [], state } = options;
    try {
      await this.launch(parent, options);
    } catch (error) {
      // Electron can also fail with an error of its own, when Obsidian takes the element out of the page.
      if (this.view && !(error instanceof FigureError)) this.crash();
      throw this.stopped ?? error;
    }
    await this.prepare({ type: 'load', code, fonts, state });
  }

  /** Starts the process, or the two of a widget, without any figure code. */
  private async launch(parent: HTMLElement, { data, state }: FigureOptions): Promise<void> {
    let files: DataFile[] | undefined;
    let contents: WebContents;
    await this.limit(START_TICKS, async () => {
      files = await data;
      await goOffline();
      if (this.stopped) return;
      if (state !== undefined) stopLookups();
      const view = parent.createEl('webview', {
        attr: {
          partition: PARTITION,
          // WebGL uses the GPU process, which Obsidian's own window needs.
          webpreferences: 'sandbox=yes,contextIsolation=yes,webgl=no,autoplayPolicy=document-user-activation-required',
          style: HIDDEN,
          'aria-hidden': 'true',
          src: state === undefined ? GUEST_URL : WIDGET_URL,
        },
      });
      this.view = view;
      view.addEventListener('render-process-gone', () => this.crash());
      view.addEventListener('load-commit', () => (this.id ??= view.getWebContentsId()));
      await new Promise((resolve) => view.addEventListener('dom-ready', resolve, { once: true }));
      this.id = view.getWebContentsId();
      contents = remote.webContents.fromId(this.id);
      for (const name of FORWARDED) contents.removeAllListeners(name);
      // A page can open peer connections, which do not use the proxy.
      if (state !== undefined) contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
      this.pids = [contents.getOSProcessId()];
      view.addEventListener('dom-ready', () => this.crash());
    });
    // This also waits for the frame of a widget.
    await this.prepare({ type: 'data', files: files ?? [] }, START_TICKS);
    if (state !== undefined) this.pids.push(...contents!.mainFrame.frames.map(({ osProcessId }) => osProcessId));
  }

  protected override async send(request: Request): Promise<unknown> {
    try {
      // This fails at once when Obsidian took the element out of the page.
      return await this.view!.executeJavaScript(`ask(${JSON.stringify(request)})`);
    } catch {
      return this.crash();
    }
  }

  private crash(): void {
    // An element that was in the page before starts again with an empty process.
    this.isMoved ||= !this.stopped && !this.isSame();
    this.stop('The figure crashed. It may need too much memory.');
  }

  private isSame(): boolean {
    try {
      return this.view!.isConnected && this.view!.getWebContentsId() === this.id;
    } catch {
      return false;
    }
  }

  protected override stop(message: string): void {
    super.stop(message);
    live.delete(this);
    window.setTimeout(rest, REST_MS);
  }
}
