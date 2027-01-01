// What the engine hands round: sound, a block at a time, and the settings that
// change it. Nothing here should allocate once the music is going.
import type { Effect, Id } from "../song/model.ts";
import type { Lifts } from "../song/shape.ts";

/** The most samples anything works on at once. */
export const BLOCK = 128;

/** One side for a part, which hasn't been put anywhere yet, and two for a strip. */
export type Sides = readonly Float32Array[];

/** Whether every number is one a speaker could play. One that isn't stays in whatever it goes through, and spreads. */
export function sane(strip: Float32Array, count: number, from = 0): boolean {
  let sum = 0;
  for (let n = from; n < from + count; n++) sum += strip[n]!;
  return Number.isFinite(sum);
}

/** Closer than this, a setting is where it's going. */
const THERE = 1e-6;

/** A setting on its way to where the song puts it, so it never jumps. */
export class Setting {
  now = 0;
  goal = 0;
  /** How much further it goes each sample. */
  step = 0;
  /** Whether nothing is going through, so nobody would hear it jump. */
  #idle = true;

  /** Given somewhere to begin, it's already being heard, and goes on from there. */
  constructor(from?: number) {
    if (from === undefined) return;
    this.now = from;
    this.#idle = false;
  }

  set(goal: number): void {
    this.goal = goal;
    if (this.#idle) this.now = goal;
  }
  /** Something is going through now, so get closer to the goal over this many samples. */
  aim(glide: number, count: number): void {
    this.#idle = false;
    const away = this.goal - this.now;
    if (Math.abs(away) < THERE) this.now = this.goal;
    this.step = (this.goal - this.now) * glide / count;
  }
  /** Nothing is going through, so be there already. Until something does, so is wherever it's put next. */
  land(): void {
    this.#idle = true;
    this.now = this.goal;
  }
}

/** What effects can go by, besides what goes through them. */
export interface Around {
  readonly rate: number;
  /** Samples in a step of the music. */
  readonly step: number;
  readonly lifts: Lifts;
  /** What a sound is playing right now, before anything else is done to it. */
  hear(sound: Id): Sides | null;
  /** Say how loud what a compressor goes by is, and how far it's holding things down, in dB. */
  press(compressor: Id, loud: number, held: number): void;
}

/** An effect at work. It changes what it's given in place. */
export interface Running<Kind extends Effect = Effect> {
  set(effect: Kind): void;
  /** `glide` is how far settings move towards their goals in this time. */
  run(sides: Sides, count: number, glide: number, around: Around): void;
  /** Time passes and nothing goes through, not even a tail. */
  wait(count: number, around: Around): void;
  /** Forget everything that has gone through. */
  clear(): void;
  /** How long it goes on after what went in, in samples. */
  tail(around: Around): number;
}
