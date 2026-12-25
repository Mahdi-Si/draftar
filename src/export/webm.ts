import type { FileHandle } from 'node:fs/promises';

/** An element of the file: an ID, a size in eight bytes, and the content. A number is an unsigned integer. */
function element(id: number, ...content: (number | string | Uint8Array)[]): Buffer {
  const parts = content.map((part) => {
    if (typeof part === 'string') return Buffer.from(part);
    return typeof part === 'number' ? bytesOf(part) : part;
  });
  return Buffer.concat([bytesOf(id), sizeOf(parts.reduce((sum, { length }) => sum + length, 0)), ...parts]);
}

function bytesOf(value: number): Buffer {
  const hex = value.toString(16);
  return Buffer.from(hex.padStart(hex.length + (hex.length % 2), '0'), 'hex');
}

function sizeOf(length: number): Buffer {
  const size = Buffer.alloc(8);
  size.writeBigUInt64BE(2n ** 56n + BigInt(length));
  return size;
}

function long(value: number): Buffer {
  const bytes = Buffer.alloc(8);
  bytes.writeBigUInt64BE(BigInt(value));
  return bytes;
}

const CUES = 0x1c53bb6b;

/**
 * Writes one VP9 track as a WebM file. One unit of time is one frame, so every frame has its exact
 * time. Milliseconds, the usual unit, cannot hold a sixtieth of a second.
 */
export class WebmWriter {
  private readonly cues: Buffer[] = [];
  private cluster: Buffer[] = [];
  private clusterStart = 0;
  private position = 0;
  /** The places of the file count from the start of the segment's content. */
  private segment = 0;
  private seek = 0;

  constructor(private readonly file: FileHandle) {}

  async start(width: number, height: number, fps: number, frames: number): Promise<void> {
    const header = element(
      0x1a45dfa3,
      element(0x4286, 1),
      element(0x42f7, 1),
      element(0x42f2, 4),
      element(0x42f3, 8),
      element(0x4282, 'webm'),
      element(0x4287, 4),
      element(0x4285, 2),
    );
    const nanoseconds = Math.round(1e9 / fps);
    const duration = Buffer.alloc(8);
    duration.writeDoubleBE(frames);
    // The place of the list of key frames comes last in this element, and `finish` fills it in.
    const seek = element(0x114d9b74, element(0x4dbb, element(0x53ab, CUES), element(0x53ac, long(0))));
    const info = element(
      0x1549a966,
      element(0x2ad7b1, nanoseconds),
      element(0x4489, duration),
      element(0x4d80, 'Draftar'),
      element(0x5741, 'Draftar'),
    );
    const video = element(0xe0, element(0xb0, width), element(0xba, height));
    const track = element(
      0xae,
      element(0xd7, 1),
      element(0x73c5, 1),
      element(0x83, 1),
      element(0x9c, 0),
      element(0x86, 'V_VP9'),
      element(0x23e383, nanoseconds),
      video,
    );
    const segment = element(0x18538067);
    this.segment = header.length + segment.length;
    this.seek = this.segment + seek.length - 8;
    await this.write(Buffer.concat([header, segment, seek, info, element(0x1654ae6b, track)]));
  }

  /** Each key frame starts a new part of the file, and a player can jump to it. */
  async add(data: Uint8Array, frame: number, isKey: boolean): Promise<void> {
    if (isKey) {
      await this.endCluster();
      this.clusterStart = frame;
    }
    const head = Buffer.from([0x81, 0, 0, isKey ? 0x80 : 0]);
    head.writeInt16BE(frame - this.clusterStart, 1);
    this.cluster.push(element(0xa3, head, data));
  }

  async finish(): Promise<void> {
    await this.endCluster();
    const cues = this.position - this.segment;
    await this.write(element(CUES, ...this.cues));
    await this.file.write(sizeOf(this.position - this.segment), 0, 8, this.segment - 8);
    await this.file.write(long(cues), 0, 8, this.seek);
  }

  private async endCluster(): Promise<void> {
    if (this.cluster.length === 0) return;
    const place = element(0xb7, element(0xf7, 1), element(0xf1, this.position - this.segment));
    this.cues.push(element(0xbb, element(0xb3, this.clusterStart), place));
    const cluster = element(0x1f43b675, element(0xe7, this.clusterStart), ...this.cluster);
    this.cluster = [];
    await this.write(cluster);
  }

  private async write(bytes: Uint8Array): Promise<void> {
    await this.file.write(bytes, 0, bytes.length, this.position);
    this.position += bytes.length;
  }
}
