import { Menu, setIcon } from 'obsidian';
import type { FilmFormat } from '../export/video';
import type { Scene } from './scene';

const SPEEDS = [0.25, 0.5, 1, 2];

/** Rounds to three digits below the size of the range, so a value stays readable in the note. */
export function roundParam(value: number, min: number, max: number): number {
  return Number(value.toFixed(Math.min(20, Math.max(0, 3 - Math.floor(Math.log10(max - min))))));
}

/** The bar below a figure. Every part is a native control, so the keyboard works without extra code. */
export class Controls {
  private readonly el: HTMLElement;
  private scene?: Scene;
  private update: (() => void)[] = [];
  private shape = '';

  constructor(
    parent: HTMLElement,
    /** An exported file has no note, so it leaves out these two. */
    private readonly useAsStill?: () => void,
    private readonly exportAs?: (format: FilmFormat) => void,
  ) {
    this.el = parent.createDiv('draftar-figure-controls');
    // In the editor, a click that reaches a callout opens the source of the callout.
    this.el.addEventListener('click', (event) => event.stopPropagation());
  }

  sync(scene: Scene, enabled: boolean): void {
    const { block } = scene;
    // Only a change of the settings builds the controls again, so a slider never loses the pointer.
    const shape = JSON.stringify([block?.duration, block?.params]);
    if (scene !== this.scene || shape !== this.shape) {
      this.scene = scene;
      this.shape = shape;
      this.build(scene);
    }
    for (const update of this.update) update();
    for (const control of this.el.findAll('button, input, select')) control.toggleAttribute('disabled', !enabled);
  }

  private build(scene: Scene): void {
    const { block } = scene;
    this.el.empty();
    this.update = [];
    if (!block || block.widget) return;
    const bar = this.el.createDiv('draftar-figure-bar');
    if (block.duration > 0) this.buildClock(bar, scene, block.duration);
    if (this.useAsStill) {
      const still = bar.createEl('button', { text: 'Use as still', cls: 'draftar-figure-still' });
      still.addEventListener('click', this.useAsStill);
    }
    if (this.exportAs && block.duration > 0) this.buildMenu(bar, this.exportAs);

    for (const [name, { min, max }] of Object.entries(block.params)) {
      const row = this.el.createEl('label', 'draftar-figure-param');
      row.createSpan({ text: name });
      const slider = this.createSlider(row, max, min);
      const output = row.createEl('output');
      slider.addEventListener('input', () => scene.setParam(name, roundParam(slider.valueAsNumber, min, max)));
      this.update.push(() => {
        const value = scene.params[name]!;
        slider.valueAsNumber = value;
        output.setText(String(value));
      });
    }
  }

  private buildMenu(bar: HTMLElement, exportAs: (format: FilmFormat) => void): void {
    const button = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'Export', 'aria-haspopup': 'menu' } });
    setIcon(button, 'download');
    button.addEventListener('click', () => {
      const menu = new Menu();
      menu.addItem((item) => item.setTitle('Export as video').onClick(() => exportAs('video')));
      menu.addItem((item) => item.setTitle('Export as GIF').onClick(() => exportAs('gif')));
      // The keyboard gives a click no position.
      const { left, bottom } = button.getBoundingClientRect();
      menu.showAtPosition({ x: left, y: bottom }, button.doc);
    });
  }

  private buildClock(bar: HTMLElement, scene: Scene, duration: number): void {
    const play = bar.createEl('button', 'clickable-icon');
    play.addEventListener('click', () => {
      if (scene.running && scene.playing) scene.pause();
      else scene.play();
    });
    let shown: boolean | undefined;
    this.update.push(() => {
      const moves = scene.running && scene.playing;
      if (moves === shown) return;
      shown = moves;
      setIcon(play, moves ? 'pause' : 'play');
      play.ariaLabel = moves ? 'Pause' : 'Play';
    });

    const time = this.createSlider(bar, duration);
    time.ariaLabel = 'Time';
    const output = bar.createEl('output');
    time.addEventListener('input', () => scene.seek(Number(time.valueAsNumber.toFixed(3))));
    this.update.push(() => {
      const text = `${scene.time.toFixed(2)} s`;
      time.valueAsNumber = scene.time;
      time.ariaValueText = text;
      output.setText(text);
    });

    const loop = bar.createEl('button', { cls: 'clickable-icon', attr: { 'aria-label': 'Loop' } });
    setIcon(loop, 'repeat');
    loop.addEventListener('click', () => scene.setLoop(!scene.loop));
    this.update.push(() => {
      loop.ariaPressed = String(scene.loop);
      loop.toggleClass('is-active', scene.loop);
    });

    const speed = bar.createEl('select', { cls: 'dropdown', attr: { 'aria-label': 'Speed' } });
    for (const factor of SPEEDS) speed.createEl('option', { value: String(factor), text: `${factor}×` });
    speed.addEventListener('change', () => scene.setSpeed(Number(speed.value)));
    this.update.push(() => (speed.value = String(scene.speed)));
  }

  private createSlider(parent: HTMLElement, max: number, min = 0): HTMLInputElement {
    // With the step `any`, an arrow key moves the slider by a hundredth of its range.
    return parent.createEl('input', { type: 'range', attr: { min, max, step: 'any' } });
  }
}
