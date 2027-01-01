// Turns things down when something gets loud: whatever goes through it, or another
// sound it makes room for, like a kick. How far is one curve, so the ring shows
// exactly what you hear.
import { clamp, type Compressor, limits } from "../song/model.ts";
import type { Around, Sides } from "./chain.ts";
import { fromDb } from "../song/decibels.ts";

/** How gradually it starts, in dB either side of where it does. */
const KNEE = 3;
/** Less than this is nothing at all, in dB. */
const NOTHING = 1e-6;
const DB = 20 / Math.LN10;

/** How far things are held down when what it goes by is this loud, both in dB. */
export function heldBack(loud: number, { over, ratio }: Pick<Compressor, "over" | "ratio">): number {
  const past = loud - over, slope = 1 - 1 / ratio;
  if (past <= -KNEE) return 0;
  return past >= KNEE ? slope * past : slope * (past + KNEE) ** 2 / (4 * KNEE);
}

/** How firm it has to be to hold the loudest things this far down. */
export function ratioFor(held: number, over: number): number {
  const most = Math.max(1, -over);
  return 1 / Math.max(0.05, 1 - Math.min(held, most) / most);
}

/** One compressor at work. Both sides of a strip are held down together, so nothing moves to the side. */
export class Compressed {
  readonly #rate: number;
  #how: Compressor;
  /** Its curve, wherever shapes have moved the start of it to. */
  readonly #curve = { over: 0, ratio: 1 };
  #attack = 0;
  #release = 0;
  /** How far down it's holding things, in dB. */
  #held = 0;
  #gain: number;

  constructor(how: Compressor, rate: number) {
    this.#rate = rate;
    this.#how = how;
    this.#gain = fromDb(how.gain);
    this.set(how);
  }

  set(how: Compressor): void {
    this.#how = how;
    this.#attack = Math.exp(-1 / (this.#rate * how.attack));
    this.#release = Math.exp(-1 / (this.#rate * how.release));
  }

  run(sides: Sides, count: number, glide: number, around: Around): void {
    const { by, gain } = this.#how, heard = by === undefined ? sides : around.hear(by);
    const louder = (fromDb(gain) - this.#gain) * glide / count;
    this.#follow(heard, sides, count, louder, around);
  }

  /** Nothing is going through, but what it goes by could still be heard. */
  wait(count: number, around: Around): void {
    const { by } = this.#how;
    if (by !== undefined) this.#follow(around.hear(by), null, count, 0, around);
  }

  #follow(heard: Sides | null, sides: Sides | null, count: number, louder: number, around: Around): void {
    if (!heard && !sides && this.#held === 0) return;
    const how = this.#how, curve = this.#curve;
    curve.over = clamp(how.over + (around.lifts.get(how.id) ?? 0), ...limits.over);
    curve.ratio = how.ratio;
    const least = fromDb(curve.over - KNEE);
    let held = this.#held, most = held, loudest = 0;
    for (let n = 0; n < count; n++) {
      let loud = 0;
      if (heard) { for (let i = 0; i < heard.length; i++) loud = Math.max(loud, Math.abs(heard[i]![n]!)); }
      const goal = loud > least ? heldBack(Math.log(loud) * DB, curve) : 0;
      held = goal + (held - goal) * (goal > held ? this.#attack : this.#release);
      if (held > most) most = held;
      if (loud > loudest) loudest = loud;
      if (!sides) continue;
      this.#gain += louder;
      const share = Math.exp(-held / DB) * this.#gain;
      for (let i = 0; i < sides.length; i++) sides[i]![n]! *= share;
    }
    this.#held = held < NOTHING ? 0 : held;
    around.press(how.id, loudest, most);
  }

  rest(): void {
    if (this.#how.by === undefined) this.#held = 0;
    this.#gain = fromDb(this.#how.gain);
  }
  tail(): number {
    return 0;
  }
}
