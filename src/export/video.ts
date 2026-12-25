import { randomUUID } from 'node:crypto';
import { copyFile, mkdtemp, open, rename, rm, type FileHandle } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { remote } from 'electron';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import { Notice } from 'obsidian';
import type { Program } from '../figures/block';
import type { FigureHost } from '../figures/host';
import { WebmWriter } from './webm';

export type FilmFormat = 'video' | 'gif';

/** One loop of a figure, as the reader set it. The size is in CSS pixels. */
export interface Film {
  path: string;
  program: Program;
  params: Record<string, unknown>;
  duration: number;
  width: number;
  height: number;
}

/** GIF counts its time in hundredths of a second, so 20 frames per second are exact and 60 are not. */
const FORMATS = {
  video: { fps: 60, scale: 2, extension: 'webm', name: 'WebM video' },
  gif: { fps: 20, scale: 1, extension: 'gif', name: 'GIF' },
};
const KEY_FRAMES = 120;
/** From 0, the best, to 63. At this value the mean error of a color is below 0.5 of 255. */
const QUANTIZER = 16;
const MAX_QUEUE = 4;

/** Takes the frames in their order. */
interface Encoder {
  add(picture: ImageData, frame: number): Promise<void>;
  finish(): Promise<void>;
  close(): void;
}

/** Asks for a place and writes the film there. It reports its own errors. */
export async function exportFilm(host: FigureHost, film: Film, format: FilmFormat): Promise<void> {
  if (host.exporting) {
    new Notice('Another figure is being exported. Wait for its end, or cancel it.');
    return;
  }
  const control = new AbortController();
  host.exporting = control;
  try {
    const { extension, name } = FORMATS[format];
    const note = path.posix.basename(film.path, '.md');
    const { canceled, filePath } = await remote.dialog.showSaveDialog({
      defaultPath: `${note}.${extension}`,
      filters: [{ name, extensions: [extension] }],
    });
    if (canceled || !filePath || control.signal.aborted) return;
    await write(host, film, format, filePath, control);
    new Notice(`The figure is in ${filePath}.`);
  } catch (error) {
    if (control.signal.aborted) return;
    console.error(error);
    new Notice(`The export failed. ${(error as Error).message}`);
  } finally {
    host.exporting = undefined;
  }
}

async function write(host: FigureHost, film: Film, format: FilmFormat, target: string, control: AbortController): Promise<void> {
  const { fps, scale } = FORMATS[format];
  const { signal } = control;
  const { params, width, height } = film;
  const frames = Math.max(1, Math.round(film.duration * fps));
  // The video format halves the colors in both directions, so it needs even sizes.
  const canvas = new OffscreenCanvas(Math.ceil((width * scale) / 2) * 2, Math.ceil((height * scale) / 2) * 2);
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;

  const progress = new Progress(frames, () => control.abort());
  const figure = host.start(film.path, film.program);
  signal.addEventListener('abort', () => figure.dispose());
  const folder = await mkdtemp(path.join(tmpdir(), 'draftar-film-'));
  const temporary = path.join(folder, 'film');
  // The name is new, so that a file of the user is safe.
  const part = `${target}.${randomUUID()}.part`;
  let file: FileHandle | undefined;
  let encoder: Encoder | undefined;
  try {
    file = await open(temporary, 'w');
    encoder = format === 'gif' ? new GifFile(file) : await VideoFile.create(file, canvas, frames);
    await figure.ready;
    for (let frame = 0; frame < frames; frame++) {
      // The time comes from the count, so a slow figure gives the same film as a fast one.
      const { bitmap } = await figure.draw({ t: frame / fps, params, width, height, pixelRatio: scale });
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      await encoder.add(ctx.getImageData(0, 0, canvas.width, canvas.height), frame);
      signal.throwIfAborted();
      progress.show(frame + 1);
    }
    await encoder.finish();
    await file.close();
    file = undefined;
    signal.throwIfAborted();
    // An old file stays whole until the new one is complete.
    await copyFile(temporary, part);
    await rename(part, target);
  } finally {
    progress.hide();
    figure.dispose();
    encoder?.close();
    await file?.close();
    await rm(part, { force: true });
    await rm(folder, { recursive: true, force: true });
  }
}

class Progress {
  private readonly notice: Notice;
  private readonly text: HTMLElement;
  private readonly bar: HTMLProgressElement;

  constructor(
    private readonly frames: number,
    onCancel: () => void,
  ) {
    this.notice = new Notice('', 0);
    const el = this.notice.messageEl;
    el.addClass('draftar-export');
    // A click on a notice closes it, and the button would be gone.
    el.addEventListener('click', (event) => event.stopPropagation());
    this.text = el.createDiv();
    this.bar = el.createEl('progress', { attr: { max: frames, 'aria-label': 'Export' } });
    el.createEl('button', { text: 'Cancel' }).addEventListener('click', onCancel);
    this.show(0);
  }

