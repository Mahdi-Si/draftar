import type { LiveBlock, Program } from '../../figures/block';
import { Controls } from '../../figures/controls';
import type { DataFile } from '../../figures/data';
import type { FigureFont, Request } from '../../figures/guest';
import { FigureProcess, HIDDEN, START_TICKS, TICK_MS } from '../../figures/process';
import { Scene, Stage, type SceneView } from '../../figures/scene';
import { Widget } from '../../figures/widget';

/** A figure that the author trusts. */
export interface FileFigure {
  block: LiveBlock;
  code: string;
  files: DataFile[];
}

/** What the plugin writes into the file for this program. */
export interface FileData {
  /** The pages that hold a scene and a widget, as in the plugin. */
  guests: { scene: string; widget: string };
  /** The family of the paper font. */
  font: string;
  /** By the key in `data-still` of the image that the figure replaces. */
  figures: Record<string, FileFigure>;
}

const { document: page } = window;

interface FileProgram extends Program {
  files: DataFile[];
}

interface FrameOptions {
  url: string;
  fonts: FigureFont[];
  files: DataFile[];
  state?: string;
}

/**
 * Runs one piece of untrusted figure code in a sandboxed frame. Its page is the one of the plugin, so it
 * has the same content policy, and the policy of this file holds in it too.
 *
 * shortcut: the frames of a file share one process and have no limit of memory, so one bad figure can stop the
 * others, but not the page. Give each its own process when a browser offers that.
 */
class FrameFigure extends FigureProcess<HTMLIFrameElement> {
  override readonly ready: Promise<void>;
  private readonly timer = window.setInterval(() => this.countTick(), TICK_MS);

  constructor(parent: HTMLElement, code: string, options: FrameOptions) {
    super();
    this.ready = this.start(parent, code, options);
    this.ready.catch(() => this.dispose());
  }

  private async start(parent: HTMLElement, code: string, { url, fonts, files, state }: FrameOptions): Promise<void> {
    await this.limit(START_TICKS, () => {
      const frame = parent.createEl('iframe', { attr: { sandbox: 'allow-scripts', style: HIDDEN, 'aria-hidden': 'true', title: 'Figure' } });
      this.view = frame;
      return new Promise<void>((resolve) => {
        frame.addEventListener('load', () => resolve());
        frame.src = url;
      });
    });
    await this.prepare({ type: 'data', files }, START_TICKS);
    await this.prepare({ type: 'load', code, fonts, state });
  }

  /** Each request has its own port, so the page listens to no message from anywhere else. */
  protected override send(request: Request): Promise<unknown> {
    const { port1, port2 } = new MessageChannel();
    return new Promise((resolve) => {
      port1.addEventListener('message', ({ data }) => {
        port1.close();
        resolve(data);
      });
      port1.start();
      // The frame has no origin that could be named here, and nothing but this program can change its address.
      this.view!.contentWindow!.postMessage(request, '*', [port2]);
    });
  }

  protected override stop(message: string): void {
    super.stop(message);
    window.clearInterval(this.timer);
  }
}

class FileStage extends Stage {
  constructor(
    private readonly guests: FileData['guests'],
    private readonly fonts: FigureFont[],
  ) {
    super();
  }

  override start(_path: string, program: Program, { parent = page.body, state }: { parent?: HTMLElement; state?: string } = {}): FigureProcess {
    const { code, isWidget, files } = program as FileProgram;
    return new FrameFigure(parent, code, { url: this.guests[isWidget ? 'widget' : 'scene'], fonts: this.fonts, files, state });
  }
}

/** One figure of the file. Its still stays until the first picture is there. */
class FileView implements SceneView {
  readonly win = window;
  readonly box: HTMLElement;
  width = 0;
  private onScreen = false;
  private readonly canvas: HTMLCanvasElement;
  private readonly rest: HTMLElement;
  private readonly controls: Controls;
  private readonly error: HTMLElement;
  private readonly scene: Scene;

  constructor(
    private readonly still: HTMLElement,
    stage: Stage,
    key: string,
    { block, code, files }: FileFigure,
  ) {
    const isWidget = block.widget !== undefined;
    const picture = still.ownerDocument.createElement('div');
    picture.className = 'draftar-figure-picture';
    picture.style.setProperty('--figure-height', `${block.height}px`);
    still.replaceWith(picture);
    this.canvas = picture.createEl('canvas');
    this.canvas.hidden = true;
    this.box = picture.createDiv('draftar-figure-box');
    this.rest = picture.createDiv('draftar-figure-rest');
    this.scene = stage.scene(`#${key}`, isWidget ? Widget : Scene);
    const { scene } = this;
    this.rest.createEl('button', { text: 'Start' }).addEventListener('click', () => {
      if (scene instanceof Widget) scene.startIn(this);
    });
    this.rest.hidden = true;
    picture.prepend(still);
    const below = still.ownerDocument.createElement('div');
    picture.after(below);
    this.controls = new Controls(below);
    this.error = below.createDiv({ cls: 'draftar-figure-error', attr: { role: 'status' } });

    scene.attach(this);
    const program: FileProgram = { code, files, data: [], isWidget };
    scene.setBlock(block, program);
    const change = () => {
      scene.change();
      this.sync();
    };
    new IntersectionObserver((entries) => {
      this.onScreen = entries.at(-1)!.isIntersecting;
      change();
    }).observe(picture);
    new ResizeObserver(() => {
      if (picture.clientWidth === this.width) return;
      this.width = picture.clientWidth;
      scene.change(true);
    }).observe(picture);
    still.ownerDocument.addEventListener('visibilitychange', change);
  }

  get visible(): boolean {
    return this.onScreen && !this.still.ownerDocument.hidden;
  }

  get dark(): boolean {
    return DARK.matches;
  }

  paint(picture: ImageBitmap): void {
    const { canvas, still } = this;
    canvas.width = picture.width;
    canvas.height = picture.height;
    canvas.getContext('2d')!.drawImage(picture, 0, 0);
    canvas.hidden = false;
    still.hidden = true;
  }

  sync(): void {
    const { scene, still, rest, error } = this;
    this.controls.sync(scene, true);
    if (scene instanceof Widget) {
      still.hidden = scene.isIn(this);
      rest.hidden = scene.isIn(this) || !this.visible;
    }
    const text = scene.problem?.message ?? '';
    if (error.textContent !== text) error.textContent = text;
  }
}

const DARK = window.matchMedia('(prefers-color-scheme: dark)');
const { guests, font, figures } = JSON.parse(page.querySelector('script[type="application/json"]')!.textContent) as FileData;

/** The upright and the italic face of the paper font. The text of the file uses the same data. */
const fonts = [...page.styleSheets]
  .flatMap(({ cssRules }) => [...cssRules])
  .filter((rule) => rule instanceof CSSFontFaceRule)
  .map(({ style }) => (name: string) => style.getPropertyValue(name).replace(/^(?:url\()?"?|"?\)?$/g, ''))
  .filter((get) => get('font-family') === font && get('font-weight') === '400')
  .map((get) => ({ url: get('src'), weight: '400', style: get('font-style') }));
const stage = new FileStage(guests, fonts);
for (const still of page.querySelectorAll<HTMLElement>('figure > img[data-still]')) {
  const key = still.dataset['still']!;
  if (Object.hasOwn(figures, key)) new FileView(still, stage, key, figures[key]!);
}
DARK.addEventListener('change', () => stage.redraw());
