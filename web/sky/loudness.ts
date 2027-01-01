// How loud everything is, falling away smoothly so your eye can follow it.
import { find, type Id, type Song } from "../song/model.ts";
import type { Heard, Loud, Pressed } from "../sound/messages.ts";

/** How many places round the main remember how loud it was. */
const PLACES = 720;
const GONE = 1e-4;

const silent: Loud = { left: 0, right: 0 }, resting: Pressed = { loud: 0, held: 0 };

export class Loudness {
  readonly strips = new Map<Id, Loud>();
  readonly presses = new Map<Id, Pressed>();
  /** All of it, as it comes out. */
  main = silent;
  /** Whether it has been more than a speaker can play. It says so until you've seen it. */
  over = false;
  /** How loud all of it was round the song, the last time it came by. */
  round = new Float32Array(PLACES);
  /** Whether anything is still falling away. */
  moving = false;
  #steps = 0;
  #place = -1;

  /** Another song hasn't been heard yet. */
  forget(): void {
    this.round = new Float32Array(PLACES);
    this.#place = -1;
  }

  /**
   * Take what has been heard since last time. Only what's in the song has any light. What's gone can still be
   * ringing out, and something new can have the same id.
   */
  hear({ main, strips, presses }: Heard, seconds: number, song: Song): void {
    const fall = Math.exp(-seconds * 7), there = (id: Id) => find(song, id) !== undefined;
    const falling = (before: Loud, now: Loud): Loud => ({
      left: Math.max(before.left * fall, now.left),
      right: Math.max(before.right * fall, now.right),
    });
    this.main = falling(this.main, main);
    this.over ||= main.left > 1 || main.right > 1;
    this.moving = this.main.left > GONE || this.main.right > GONE;
    for (const id of new Set([...this.strips.keys(), ...strips.keys()])) {
      const loud = falling(this.strips.get(id) ?? silent, strips.get(id) ?? silent);
      this.#keep(this.strips, id, loud, there(id) && (loud.left > GONE || loud.right > GONE));
    }
    for (const id of new Set([...this.presses.keys(), ...presses.keys()])) {
      const before = this.presses.get(id) ?? resting, now = presses.get(id) ?? resting;
      const press = {
        loud: Math.max(before.loud * fall, now.loud),
        held: Math.max(before.held * fall * fall, now.held),
      };
      this.#keep(this.presses, id, press, there(id) && (press.loud > GONE || press.held > GONE));
    }
  }

  #keep<T>(all: Map<Id, T>, id: Id, now: T, there: boolean): void {
    if (there) all.set(id, now);
    else all.delete(id);
    this.moving ||= there;
  }

  /** Remember how loud the song is here. What was there from last time goes as soon as it's passed. */
  mark(turn: number, steps: number, { left, right }: Loud): void {
    if (steps !== this.#steps) this.forget();
    this.#steps = steps;
    const place = Math.floor(turn * PLACES) % PLACES, loud = Math.max(left, right);
    const gone = (place - this.#place + PLACES) % PLACES;
    // A frame can go past several places. Further than that and it's a jump.
    const from = this.#place < 0 || gone > PLACES / 20 ? place : this.#place;
    for (let i = from;; i = (i + 1) % PLACES) {
      this.round[i] = i === this.#place ? Math.max(this.round[i]!, loud) : loud;
      if (i === place) break;
    }
    this.#place = place;
  }
}