  show(done: number): void {
    this.text.setText(`Exporting frame ${done} of ${this.frames}`);
    this.bar.value = done;
  }

  hide(): void {
    this.notice.hide();
  }
}

/**
 * Converts colors to BT.709, with one color sample for four pixels. The browser's own conversion of a
 * canvas moves edges by a pixel at some widths, or takes the numbers of BT.601.
 */
function toYuv(rgba: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray<ArrayBuffer> {
  const size = width * height;
  const yuv = new Uint8ClampedArray(size * 1.5);
  for (let i = 0; i < size; i++) {
    yuv[i] = 16 + rgba[4 * i]! * 0.18259 + rgba[4 * i + 1]! * 0.61423 + rgba[4 * i + 2]! * 0.06201;
  }
  const row = 4 * width;
  let to = size;
  for (let y = 0; y < height; y += 2) {
    for (let x = 0; x < width; x += 2) {
      const at = y * row + 4 * x;
      const mean = (c: number) => (rgba[at + c]! + rgba[at + c + 4]! + rgba[at + c + row]! + rgba[at + c + row + 4]!) / 4;
      const [r, g, b] = [mean(0), mean(1), mean(2)];
      yuv[to] = 128 - 0.10064 * r - 0.33857 * g + 0.43922 * b;
      yuv[to + size / 4] = 128 + 0.43922 * r - 0.39894 * g - 0.04027 * b;
      to++;
    }
  }
  return yuv;
}

class VideoFile implements Encoder {
  private readonly encoder: VideoEncoder;
  private readonly chunks: EncodedVideoChunk[] = [];
  private written = 0;
  private error?: Error;

  private constructor(
    config: VideoEncoderConfig,
    private readonly writer: WebmWriter,
  ) {
    this.encoder = new VideoEncoder({
      output: (chunk) => this.chunks.push(chunk),
      error: (error) => (this.error = error),
    });
    this.encoder.configure(config);
  }

  static async create(file: FileHandle, { width, height }: OffscreenCanvas, frames: number): Promise<VideoFile> {
    const { fps } = FORMATS.video;
    const config: VideoEncoderConfig = {
      codec: 'vp09.00.62.08',
      width,
      height,
      framerate: fps,
      bitrateMode: 'quantizer',
      // Every machine writes the same film.
      hardwareAcceleration: 'prefer-software',
    };
    const { supported } = await VideoEncoder.isConfigSupported(config);
    if (!supported) throw new Error('This version of Obsidian cannot write a video of this size.');
    const writer = new WebmWriter(file);
    await writer.start(width, height, fps, frames);
    return new VideoFile(config, writer);
  }

  async add({ data, width, height }: ImageData, frame: number): Promise<void> {
    const length = 1e6 / FORMATS.video.fps;
    const picture = new VideoFrame(toYuv(data, width, height), {
      format: 'I420',
      codedWidth: width,
      codedHeight: height,
      colorSpace: { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false },
      timestamp: Math.round(frame * length),
      duration: Math.round(length),
    });
    const options = { keyFrame: frame % KEY_FRAMES === 0, vp9: { quantizer: QUANTIZER } };
    this.encoder.encode(picture, options);
    picture.close();
    while (this.encoder.encodeQueueSize > MAX_QUEUE && !this.error) {
      await new Promise((resolve) => this.encoder.addEventListener('dequeue', resolve, { once: true }));
    }
    await this.write();
  }

  async finish(): Promise<void> {
    await this.encoder.flush();
    await this.write();
    await this.writer.finish();
  }

  close(): void {
    if (this.encoder.state !== 'closed') this.encoder.close();
  }

  private async write(): Promise<void> {
    if (this.error) throw this.error;
    for (const chunk of this.chunks.splice(0)) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      await this.writer.add(data, this.written++, chunk.type === 'key');
    }
  }
}

class GifFile implements Encoder {
  private readonly gif = GIFEncoder();

  constructor(private readonly file: FileHandle) {}

  async add({ data, width, height }: ImageData): Promise<void> {
    const palette = quantize(data, 256);
    this.gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay: 1000 / FORMATS.gif.fps });
    await this.write();
  }

  async finish(): Promise<void> {
    this.gif.finish();
    await this.write();
  }

  close(): void {}

  private async write(): Promise<void> {
    await this.file.writeFile(this.gif.bytes());
    this.gif.stream.reset();
  }
}
