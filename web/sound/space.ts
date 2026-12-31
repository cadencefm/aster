// The room and the echo every part can send to.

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
  pass(input: number): number {
    const old = this.#line.end;
    const next = input - 0.62 * old;
    this.#line.push(next);
    return old + 0.62 * next;
  }
}

const milliseconds = [29.7, 37.1, 41.1, 43.7, 53.3, 61.7, 71.3, 79.9];

/** Eight delays feeding each other, losing the top of the sound as they go round. */
export class Room {
  left = 0;
  right = 0;
  readonly #rate: number;
  readonly #lines: Line[];
  readonly #loss = new Float64Array(8);
  readonly #dull = new Float64Array(8);
  readonly #a: Diffuser[];
  readonly #b: Diffuser[];
  readonly #soften: number;
  #seconds = 0;

  constructor(rate: number) {
    this.#rate = rate;
    this.#lines = milliseconds.map((ms) => new Line(rate * ms / 1000));
    this.#a = [4.7, 11.3].map((ms) => new Diffuser(rate * ms / 1000));
    this.#b = [5.3, 12.7].map((ms) => new Diffuser(rate * ms / 1000));
    this.#soften = 1 - Math.exp(-2 * Math.PI * 5200 / rate);
    this.set(2);
  }

  set(seconds: number): void {
    if (seconds === this.#seconds) return;
    this.#seconds = seconds;
    this.#lines.forEach((line, i) => this.#loss[i] = 10 ** (-3 * line.data.length / this.#rate / seconds));
  }

  pass(left: number, right: number): void {
    const a = this.#a[1]!.pass(this.#a[0]!.pass(left));
    const b = this.#b[1]!.pass(this.#b[0]!.pass(right));
    let sum = 0;
    for (let i = 0; i < 8; i++) {
      const dull = this.#dull[i]! + this.#soften * (this.#lines[i]!.end - this.#dull[i]!);
      this.#dull[i] = Math.abs(dull) < TINY ? 0 : dull;
      sum += this.#dull[i]!;
    }
    const share = sum / 4;
    for (let i = 0; i < 8; i++) {
      this.#lines[i]!.push((i % 2 ? b : a) * 0.5 + (this.#dull[i]! - share) * this.#loss[i]!);
    }
    this.left = 0.5 * (this.#dull[0]! - this.#dull[2]! + this.#dull[4]! - this.#dull[6]!);
    this.right = 0.5 * (this.#dull[1]! - this.#dull[3]! + this.#dull[5]! - this.#dull[7]!);
  }
}

/** Repeats that cross from side to side, each a little darker than the last. */
export class Echo {
  left = 0;
  right = 0;
  readonly #left: Float32Array;
  readonly #right: Float32Array;
  readonly #soften: number;
  readonly #glide: number;
  #index = 0;
  #distance = 0;

  constructor(rate: number) {
    const longest = Math.ceil(rate * 3);
    this.#left = new Float32Array(longest);
    this.#right = new Float32Array(longest);
    this.#soften = 1 - Math.exp(-2 * Math.PI * 3600 / rate);
    this.#glide = 1 - Math.exp(-1 / (rate * 0.08));
  }

  pass(left: number, right: number, distance: number): void {
    const size = this.#left.length;
    const goal = Math.min(size - 2, distance);
    if (this.#distance === 0) this.#distance = goal;
    // Slide between times. A jump would splice two unrelated moments together.
    this.#distance += (goal - this.#distance) * this.#glide;
    let from = this.#index - this.#distance;
    if (from < 0) from += size;
    const whole = from | 0;
    const next = whole + 1 === size ? 0 : whole + 1;
    const part = from - whole;
    const heardLeft = this.#left[whole]! + (this.#left[next]! - this.#left[whole]!) * part;
    const heardRight = this.#right[whole]! + (this.#right[next]! - this.#right[whole]!) * part;
    this.left += this.#soften * (heardLeft - this.left);
    this.right += this.#soften * (heardRight - this.right);
    if (Math.abs(this.left) < TINY) this.left = 0;
    if (Math.abs(this.right) < TINY) this.right = 0;
    this.#left[this.#index] = left + this.right * 0.42;
    this.#right[this.#index] = right * 0.4 + this.left * 0.42;
    if (++this.#index === size) this.#index = 0;
  }
}
