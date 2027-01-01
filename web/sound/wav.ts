// Writes sound as a WAV, the one kind of audio file that everything opens and nothing is lost in.

/** 24 bits for each side. The quietest thing that can hold is far below what anyone can hear. */
const BYTES = 3, FRAME = 2 * BYTES, TOP = 2 ** 23;
const HEADER = 44;
/** It says how long it is in 32 bits, and everything after the first 8 bytes counts. */
const MOST = Math.floor((2 ** 32 - 1 - (HEADER - 8)) / FRAME);

export class Wav {
  readonly #rate: number;
  /** A browser can keep these on disk, so a long one doesn't have to fit in memory. */
  readonly #parts: Blob[] = [];
  /** How many samples are in those, and how much silence there has been since. It's only kept if it ends. */
  #length = 0;
  #silence = 0;
  /** A second of nothing. */
  readonly #still: Blob;

  constructor(rate: number) {
    this.#rate = rate;
    this.#still = new Blob([new Uint8Array(rate * FRAME)]);
  }

  /** Say so now if this many more samples are too many. */
  expect(samples: number): void {
    if (this.#length + this.#silence + samples <= MOST) return;
    throw new Error(`It's too long. An audio file can hold ${Math.floor(MOST / this.#rate / 3600)} hours.`);
  }

  /** Go on with these, at this level. Anything over the top is cut off there. */
  add(left: Float32Array, right: Float32Array, level: number): void {
    this.expect(left.length);
    const bytes = new DataView(new ArrayBuffer(left.length * FRAME));
    const put = (at: number, value: number) => {
      const whole = Math.max(-TOP, Math.min(TOP - 1, Math.round(value * level * TOP)));
      bytes.setInt16(at, whole & 0xffff, true);
      bytes.setInt8(at + 2, whole >> 16);
      return whole !== 0;
    };
    let heard = 0;
    for (let i = 0; i < left.length; i++) {
      const onLeft = put(i * FRAME, left[i]!), onRight = put(i * FRAME + BYTES, right[i]!);
      if (onLeft || onRight) heard = i + 1;
    }
    if (heard) {
      this.#rest(this.#silence);
      this.#parts.push(new Blob([bytes.buffer.slice(0, heard * FRAME)]));
      this.#length += heard;
    }
    this.#silence += left.length - heard;
  }

  /** Keep this much of the silence there has been. However long it is, it's the same second again and again. */
  #rest(samples: number): void {
    for (let left = samples; left > 0; left -= this.#rate) {
      this.#parts.push(left < this.#rate ? this.#still.slice(0, left * FRAME) : this.#still);
    }
    this.#length += samples;
    this.#silence -= samples;
  }

  /** All of it, without the silence at the end unless it's needed to be this many samples long. */
  file(atLeast: number): Blob {
    this.#rest(Math.min(this.#silence, Math.max(0, atLeast - this.#length)));
    const size = this.#length * FRAME, header = new DataView(new ArrayBuffer(HEADER));
    const word = (at: number, text: string) => {
      for (let i = 0; i < 4; i++) header.setUint8(at + i, text.charCodeAt(i));
    };
    word(0, "RIFF");
    header.setUint32(4, HEADER - 8 + size, true);
    word(8, "WAVE");
    word(12, "fmt ");
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true); // Plain numbers, not squeezed in any way.
    header.setUint16(22, 2, true); // Left and right.
    header.setUint32(24, this.#rate, true);
    header.setUint32(28, this.#rate * FRAME, true);
    header.setUint16(32, FRAME, true);
    header.setUint16(34, 8 * BYTES, true);
    word(36, "data");
    header.setUint32(40, size, true);
    return new Blob([header, ...this.#parts], { type: "audio/wav" });
  }
}
