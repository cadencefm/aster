// Turns things down when something gets loud: whatever goes through it, or another
// sound it makes room for, like a kick.
import { heldBack } from "../song/curves.ts";
import { clamp, type Compressor, limits } from "../song/model.ts";
import { type Around, type Running, Setting, type Sides } from "./block.ts";
import { fromDb, inDb } from "../song/decibels.ts";

/** Less than this is nothing at all, in dB. */
const NOTHING = 1e-6;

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
  /** The most it has done since anyone asked. */
  readonly #most = { loud: 0, held: 0 };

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

  /** Add that to what the same one did elsewhere. */
  tell(most: { loud: number; held: number }): void {
    most.loud = Math.max(most.loud, this.#most.loud);
    most.held = Math.max(most.held, this.#most.held);
    this.#most.loud = this.#most.held = 0;
  }

  #follow(heard: Sides | null, sides: Sides | null, count: number, around: Around): void {
    if (!heard && !sides && this.#held === 0) return;
    const how = this.#how, curve = this.#curve, gain = this.#gain;
    curve.over = clamp(how.over + (around.lifts.get(how.id) ?? 0), ...limits.over);
    curve.ratio = how.ratio;
    let held = this.#held, most = held, loudest = 0;
    for (let n = 0; n < count; n++) {
      let loud = 0;
      if (heard) { for (let i = 0; i < heard.length; i++) loud = Math.max(loud, Math.abs(heard[i]![n]!)); }
      const goal = heldBack(inDb(loud), curve);
      held = goal + (held - goal) * (goal > held ? this.#attack : this.#release);
      if (held > most) most = held;
      if (loud > loudest) loudest = loud;
      if (!sides) continue;
      gain.now += gain.step;
      const share = fromDb(-held) * gain.now;
      for (let i = 0; i < sides.length; i++) sides[i]![n]! *= share;
    }
    this.#held = held < NOTHING ? 0 : held;
    this.#most.loud = Math.max(this.#most.loud, loudest);
    this.#most.held = Math.max(this.#most.held, most);
  }

  clear(): void {
    this.#held = 0;
    this.#gain.land();
  }
  tail(): number {
    return 0;
  }
}
