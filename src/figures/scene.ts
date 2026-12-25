import type { LiveBlock, Program } from './block';
import { problemInCode, type Problem } from './problem';
import type { DrawOptions, FigureProcess, Picture } from './process';

/** Four processes with a figure in motion are the most that a laptop draws at full speed. */
const MAX_RUNNING = 4;
/** A paused figure can still use the processor in background timers, so its process ends after a while. */
const IDLE_MS = 10_000;
/** Moving pictures are drawn at this scale, and pictures at rest at the scale of the screen. */
const MOVING_PIXEL_RATIO = 1.5;
/** One frame waits to be shown while the next one is on its way. */
const MAX_FRAMES = 2;

/** One place on the screen that shows a scene. */
export interface SceneView {
  readonly win: Window;
  readonly visible: boolean;
  /** Width of the picture in CSS pixels. */
  readonly width: number;
  readonly dark: boolean;
  /** Holds the process of a widget. */
  readonly box: HTMLElement;
  paint(picture: ImageBitmap): void;
  /** Updates the controls and the error. */
  sync(): void;
}

/**
 * The state of one figure of one note: its time, speed and parameters. It outlives the views,
 * because the editor destroys and rebuilds them, and it outlives the process that draws the figure.
 */
export class Scene {
  time = 0;
  speed = 1;
  loop = true;
  /** What the reader wants. The figure moves only when it is also `running`. */
  playing = false;
  /** True while the figure has one of the few processes. */
  running = false;
  block?: LiveBlock;
  problem?: Problem;
  /** shortcut: it stays until the note closes, so 20 figures of 2000 pixels keep 470 MB; drop those off screen when long papers need it. */
  picture?: ImageBitmap;

  /** Higher goes first. */
  rank = 0;
  figure?: FigureProcess;
  idleSince = 0;

  protected readonly views = new Set<SceneView>();
  private readonly changed = new Map<string, number>();
  program?: Program;
  /** Which data the picture shows. */
  private data = '';
  /** True until the time was set by the reader or the clock. */
  private untouched = true;
  /** True when the picture no longer matches the state. */
  private stale = true;
  private heldUntil = 0;
  private ready = false;
  private busy = false;
  private drawsOnce = false;
  private frames: { bitmap: ImageBitmap; time?: number }[] = [];
  private clock = 0;
  /** Time of the last screen frame, while the figure moves. */
  private last?: number;
  private interval = 0;
  private request?: { win: Window; id: number };

  constructor(
    protected readonly host: Stage,
    public key: string,
  ) {}

  get path(): string {
    return this.key.slice(0, this.key.lastIndexOf('#'));
  }

  get params(): Record<string, number> {
    const entries = Object.entries(this.block?.params ?? {});
    return Object.fromEntries(
      entries.map(([name, { min, max, value }]) => [
        name,
        Math.min(max, Math.max(min, this.changed.get(name) ?? value)),
      ]),
    );
  }

  get visible(): boolean {
    return this.view !== undefined;
  }

  get attached(): boolean {
    return this.views.size > 0;
  }

  /** shortcut: two views of different widths show the picture of one of them, scaled to fit. */
  protected get view(): SceneView | undefined {
    return [...this.views].find((view) => view.visible && view.width > 0);
  }

  /** True while a picture is on its way to the screen. */
  private get isDrawing(): boolean {
    return this.busy || this.frames.length > 0;
  }

  wantsProcess(now: number): boolean {
    return (
      this.visible &&
      this.program !== undefined &&
      !this.problem &&
      (this.playing || this.stale || this.isDrawing || this.heldUntil > now)
    );
  }

  attach(view: SceneView): void {
    this.views.add(view);
    this.change();
  }

  detach(view: SceneView): void {
    this.views.delete(view);
    this.change();
  }

  /** Call this after the size, the visibility or the colors of a view changed. */
  change(redraw = false): void {
    if (redraw) this.stale = true;
    // The window that the last request came from may be closed or hidden.
    this.request?.win.cancelAnimationFrame(this.request.id);
    this.request = undefined;
    this.host.schedule();
    this.requestFrame();
  }

  /** Takes over an edited block. The time and the parameters stay. Without a program, nothing runs. */
  setBlock(block: LiveBlock, program?: Program): void {
    const old = this.block;
    const edited = JSON.stringify(old) !== JSON.stringify(block);
    const data = program ? dataKey(program) : '';
    const isNew = program?.code !== this.program?.code || data !== this.data;
    if (!edited && !isNew) return;
    this.block = block;
    for (const [name, { value }] of Object.entries(old?.params ?? {})) {
      if (block.params[name]?.value !== value) this.changed.delete(name);
    }
    this.time = this.untouched ? block.still : Math.min(this.time, block.duration || block.still);
    if (block.duration === 0) this.playing = false;
    else if (!old) this.playing = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (isNew) this.close();
    this.program = program;
    this.data = data;
    this.problem = undefined;
    this.change(true);
    this.sync();
  }

  /** Whether this code has already passed the checks that come before it runs. */
  hasCode(code: string): boolean {
    return this.program?.code === code;
  }

