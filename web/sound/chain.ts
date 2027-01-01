// What a sound goes through, one effect after another. Effects come in and go
// gently, so you can put one on or take it off while you listen.
import type { Effect, Id } from "../song/model.ts";
import { Compressed } from "./compressor.ts";
import { Driven } from "./drive.ts";
import { Repeats, Walls } from "./space.ts";
import { BLOCK } from "./voice.ts";

/** Whether every number is one a speaker could play. One that isn't stays in whatever it goes through, and spreads. */
export function sane(strip: Float32Array, count: number, from = 0): boolean {
  let sum = 0;
  for (let n = from; n < from + count; n++) sum += strip[n]!;
  return Number.isFinite(sum);
}

/** One side for a part, which hasn't been put anywhere yet, and two for a strip. */
export type Sides = readonly Float32Array[];

/** What effects can go by, besides what goes through them. */
export interface Around {
  readonly rate: number;
  /** Samples in a step of the music. */
  readonly step: number;
  /** How far shapes have moved everything they move from where it rests. */
  readonly lifts: ReadonlyMap<string, number>;
  /** What a sound is playing right now, before anything else is done to it. */
  hear(sound: Id): Sides | null;
  /** Say how loud what a compressor goes by is, and how far it's holding things down, in dB. */
  press(compressor: Id, loud: number, held: number): void;
}

/** An effect at work. It changes what it's given in place. */
export interface Running {
  run(sides: Sides, count: number, glide: number, around: Around): void;
  /** Nothing is going through. For effects that go by something else, that could still be playing. */
  wait?(count: number, around: Around): void;
  /** Nothing has gone through for as long as its tail lasts. */
  rest(): void;
  /** How long it goes on after what went in, in samples. */
  tail(around: Around): number;
}

/** How long an effect takes to come in or go, in seconds. */
const FADES = 0.03;

function start(effect: Effect, sides: number, rate: number): Running & { set(effect: Effect): void } {
  switch (effect.kind) {
    case "drive":
      return new Driven(effect, sides);
    case "compressor":
      return new Compressed(effect, rate);
    case "room":
      return new Walls(effect, rate);
    case "echo":
      return new Repeats(effect, rate);
  }
}

class Link {
  effect: Effect;
  readonly running: ReturnType<typeof start>;
  /** How far it has faded in, and whether it's coming or going. */
  faded: number;
  wanted = 1;
  constructor(effect: Effect, sides: number, rate: number, fades: boolean) {
    this.effect = effect;
    this.running = start(effect, sides, rate);
    this.faded = fades ? 0 : 1;
  }
  get gone(): boolean {
    return this.wanted === 0 && this.faded === 0;
  }
}

/** What went into a link, for while it fades. Only one is ever at work. */
const dry: Sides = [new Float32Array(BLOCK), new Float32Array(BLOCK)];

export class Chain {
  readonly #sides: number;
  readonly #rate: number;
  #links: Link[] = [];

  constructor(sides: 1 | 2, rate: number) {
    this.#sides = sides;
    this.#rate = rate;
  }

  /**
   * What stays keeps running. The rest fade in or out, and so do all of them when
   * their order changes. When it's `quiet` there's nothing to fade.
   */
  through(wanted: readonly Effect[], quiet: boolean): void {
    const before = this.#links.filter((each) => !each.gone && (!quiet || each.wanted));
    const staying = before.filter((each) =>
      each.wanted && wanted.some((effect) => same(effect, each.effect))
    );
    const order = wanted.filter((effect) => staying.some((each) => same(effect, each.effect)));
    const inOrder = order.every((effect, i) => same(effect, staying[i]!.effect));
    const next = wanted.map((effect) => {
      const already = inOrder ? staying.find((each) => same(effect, each.effect)) : undefined;
      if (!already) return new Link(effect, this.#sides, this.#rate, !quiet);
      already.effect = effect;
      already.running.set(effect);
      return already;
    });
    before.forEach((each, i) => {
      if (next.includes(each)) return;
      each.wanted = 0;
      if (!quiet) next.splice(i, 0, each);
    });
    this.#links = next;
  }

  /** Take some sound through everything. If a number goes bad on the way, that costs this moment and the tails. */
  run(sides: Sides, count: number, glide: number, around: Around): void {
    for (let i = 0; i < this.#links.length; i++) {
      const link = this.#links[i]!;
      if (link.gone) continue;
      const fading = link.faded !== link.wanted;
      if (fading) { for (let side = 0; side < sides.length; side++) dry[side]!.set(sides[side]!); }
      link.running.run(sides, count, glide, around);
      if (fading) this.#fade(link, sides, count);
    }
    if (sides.every((side) => sane(side, count))) return;
    for (const side of sides) side.fill(0, 0, count);
    this.clear();
  }

  /** It starts and ends gently, so an effect has begun to follow the sound before you hear it. */
  #fade(link: Link, sides: Sides, count: number): void {
    const step = (link.wanted ? 1 : -1) / (this.#rate * FADES);
    let faded = link.faded;
    for (let n = 0; n < count; n++) {
      faded = Math.min(1, Math.max(0, faded + step));
      const share = faded * faded * (3 - 2 * faded);
      for (let side = 0; side < sides.length; side++) {
        const before = dry[side]![n]!;
        sides[side]![n] = before + (sides[side]![n]! - before) * share;
      }
    }
    link.faded = faded;
  }

  wait(count: number, around: Around): void {
    for (let i = 0; i < this.#links.length; i++) this.#links[i]!.running.wait?.(count, around);
  }

  /** Forget everything that has gone through, tails and all. */
  clear(): void {
    this.#links = this.#links.filter((each) => each.wanted)
      .map(({ effect }) => new Link(effect, this.#sides, this.#rate, false));
  }

  rest(): void {
    for (let i = 0; i < this.#links.length; i++) {
      this.#links[i]!.running.rest();
      this.#links[i]!.faded = this.#links[i]!.wanted;
    }
  }

  /** How long all of it goes on after what went in, in samples. */
  tail(around: Around): number {
    let long = 0;
    for (let i = 0; i < this.#links.length; i++) long += this.#links[i]!.running.tail(around);
    return long;
  }
}

/** Whether one is the other after a change, and not something else in its place. */
function same(a: Effect, b: Effect): boolean {
  if (a.kind === "compressor" && b.kind === "compressor" && a.by !== b.by) return false;
  // Another song can use the same id for something else.
  return a.id === b.id && a.kind === b.kind;
}
