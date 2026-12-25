import type { LiveBlock, Program } from './block';
import { problemInCode } from './problem';
import type { FigureProcess, WidgetNews } from './process';
import { Scene, type SceneView } from './scene';

const PING_MS = 100;

/**
 * A figure that draws its own page and takes input. It has a visible process in one of its views. The
 * values of its model outlive that process, which ends whenever Obsidian takes the view out of the page.
 */
export class Widget extends Scene {
  /** The values of the model as JSON, after the first change. */
  private state?: string;
  /** Where the process is, or was. */
  private place?: SceneView;
  private resets = 0;

  isIn(view: SceneView): boolean {
    return this.figure !== undefined && this.place === view;
  }

  get canStart(): boolean {
    return this.program !== undefined;
  }

  /** Starts the widget in this view, also when it runs in another one or was stopped. */
  startIn(view: SceneView): void {
    this.close();
    this.problem = undefined;
    this.place = view;
    this.rank = this.host.nextRank();
    this.change();
    this.sync();
  }

  override wantsProcess(): boolean {
    // An error in a handler of the widget does not end it.
    return this.view !== undefined && this.program !== undefined && (!this.problem || this.figure !== undefined);
  }

  override detach(view: SceneView): void {
    if (this.isIn(view)) this.close();
    super.detach(view);
  }

  override change(): void {
    if (this.figure && this.view && this.view !== this.place) this.close();
    this.host.schedule();
  }

  override setBlock(block: LiveBlock, program?: Program): void {
    if (this.block && JSON.stringify(this.block.widget) !== JSON.stringify(block.widget)) {
      this.close();
      this.state = undefined;
      this.resets++;
    }
    super.setBlock(block, program);
  }

  override setRunning(running: boolean): void {
    if (running && !this.figure) void this.run();
    else if (running === this.running) return;
    this.running = running;
    if (!running) this.idleSince = performance.now();
    this.sync();
  }

  /** A widget that waits for a process shows a button instead of a picture. */
  override async drawOnce(): Promise<void> {}

  override close(): void {
    const { figure, resets } = this;
    if (!figure) return;
    this.figure = undefined;
    this.running = false;
    this.problem = undefined;
    const keep = (news: WidgetNews) => {
      if (!this.figure && resets === this.resets) this.state = news.state ?? this.state;
    };
    figure.end().then(keep, () => {});
    this.sync();
  }

  /** The place where it runs stays, although another view may be visible too. */
  protected override get view(): SceneView | undefined {
    const { place } = this;
    const isUsable = place && this.views.has(place) && place.visible && place.box.isConnected;
    return isUsable ? place : super.view;
  }

  private async run(): Promise<void> {
    const view = this.view!;
    this.place = view;
    const state = this.state ?? JSON.stringify(this.block!.widget!.values);
    const figure = this.host.start(this.path, this.program!, { parent: view.box, state });
    this.figure = figure;
    try {
      await figure.ready;
      await figure.show();
      while (this.figure === figure) {
        const news = await figure.ping(view.dark);
        // The answer can come after the widget was closed. A new process has its values already.
        if (this.figure && this.figure !== figure) return;
        this.state = news.state ?? this.state;
        if (news.message !== undefined && this.figure) this.showProblem(news);
        await sleep(PING_MS);
      }
    } catch (error) {
      this.end(figure, error);
    }
  }

  private end(figure: FigureProcess, error: unknown): void {
    if (this.figure !== figure) return;
    this.close();
    // Obsidian takes the page of a figure apart while it is out of sight, and it starts again later.
    if (!figure.isMoved) this.showProblem(error);
    this.host.schedule();
    this.sync();
  }

  private showProblem(error: unknown): void {
    this.problem = problemInCode(error, this.block!, this.program?.file);
    this.sync();
  }
}