  setProblem(problem: Problem): void {
    this.program = undefined;
    this.close();
    this.fail(problem);
  }

  play(): void {
    if (!this.loop && this.time >= this.block!.duration) this.time = 0;
    this.playing = true;
    this.touch();
  }

  pause(): void {
    this.playing = false;
    this.dropFrames();
    this.stale = true;
    this.touch();
  }

  seek(time: number): void {
    this.untouched = false;
    this.time = time;
    this.pause();
  }

  setParam(name: string, value: number): void {
    this.changed.set(name, value);
    this.stale = true;
    this.touch();
  }

  setSpeed(speed: number): void {
    this.speed = speed;
    this.sync();
  }

  setLoop(loop: boolean): void {
    this.loop = loop;
    this.sync();
  }

  sync(): void {
    for (const view of this.views) view.sync();
  }

  /** Ends the process. The state stays, so a new process can go on from it. */
  close(): void {
    // The picture that is lost here is needed, unless a moving figure has shown an earlier one.
    if (this.isDrawing && !(this.playing && this.picture)) this.stale = true;
    this.figure?.dispose();
    this.figure = undefined;
    this.ready = this.busy = this.running = false;
    this.dropFrames();
  }

  forgetPicture(): void {
    this.picture?.close();
    this.picture = undefined;
    this.stale = true;
  }

  /** The host calls this when the scene gets a process or loses it. */
  setRunning(running: boolean): void {
    if (running !== this.running) {
      this.running = running;
      if (!running) this.idleSince = performance.now();
      this.sync();
    }
    if (!running) return;
    if (!this.figure) {
      const figure = this.host.start(this.path, this.program!);
      this.figure = figure;
      figure.ready.then(
        () => {
          if (this.figure !== figure) return;
          this.ready = true;
          this.requestFrame();
        },
        (error: unknown) => this.failIn(figure, error),
      );
    }
    this.requestFrame();
  }

  /** Draws the still once, for a figure that waits for a process. */
  async drawOnce(): Promise<void> {
    if (!this.stale || this.drawsOnce) return;
    this.drawsOnce = true;
    this.stale = false;
    const { program } = this;
    try {
      const isNeeded = () => program === this.program && !this.running && this.visible;
      const picture = await this.host.snapshot(this.path, program!, this.options(this.time, true), isNeeded);
      if (picture && isNeeded()) {
        this.show(picture.bitmap);
      } else {
        picture?.bitmap.close();
        this.stale = true;
      }
    } catch (error) {
      if (program === this.program) this.fail(problemInCode(error, this.block!, program!.file));
    }
    this.drawsOnce = false;
    this.host.schedule();
  }

  private touch(): void {
    // Only an error of code that ran can go away when it runs again.
    if (this.program) this.problem = undefined;
    this.rank = this.host.nextRank();
    this.heldUntil = performance.now() + IDLE_MS;
    this.change();
    this.sync();
  }

  private options(t: number, still: boolean): DrawOptions {
    const view = this.view!;
    return {
      t,
      params: this.params,
      width: view.width,
      height: this.block!.height,
      pixelRatio: still ? Math.max(MOVING_PIXEL_RATIO, view.win.devicePixelRatio) : MOVING_PIXEL_RATIO,
      dark: view.dark,
    };
  }

  private requestFrame(): void {
    const win = this.view?.win;
    if (!win || this.request) return;
    this.request = { win, id: win.requestAnimationFrame(this.onFrame) };
  }

  /** Runs once for each frame of the screen while the figure moves, and once after each other change. */
  private readonly onFrame = (now: number): void => {
    this.request = undefined;
    const moving = this.ready && this.running && this.playing;
    if (moving) {
      if (this.last === undefined) {
        if (this.untouched) this.time = 0;
        this.untouched = false;
        this.clock = this.time;
        this.interval = 1 / 60;
      } else {
        // A long gap means that the window was hidden or busy, and the figure waits for it.
        this.interval = Math.min(now - this.last, 100) / 1000;
        this.clock = this.wrap(this.clock + this.interval * this.speed);
      }
      this.last = now;
    } else {
      this.last = undefined;
    }

    const frame = this.frames.shift();
    if (frame) {
      if (frame.time !== undefined) {
        this.time = frame.time;
        if (!this.loop && this.time >= this.block!.duration) {
          this.playing = false;
          this.stale = true;
          // After an uneven interval, a waiting frame can be earlier than the end.
          this.dropFrames();
        }
      }
      this.show(frame.bitmap);
    }
    this.draw();
    if (moving) this.requestFrame();
    else if (frame) this.host.schedule();
  };

  /** Asks for the next picture, if one is needed now. */
  private draw(): void {
    const { figure, playing } = this;
    if (!figure || !this.ready || !this.running || this.busy || !this.view) return;
    if (this.frames.length >= MAX_FRAMES || !(playing || this.stale)) return;
    this.stale = false;
    this.busy = true;
    // The clock says what the screen shows now. This picture comes after the ones that wait.
    const ahead = (this.frames.length + 1) * this.interval * this.speed;
    const time = playing ? this.wrap(this.clock + ahead) : this.time;
    figure.draw(this.options(time, !playing)).then(
      ({ bitmap }) => {
        if (this.figure !== figure || (playing && !this.playing)) {
          bitmap.close();
        } else {
          this.frames.push({ bitmap, time: playing ? time : undefined });
        }
        if (this.figure !== figure) return;
        this.busy = false;
        this.requestFrame();
        this.draw();
      },
      (error: unknown) => this.failIn(figure, error),
    );
  }

