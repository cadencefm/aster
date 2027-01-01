// Everything about a thing that you can turn. Whatever asks for a change, a setting stays within its limits
// here, so you can't make a song that couldn't be opened again.
import {
  clamp,
  type Effect,
  get,
  type Id,
  limits,
  type Making,
  type Song,
  type Strip,
  type Thing,
} from "./model.ts";
import { put } from "./things.ts";

type Settled = Making | Effect | Strip;
/** What these have that isn't a setting. It says what something is, or how it's wired. */
type Fixed = "kind" | "id" | "name" | "hears" | "through" | "sends";

export function changeSettings<K extends Settled["kind"]>(
  song: Song,
  id: Id,
  kind: K,
  to: Partial<Omit<Extract<Settled, { kind: K }>, Fixed>>,
): Song {
  return put(song, within({ ...get(song, id, kind), ...to }));
}

function within(thing: Thing): Thing {
  switch (thing.kind) {
    case "drive":
      return {
        ...thing,
        push: clamp(thing.push, ...limits.push),
        edge: clamp(thing.edge, 0, 1),
        level: clamp(thing.level, 0, 1),
      };
    case "room":
      return { ...thing, seconds: clamp(thing.seconds, ...limits.room) };
    case "echo":
      return {
        ...thing,
        steps: clamp(thing.steps, ...limits.echo),
        again: clamp(thing.again, ...limits.again),
      };
    case "compressor":
      return {
        ...thing,
        over: clamp(thing.over, ...limits.over),
        ratio: clamp(thing.ratio, ...limits.squeeze),
        attack: clamp(thing.attack, ...limits.attack),
        release: clamp(thing.release, ...limits.release),
        gain: clamp(thing.gain, ...limits.gain),
      };
    case "wave":
      return {
        ...thing,
        ratio: clamp(thing.ratio, ...limits.ratio),
        cents: clamp(thing.cents, ...limits.cents),
        ...(thing.bend && {
          bend: { ...thing.bend, semitones: clamp(thing.bend.semitones, ...limits.bend) },
        }),
        ...(thing.shake && { shake: { ...thing.shake, depth: clamp(thing.shake.depth, ...limits.shake) } }),
      };
    case "noise":
      return thing;
    case "envelope":
      return {
        ...thing,
        rise: clamp(thing.rise, ...limits.seconds),
        fall: clamp(thing.fall, ...limits.seconds),
        hold: clamp(thing.hold, 0, 1),
        tail: clamp(thing.tail, ...limits.seconds),
      };
    case "filter":
      return {
        ...thing,
        cutoff: clamp(thing.cutoff, ...limits.cutoff),
        peak: clamp(thing.peak, 0, 1),
        track: clamp(thing.track, 0, 1),
        touch: clamp(thing.touch, ...limits.touch),
        ...(thing.sweep &&
          { sweep: { ...thing.sweep, octaves: clamp(thing.sweep.octaves, ...limits.sweep) } }),
      };
    case "strip":
      return { ...thing, level: clamp(thing.level, ...limits.level), side: clamp(thing.side, -1, 1) };
    default:
      // The rest are changed by what you do to them, and have no settings.
      thing satisfies Exclude<Thing, Settled>;
      return thing;
  }
}
