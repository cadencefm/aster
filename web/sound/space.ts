// The room and the echo that strips send to. Only what they add comes out, so what
// you send is what decides how much of it you hear.
import type { Echo, Room } from "../song/model.ts";
import { AWAY, fromDb, inDb } from "../song/decibels.ts";
import { type Running, Setting } from "./block.ts";

const TINY = 1e-18;

class Line {
  readonly data: Float32Array;
  index = 0;
  constructor(length: number) {
    this.data = new Float32Array(Math.max(1, Math.round(length)));
  }
  get end(): number {
    return this.data[this.index]!;
  }
  clear(): void {
    this.data.fill(0);
  }
  push(value: number): void {
    this.data[this.index] = Math.abs(value) < TINY ? 0 : value;
    if (++this.index === this.data.length) this.index = 0;
  }
}

/** Spreads an attack into many, so the room starts as a wash instead of a rattle. */
class Diffuser {
  readonly #line: Line;
  constructor(length: number) {
    this.#line = new Line(length);
  }
  clear(): void {
    this.#line.clear();
  }
  pass(input: number): number {
    const old = this.#line.end;
    const next = input - 0.62 * old;
    this.#line.push(next);
    return old + 0.62 * next;
  }
}

const milliseconds = [29.7, 37.1, 41.1, 43.7, 53.3, 61.7, 71.3, 79.9];

/** Quieter than anything you'd hear, in dB. */
const GONE = 120;

/** Eight delays feeding each other, losing the top of the sound as they go round. */
export class Walls implements Running<Room> {
  readonly #rate: number;
  readonly #lines: Line[];
  /** How much of each is left every time round. */
  readonly #keeps = milliseconds.map(() => new Setting());
  readonly #dull = new Float64Array(8);
  readonly #a: Diffuser[];
  readonly #b: Diffuser[];
  readonly #soften: number;
  #seconds = 0;

  constructor(room: Room, rate: number) {
    this.#rate = rate;
    this.#lines = milliseconds.map((ms) => new Line(rate * ms / 1000));
    this.#a = [4.7, 11.3].map((ms) => new Diffuser(rate * ms / 1000));
    this.#b = [5.3, 12.7].map((ms) => new Diffuser(rate * ms / 1000));
    this.#soften = 1 - Math.exp(-2 * Math.PI * 5200 / rate);
    this.set(room);
  }

  set({ seconds }: Room): void {
    if (seconds === this.#seconds) return;
    this.#seconds = seconds;
    this.#lines.forEach((line, i) =>
      this.#keeps[i]!.set(fromDb(-AWAY * line.data.length / this.#rate / seconds))
    );
  }

