// Turns things down when something gets loud: whatever goes through it, or another
// sound it makes room for, like a kick. How far is one curve, so the ring shows
// exactly what you hear.
import { clamp, type Compressor, limits } from "../song/model.ts";
import { type Around, type Running, Setting, type Sides } from "./block.ts";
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
export class Compressed implements Running<Compressor> {
  readonly #rate: number;
  #how: Compressor;
  /** Its curve, wherever shapes have moved the start of it to. */
  readonly #curve = { over: 0, ratio: 1 };
  #attack = 0;
  #release = 0;
  /** How far down it's holding things, in dB. */
  #held = 0;
  /** What makes up for it. */
  readonly #gain = new Setting();

  constructor(how: Compressor, rate: number) {
    this.#rate = rate;
    this.#how = how;
    this.set(how);
  }

  set(how: Compressor): void {
    this.#how = how;
    this.#attack = Math.exp(-1 / (this.#rate * how.attack));
    this.#release = Math.exp(-1 / (this.#rate * how.release));
    this.#gain.set(fromDb(how.gain));
  }

  run(sides: Sides, count: number, glide: number, around: Around): void {
    const { by } = this.#how;
    this.#gain.aim(glide, count);
    this.#follow(by === undefined ? sides : around.hear(by), sides, count, around);
  }

  /** It goes on letting go, and what it goes by could still be playing. */
  wait(count: number, around: Around): void {
    const { by } = this.#how;
    this.#gain.land();
    this.#follow(by === undefined ? null : around.hear(by), null, count, around);
  }

  #follow(heard: Sides | null, sides: Sides | null, count: number, around: Around): void {
    if (!heard && !sides && this.#held === 0) return;
    const how = this.#how, curve = this.#curve, gain = this.#gain;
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
      gain.now += gain.step;
      const share = Math.exp(-held / DB) * gain.now;
      for (let i = 0; i < sides.length; i++) sides[i]![n]! *= share;
    }
    this.#held = held < NOTHING ? 0 : held;
    around.press(how.id, loudest, most);
  }

  clear(): void {
    this.#held = 0;
    this.#gain.land();
  }
  tail(): number {
    return 0;
  }
}
