// Pushes a part up against a ceiling, which flattens whatever won't fit. That adds
// new harmonics, and some would fold back down as notes nobody played. So it runs
// four times as fast as the sound around it, and works from the area under its
// curve instead of single points on it.
import { clamp, type Drive, limits } from "../song/model.ts";
import { faded } from "../song/fader.ts";
import { dialOf } from "../song/shape.ts";
import type { Around } from "./chain.ts";
import { BLOCK } from "./voice.ts";
import { fromDb } from "../song/decibels.ts";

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

/** One side of a drive. Each side has filters of its own, and remembers where it was. */
class Side {
  /** The last value under the curve, and the area up to it. */
  #last = 0;
  #under = 0;
  readonly #up = [new Halver(near), new Halver(far)] as const;
  readonly #down = [new Halver(near), new Halver(far)] as const;

  clear(): void {
    this.#last = 0;
    this.#up[0].clear();
    this.#up[1].clear();
    this.#down[0].clear();
    this.#down[1].clear();
  }

  /** Settings go from one value to another over the strip. */
  run(strip: Float32Array, count: number, push: Slide, edge: Slide, level: Slide): void {
    const [up, upper] = this.#up, [down, downer] = this.#down;
    const harder = (push.to - push.from) / count, louder = (level.to - level.from) / count;
    const sharper = (edge.to - edge.from) / count;
    let pushed = push.from, loud = level.from, now = edge.from;
    this.#under = area(this.#last, now);
    for (let n = 0; n < count; n++) {
      if (sharper) {
        now += sharper;
        this.#under = area(this.#last, now);
      }
      const early = up.double(strip[n]! * pushed), late = up.second;
      const one = this.#flat(upper.double(early), now), two = this.#flat(upper.second, now);
      const first = downer.halve(one, two);
      const three = this.#flat(upper.double(late), now), four = this.#flat(upper.second, now);
      strip[n] = down.halve(first, downer.halve(three, four)) * loud;
      pushed += harder;
      loud += louder;
    }
  }

  /** How high the curve is on average between the last value and this one. */
  #flat(value: number, edge: number): number {
    const now = area(value, edge), step = value - this.#last;
    const out = Math.abs(step) < 1e-5 ? flatten((value + this.#last) / 2, edge) : (now - this.#under) / step;
    this.#last = value;
    this.#under = now;
    return out;
  }
}

/** A setting on its way from one value to another. */
interface Slide {
  from: number;
  to: number;
}
function begin(value: number): Slide {
  return { from: value, to: value };
}
function slide(setting: Slide, goal: number, glide: number): void {
  setting.from = setting.to;
  const away = goal - setting.from;
  setting.to = Math.abs(away) < 1e-6 ? goal : setting.from + away * glide;
}

/** One drive running on one part or one strip. */
export class Driven {
  #goal: Drive;
  /** What shapes that move its level move. */
  readonly #dial: string;
  readonly #sides: Side[];
  readonly #push: Slide;
  readonly #edge: Slide;
  readonly #level: Slide;

  constructor(drive: Drive, sides: number) {
    this.#goal = drive;
    this.#dial = dialOf({ of: drive.id, dial: "level" });
    this.#sides = Array.from({ length: sides }, () => new Side());
    this.#push = begin(fromDb(drive.push));
    this.#edge = begin(drive.edge);
    this.#level = begin(drive.level);
  }

  set(drive: Drive): void {
    this.#goal = drive;
  }
  rest(): void {
    for (const side of this.#sides) side.clear();
  }
  /** Long enough for its filters to fall quiet. */
  tail(): number {
    return 4 * BLOCK;
  }

  /** `glide` is how far settings move towards their goal in this time. */
  run(sides: readonly Float32Array[], count: number, glide: number, { lifts }: Pick<Around, "lifts">): void {
    const { id, push, level } = this.#goal;
    slide(this.#push, fromDb(clamp(push + (lifts.get(id) ?? 0), ...limits.push)), glide);
    slide(this.#edge, this.#goal.edge, glide);
    slide(this.#level, faded(level, lifts.get(this.#dial) ?? 0), glide);
    for (let i = 0; i < sides.length; i++) {
      this.#sides[i]!.run(sides[i]!, count, this.#push, this.#edge, this.#level);
    }
  }
}