  wait(): void {
    for (const each of this.#keeps) each.land();
  }
  clear(): void {
    for (const line of [...this.#lines, ...this.#a, ...this.#b]) line.clear();
    this.#dull.fill(0);
    this.wait();
  }
  tail(): number {
    return this.#seconds * this.#rate * GONE / 60;
  }

  run([left, right]: readonly Float32Array[], count: number, glide: number): void {
    for (const each of this.#keeps) each.aim(glide, count);
    for (let n = 0; n < count; n++) this.#pass(left!, right!, n);
  }

  #pass(left: Float32Array, right: Float32Array, n: number): void {
    const a = this.#a[1]!.pass(this.#a[0]!.pass(left[n]!));
    const b = this.#b[1]!.pass(this.#b[0]!.pass(right[n]!));
    let sum = 0;
    for (let i = 0; i < 8; i++) {
      const dull = this.#dull[i]! + this.#soften * (this.#lines[i]!.end - this.#dull[i]!);
      this.#dull[i] = Math.abs(dull) < TINY ? 0 : dull;
      sum += this.#dull[i]!;
    }
    const share = sum / 4;
    for (let i = 0; i < 8; i++) {
      const kept = this.#keeps[i]!;
      kept.now += kept.step;
      this.#lines[i]!.push((i % 2 ? b : a) * 0.5 + (this.#dull[i]! - share) * kept.now);
    }
    left[n] = 0.5 * (this.#dull[0]! - this.#dull[2]! + this.#dull[4]! - this.#dull[6]!);
    right[n] = 0.5 * (this.#dull[1]! - this.#dull[3]! + this.#dull[5]! - this.#dull[7]!);
  }
}

/** The longest an echo can be, in seconds. */
const LONGEST = 3;

/** Repeats that cross from side to side, each a little darker than the last. */
export class Repeats implements Running<Echo> {
  readonly #left: Float32Array;
  readonly #right: Float32Array;
  readonly #soften: number;
  readonly #glide: number;
  #heardLeft = 0;
  #heardRight = 0;
  #index = 0;
  /** How far back it listens, in samples. Nothing until something comes in, and then it starts out where it should be. */
  #distance = 0;
  #goal: Echo;
  readonly #again = new Setting();

  constructor(echo: Echo, rate: number) {
    this.#goal = echo;
    this.#again.set(echo.again);
    const longest = Math.ceil(rate * LONGEST);
    this.#left = new Float32Array(longest);
    this.#right = new Float32Array(longest);
    this.#soften = 1 - Math.exp(-2 * Math.PI * 3600 / rate);
    this.#glide = 1 - Math.exp(-1 / (rate * 0.08));
  }

  set(echo: Echo): void {
    this.#goal = echo;
    this.#again.set(echo.again);
  }
  /** It has room for the longest echo there is, so it lets go of what it heard before a longer one can find it. */
  wait(): void {
    if (this.#distance > 0) this.clear();
  }
  clear(): void {
    this.#left.fill(0);
    this.#right.fill(0);
    this.#heardLeft = this.#heardRight = 0;
    this.#again.land();
    this.#distance = 0;
  }
  tail({ step }: { readonly step: number }): number {
    const { again, steps } = this.#goal, times = again > 0 ? -GONE / inDb(again) : 0;
    return (times + 1) * Math.min(this.#left.length, steps * step);
  }

  run(
    [left, right]: readonly Float32Array[],
    count: number,
    glide: number,
    { step }: { readonly step: number },
  ): void {
    const goal = Math.min(this.#left.length - 2, this.#goal.steps * step);
    if (this.#distance === 0) this.#distance = goal;
    this.#again.aim(glide, count);
    for (let n = 0; n < count; n++) {
      this.#again.now += this.#again.step;
      this.#pass(left!, right!, n, goal);
    }
  }

  #pass(left: Float32Array, right: Float32Array, n: number, goal: number): void {
    const size = this.#left.length;
    // Slide between times. A jump would splice two unrelated moments together.
    this.#distance += (goal - this.#distance) * this.#glide;
    let from = this.#index - this.#distance;
    if (from < 0) from += size;
    const whole = from | 0;
    const next = whole + 1 === size ? 0 : whole + 1;
    const part = from - whole;
    const fromLeft = this.#left[whole]! + (this.#left[next]! - this.#left[whole]!) * part;
    const fromRight = this.#right[whole]! + (this.#right[next]! - this.#right[whole]!) * part;
    this.#heardLeft += this.#soften * (fromLeft - this.#heardLeft);
    this.#heardRight += this.#soften * (fromRight - this.#heardRight);
    if (Math.abs(this.#heardLeft) < TINY) this.#heardLeft = 0;
    if (Math.abs(this.#heardRight) < TINY) this.#heardRight = 0;
    // What comes in is heavier on the left, so the repeats have somewhere to cross from.
    this.#left[this.#index] = left[n]! + this.#heardRight * this.#again.now;
    this.#right[this.#index] = right[n]! * 0.4 + this.#heardLeft * this.#again.now;
    if (++this.#index === size) this.#index = 0;
    left[n] = this.#heardLeft;
    right[n] = this.#heardRight;
  }
}
