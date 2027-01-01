// What the page and the audio thread say to each other.
import type { Effect, Id } from "../song/model.ts";
import type { Kits } from "../song/patch.ts";
import type { Plan } from "../song/plan.ts";

/** Notes you play by hand. */
export interface Touch {
  readonly sound: string;
  readonly piece: number;
  readonly pitches: readonly number[];
  readonly force: number;
  readonly seconds: number;
  /** The strip it comes out on, and what it goes through on the way, as it would in a section. */
  readonly out: string;
  readonly through: readonly Effect[];
}

/**
 * What becomes of a note the song no longer has where you are. It's let go and rings out, the way it does at its
 * end. When you're trying one thing after another it's cut, so each makes way for the next.
 */
export type Ending = "ring" | "cut";

/** One thing for the engine to do. */
export type Command =
  | { readonly do: "tune"; readonly kits: Kits }
  | { readonly do: "follow"; readonly plan: Plan; readonly ending: Ending }
  | { readonly do: "loop"; readonly loop: boolean }
  /** Be at a step while nothing plays, so shapes are where you'd see them there. */
  | { readonly do: "move"; readonly to: number }
  | { readonly do: "play"; readonly from: number }
  | { readonly do: "pause" }
  | { readonly do: "touch"; readonly touch: Touch };

/** What the page sends: things to do together, in this order. Or that it has read the last report. */
export type Message = { readonly number: number; readonly commands: readonly Command[] } | "read";

/** How loud everything has been since the last time it was asked. */
export interface Levels {
  readonly left: number;
  readonly right: number;
  readonly strips: readonly Id[];
  /** For each of those, left then right. */
  readonly loud: Float32Array;
  readonly compressors: readonly Id[];
  /** For each of those, how loud what it goes by has been, then how far down it held things, in dB. */
  readonly pressed: Float32Array;
}

export interface Report extends Levels {
  /** The last message it had heard by then, so the page can tell what this is about. */
  readonly heard: number;
  readonly position: number;
  readonly playing: boolean;
  /** When it was there, by the browser's clock for sound. */
  readonly time: number;
}
