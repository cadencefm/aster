// What you can turn on a sound, an effect or a strip, and how far each goes. Whoever asks for a change, it
// stays within these, and a file with anything past them isn't opened. So you can't make a song here that
// couldn't be opened again. Whatever else has a limit is kept to it by what changes it.
import { clamp, get, type Id, type Kind, limits, type Song, type Thing } from "./model.ts";
import { put } from "./things.ts";
import { entriesOf } from "./records.ts";

type Range = readonly [low: number, high: number];
/** What a thing has that's a number. Each of those has to be in `turns`, or this won't compile. */
type Turned<T> = { [Name in keyof T]-?: NonNullable<T[Name]> extends number ? Name : never }[keyof T];
type Every<K extends Kind> = {
  readonly [Each in K]: Readonly<Record<Turned<Extract<Thing, { kind: Each }>>, Range>>;
};

const unit: Range = [0, 1];
export const turns = {
  wave: { ratio: limits.ratio, cents: limits.cents },
  envelope: { rise: limits.seconds, fall: limits.seconds, hold: unit, tail: limits.seconds },
  filter: { cutoff: limits.cutoff, peak: unit, track: unit, touch: limits.touch },
  drive: { push: limits.push, edge: unit, level: unit },
  room: { seconds: limits.room },
  echo: { steps: limits.echo, again: limits.again },
  compressor: {
    over: limits.over,
    ratio: limits.squeeze,
    attack: limits.attack,
    release: limits.release,
    gain: limits.gain,
  },
  strip: { level: limits.level, side: [-1, 1] },
} satisfies Every<"wave" | "envelope" | "filter" | "drive" | "room" | "echo" | "compressor" | "strip">;
type Turns = typeof turns;
export type Turnable = keyof Turns;
export type Turn<K extends Turnable> = Partial<Record<keyof Turns[K] & string, number>>;

/** Each of these, no further than it goes. */
const within = (to: Readonly<Partial<Record<string, number>>>, goes: Readonly<Record<string, Range>>) =>
  Object.fromEntries(
    entriesOf<string, number>(to).map(([name, value]) => [name, clamp(value, ...goes[name]!)]),
  );

/** Turn some of what a thing has. */
export const changeSettings = <K extends Turnable>(song: Song, id: Id, kind: K, to: Turn<K>): Song =>
  put(song, { ...get(song, id, kind), ...within(to, turns[kind]) });

/** Turn how far an envelope bends a wave or opens a filter, or how far another wave shakes one. */
export function changeMove(song: Song, id: Id, move: "bend" | "shake" | "sweep", to: number): Song {
  const thing = get(song, id), goes: Range = limits[move], far = clamp(to, ...goes);
  if (thing.kind === "filter") {
    return move === "sweep" && thing.sweep
      ? put(song, { ...thing, sweep: { ...thing.sweep, octaves: far } })
      : song;
  }
  if (thing.kind !== "wave") return song;
  if (move === "bend" && thing.bend) return put(song, { ...thing, bend: { ...thing.bend, semitones: far } });
  if (move === "shake" && thing.shake) return put(song, { ...thing, shake: { ...thing.shake, depth: far } });
  return song;
}

/** What you can turn on the song itself. */
const whole = { tempo: limits.tempo, swing: limits.swing, level: limits.level };

export const changeSong = (song: Song, to: Partial<Record<keyof typeof whole, number>>): Song => ({
  ...song,
  ...within(to, whole),
});