  private wrap(time: number): number {
    const { duration } = this.block!;
    return this.loop ? time % duration : Math.min(time, duration);
  }

  private show(bitmap: ImageBitmap): void {
    this.picture?.close();
    this.picture = bitmap;
    for (const view of this.views) {
      if (!view.visible) continue;
      view.paint(bitmap);
      view.sync();
    }
  }

  private failIn(figure: FigureProcess, error: unknown): void {
    if (this.figure !== figure) return;
    this.busy = false;
    if (figure.stopped) this.close();
    this.fail(problemInCode(error, this.block!, this.program?.file));
  }

  /** The last good picture stays. The reader can start the figure again. */
  private fail(problem: Problem): void {
    this.problem = problem;
    this.playing = false;
    this.dropFrames();
    this.host.schedule();
    this.sync();
  }

  private dropFrames(): void {
    for (const { bitmap } of this.frames) bitmap.close();
    this.frames = [];
  }
}

/** Changes when a data file changes. */
export const dataKey = ({ data }: Program) => JSON.stringify(data.map(({ path, stat }) => [path, stat.mtime, stat.size]));

/** Shares the few figure processes between all scenes. */
export abstract class Stage {
  protected readonly scenes = new Set<Scene>();
  private readonly byKey = new Map<string, Scene>();
  private rank = 0;
  private timer?: number;
  private queue: Promise<unknown> = Promise.resolve();
  private single?: FigureProcess;
  private closed = false;

  /** Starts a process for the figure. A widget needs the values of its model. */
  abstract start(path: string, program: Program, options?: { parent?: HTMLElement; state?: string }): FigureProcess;

  nextRank(): number {
    return ++this.rank;
  }

  /** Without a kind, which wrong settings do not tell, the figure stays what it was. */
  scene(key: string, Kind?: typeof Scene): Scene {
    let scene = this.byKey.get(key);
    if (!scene || (Kind && scene.constructor !== Kind)) {
      scene = new (Kind ?? Scene)(this, key);
      this.byKey.set(key, scene);
      this.scenes.add(scene);
    }
    return scene;
  }

  /** Keeps a shown figure's state when its ID, its place in the note, or the note's name changes. */
  move(scene: Scene, key: string): void {
    if (this.byKey.get(scene.key) === scene) this.byKey.delete(scene.key);
    scene.key = key;
    this.byKey.set(key, scene);
  }

  redraw(): void {
    for (const scene of this.scenes) scene.change(true);
  }

  /** Decides which figures have a process. */
  schedule(): void {
    window.clearTimeout(this.timer);
    const now = performance.now();
    for (const scene of this.scenes) {
      // Another scene took this one's place in the note.
      if (scene.attached || this.byKey.get(scene.key) === scene) continue;
      this.scenes.delete(scene);
      scene.close();
      scene.forgetPicture();
    }
    const scenes = [...this.scenes];
    const wanted = scenes.filter((scene) => scene.wantsProcess(now)).sort((a, b) => b.rank - a.rank);
    const first = new Set(wanted.slice(0, MAX_RUNNING));

    for (const scene of scenes) if (!first.has(scene)) scene.setRunning(false);
    const idle = scenes.filter((scene) => scene.figure && !first.has(scene)).sort((a, b) => b.idleSince - a.idleSince);
    idle.forEach((scene, i) => {
      if (i >= MAX_RUNNING - first.size || now - scene.idleSince >= IDLE_MS) scene.close();
    });
    for (const scene of first) scene.setRunning(true);
    for (const scene of wanted.slice(MAX_RUNNING)) void scene.drawOnce();

    if (scenes.some((scene) => scene.figure && !(scene.running && scene.playing))) {
      this.timer = window.setTimeout(() => this.schedule(), 1000);
    }
  }

  /** Draws one picture in a process of its own, one after the other. Returns nothing if it is no longer needed. */
  snapshot(
    path: string,
    program: Program,
    options: DrawOptions,
    isNeeded: () => boolean = () => true,
  ): Promise<Picture | undefined> {
    const picture = this.queue.then(async () => {
      if (this.closed || !isNeeded()) return undefined;
      this.single = this.start(path, program, { state: program.isWidget ? JSON.stringify(options.params) : undefined });
      try {
        await this.single.ready;
        return await this.single.draw(options);
      } finally {
        this.single.dispose();
      }
    });
    this.queue = picture.catch(() => {});
    return picture;
  }

  close(): void {
    this.closed = true;
    this.single?.dispose();
    window.clearTimeout(this.timer);
    for (const scene of this.scenes) {
      scene.close();
      scene.forgetPicture();
    }
    this.scenes.clear();
    this.byKey.clear();
  }
}
