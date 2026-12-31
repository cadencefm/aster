// Pushes a part up against a ceiling, which flattens whatever won't fit. That adds
// new harmonics, and some would fold back down as notes nobody played. So it runs
// four times as fast as the sound around it, and works from the area under its
// curve instead of single points on it.
import { clamp, type Drive } from "../song/model.ts";
import { BLOCK } from "./voice.ts";

/** As sharp as a corner gets. Straight off would have no curve to work from. */
const SHARPEST = 0.98;

/** What comes out for what goes in. The ceiling is at 1. */
export function flatten(value: number, edge: number): number {
  const knee = SHARPEST * edge, size = Math.abs(value);
  if (size <= knee) return value;
  return Math.sign(value) * (knee + (1 - knee) * Math.tanh((size - knee) / (1 - knee)));
}

/** The area under that curve, from 0. */
function area(value: number, edge: number): number {
  const knee = SHARPEST * edge, size = Math.abs(value);
  if (size <= knee) return size * size / 2;
  const over = (size - knee) / (1 - knee);
  const bend = over - Math.LN2 + Math.log1p(Math.exp(-2 * over));
  return knee * knee / 2 + knee * (size - knee) + (1 - knee) ** 2 * bend;
}

/**
 * Halves or doubles how many samples there are, and leaves out what only the
 * faster one can hold. Two rows of all-passes, so it adds next to no delay.
 */
class Halver {
  readonly #by: Float64Array;
  readonly #in: Float64Array;
  readonly #out: Float64Array;
  /** The later of the two samples from `double`. */
  second = 0;

  constructor(by: Float64Array) {
    this.#by = by;
    this.#in = new Float64Array(by.length);
    this.#out = new Float64Array(by.length);
  }

  /** Two samples for one. This returns the first. */
  double(value: number): number {
    this.second = this.#row(1, value);
    return this.#row(0, value);
  }
  halve(first: number, second: number): number {
    return (this.#row(0, second) + this.#row(1, first)) / 2;
  }
  clear(): void {
    this.#in.fill(0);
    this.#out.fill(0);
  }

  #row(from: 0 | 1, value: number): number {
    const by = this.#by, before = this.#in, after = this.#out;
    for (let i = from; i < by.length; i += 2) {
      const next = (value - after[i]!) * by[i]! + before[i]!;
      before[i] = value;
      value = after[i] = next;
    }
    return value;
  }
}

/** The all-passes of an elliptic half-band filter. `gap` is how much of the faster rate it takes to fall. */
function halfBand(count: number, gap: number): Float64Array {
  const k = Math.tan((1 - 2 * gap) * Math.PI / 4) ** 2;
  const root = (1 - k * k) ** 0.25, e = 0.5 * (1 - root) / (1 + root);
  const q = e * (1 + e ** 4 * (2 + e ** 4 * (15 + 150 * e ** 4))), order = 2 * count + 1;
  return Float64Array.from({ length: count }, (_, index) => {
    const at = (index + 1) * Math.PI / order;
    let top = 0, bottom = 0.5;
    for (let i = 0; i < 8; i++) {
      const sign = i % 2 ? -1 : 1;
      top += sign * q ** (i * (i + 1)) * Math.sin((2 * i + 1) * at);
      bottom -= sign * q ** ((i + 1) ** 2) * Math.cos(2 * (i + 1) * at);
    }
    const w = (top * q ** 0.25 / bottom) ** 2;
    const x = Math.sqrt((1 - w * k) * (1 - w / k)) / (1 + w);
    return (1 - x) / (1 + x);
  });
}
const near = halfBand(8, 0.07), far = halfBand(4, 0.28);

const gain = (db: number) => 10 ** (db / 20);

/** How long a drive takes to come in or go, in seconds. */
const FADES = 0.03;

/** One drive running on one part. */
export class Driven {
  readonly id: string;
  /** How far it has faded in. It starts and ends gently, so its filters have begun to follow the part before you hear them. */
  #faded: number;
  #wanted = 1;
  /** How much further it fades in one sample. */
  readonly #fade: number;
  #push = 0;
  #edge = 0;
  #level = 0;
  #goal: Drive;
  /** The last value under the curve, and the area up to it. */
  #last = 0;
  #under = 0;
  readonly #up = [new Halver(near), new Halver(far)] as const;
  readonly #down = [new Halver(near), new Halver(far)] as const;

  /** A part that's already sounding needs it to fade in. */
  constructor(drive: Drive, rate: number, fades: boolean) {
    this.id = drive.id;
    this.#goal = drive;
    this.#faded = fades ? 0 : 1;
    this.#fade = 1 / (rate * FADES);
    this.#push = gain(drive.push);
    this.#edge = drive.edge;
    this.#level = drive.level;
  }

  set(drive: Drive): void {
    this.#goal = drive;
    this.#wanted = 1;
  }
  /** Fade out. It's done once it's `gone`. */
  leave(): void {
    this.#wanted = 0;
  }
  get leaving(): boolean {
    return this.#wanted === 0;
  }
  get gone(): boolean {
    return this.leaving && this.#faded === 0;
  }

  /** Nothing has gone through for a while, so start from silence. */
  rest(): void {
    this.#last = 0;
    this.#faded = this.#wanted;
    this.#up[0].clear();
    this.#up[1].clear();
    this.#down[0].clear();
    this.#down[1].clear();
  }

  /** Drive a strip of samples in place. `glide` is how far settings move towards their goal in that time. */
  run(strip: Float32Array, count: number, glide: number): void {
    const { push, edge, level } = this.#goal;
    let pushed = this.#push, loud = this.#level;
    const harder = (gain(push) - pushed) * glide / count, louder = (level - loud) * glide / count;
    const away = edge - this.#edge, sharper = Math.abs(away) < 1e-6 ? 0 : away * glide / count;
    if (!sharper) this.#edge = edge;
    this.#under = area(this.#last, this.#edge);
    const [up, upper] = this.#up, [down, downer] = this.#down;
    for (let n = 0; n < count; n++) {
      const dry = strip[n]!;
      if (sharper) {
        this.#edge += sharper;
        this.#under = area(this.#last, this.#edge);
      }
      const early = up.double(dry * pushed), late = up.second;
      const one = this.#flat(upper.double(early)), two = this.#flat(upper.second);
      const first = downer.halve(one, two);
      const three = this.#flat(upper.double(late)), four = this.#flat(upper.second);
      const wet = down.halve(first, downer.halve(three, four)) * loud;
      if (this.#faded !== this.#wanted) {
        this.#faded = clamp(this.#faded + (this.#wanted ? this.#fade : -this.#fade), 0, 1);
      }
      const share = this.#faded * this.#faded * (3 - 2 * this.#faded);
      strip[n] = dry + (wet - dry) * share;
      pushed += harder;
      loud += louder;
    }
    this.#push = pushed;
    this.#level = loud;
  }

  /** How high the curve is on average between the last value and this one. */
  #flat(value: number): number {
    const now = area(value, this.#edge), step = value - this.#last;
    const out = Math.abs(step) < 1e-5
      ? flatten((value + this.#last) / 2, this.#edge)
      : (now - this.#under) / step;
    this.#last = value;
    this.#under = now;
    return out;
  }
}

/** How long a drive takes to fall quiet after its part has, in samples. */
export const SETTLES = 4 * BLOCK;
