// What the page and the audio thread say to each other.
import type { ByHand, Press, Way } from "../song/byhand.ts";
import type { Id } from "../song/model.ts";
import type { Kits } from "../song/patch.ts";
import type { Plan } from "../song/plan.ts";

/**
 * What becomes of a note the song no longer has where you are. It's let go and rings out, the way it does at its
 * end. When you're trying one thing after another it's cut, so each makes way for the next.
 */
export type Ending = "ring" | "cut";

/** One thing for the engine to do. */
export type Command =
  | { readonly do: "tune"; readonly kits: Kits }
  | { readonly do: "follow"; readonly plan: Plan; readonly ending: Ending }
  /** Another song comes next. Its things can have the same ids, and they aren't the same things. */
  | { readonly do: "leave" }
  | { readonly do: "loop"; readonly loop: boolean }
  /** Be at a step while nothing plays, so shapes are where you'd see them there. */
  | { readonly do: "move"; readonly to: number }
  | { readonly do: "play"; readonly from: number }
  | { readonly do: "pause" }
  | { readonly do: "byHand"; readonly notes: ByHand }
  /** Hold a key down, until it says that one has come up. */
  | { readonly do: "press"; readonly key: string; readonly notes: Press }
  | { readonly do: "release"; readonly key: string }
  /** The song has changed, so each key you're holding goes this way now. */
  | { readonly do: "steer"; readonly ways: ReadonlyMap<string, Way> };

/** What an engine that has heard nothing yet needs to know, whether you're listening to it or recording it. */
export const afresh = (
  kits: Kits,
  plan: Plan,
  loop: boolean,
  start: Extract<Command, { do: "play" | "move" }>,
): Command[] => [
  { do: "tune", kits },
  { do: "follow", plan, ending: "ring" },
  { do: "loop", loop },
  start,
];

/** What the page sends: things to do together, in this order. Or that it has read the last report. */
export type Message = { readonly number: number; readonly commands: readonly Command[] } | "read";

/** A note that's sounding: how long ago it began, and how long after that it lets go or did, in seconds. */
export interface Sounding {
  readonly sound: Id;
  readonly age: number;
  readonly held: number;
}

export interface Loud {
  readonly left: number;
  readonly right: number;
}

/** How loud what a compressor goes by is, and how far down it's holding things, in dB. */
export interface Pressed {
  readonly loud: number;
  readonly held: number;
}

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

/** The same, by what each is about. */
export interface Heard {
  /** All of it, as it comes out. */
  readonly main: Loud;
  readonly strips: ReadonlyMap<Id, Loud>;
  readonly presses: ReadonlyMap<Id, Pressed>;
}

export interface Report extends Levels {
  /** The last message it had read by then, so the page can tell what this is about. */
  readonly read: number;
  readonly position: number;
  readonly playing: boolean;
  readonly sounding: readonly Sounding[];
  /** When it was there, by the browser's clock for sound. */
  readonly time: number;
}
