// How loud everything is, falling away smoothly so your eye can follow it.
import type { Id } from "../song/model.ts";
import type { Loud, Pressed } from "./look.ts";

/** How many places round the main remember how loud it was. */
const PLACES = 720;
const GONE = 1e-4;

export class Loudness {
  readonly strips = new Map<Id, Loud>();
  readonly presses = new Map<Id, Pressed>();
  heard = new Float32Array(PLACES);
  /** Whether anything is still falling away. */
  moving = false;
  #steps = 0;
  #place = -1;

  /** Another song hasn't been heard yet. */
  forget(): void {
    this.heard = new Float32Array(PLACES);
    this.#place = -1;
  }

  /** Take what the engine has said since last time. */
  hear(now: Map<Id, Loud>, pressed: Map<Id, Pressed>, seconds: number): void {
    const fall = Math.exp(-seconds * 9);
    this.moving = false;
    for (const id of new Set([...this.strips.keys(), ...now.keys()])) {
      const { left, right } = this.strips.get(id) ?? { left: 0, right: 0 }, next = now.get(id);
      const loud = {
        left: Math.max(left * fall, next?.left ?? 0),
        right: Math.max(right * fall, next?.right ?? 0),
      };
      if (loud.left < GONE && loud.right < GONE) this.strips.delete(id);
      else {
        this.strips.set(id, loud);
        this.moving = true;
      }
    }
    now.clear();
    for (const id of new Set([...this.presses.keys(), ...pressed.keys()])) {
      const { loud, held } = this.presses.get(id) ?? { loud: 0, held: 0 }, next = pressed.get(id);
      const press = {
        loud: Math.max(loud * fall, next?.loud ?? 0),
        held: Math.max(held * fall * fall, next?.held ?? 0),
      };
      if (press.loud < GONE && press.held < GONE) this.presses.delete(id);
      else {
        this.presses.set(id, press);
        this.moving = true;
      }
    }
    pressed.clear();
  }

  /** Remember how loud the song is here. What was there from last time goes as soon as it's passed. */
  mark(turn: number, steps: number, loud: number): void {
    if (steps !== this.#steps) this.forget();
    this.#steps = steps;
    const place = Math.floor(turn * PLACES) % PLACES;
    const gone = (place - this.#place + PLACES) % PLACES;
    // A frame can go past several places. Further than that and it's a jump.
    const from = this.#place < 0 || gone > PLACES / 20 ? place : this.#place;
    for (let i = from;; i = (i + 1) % PLACES) {
      this.heard[i] = i === this.#place ? Math.max(this.heard[i]!, loud) : loud;
      if (i === place) break;
    }
    this.#place = place;
  }
}
