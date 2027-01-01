// Swing: every second step comes late. Notes are written on even steps, and only
// bend when they're heard or drawn, so changing the swing never moves what you wrote.
import { clamp, get, type Id, limits, type Material, type Song } from "./model.ts";
import { put } from "./things.ts";

/** How late every second step is, as a share of a step. At a third, two steps make a triplet's long and short. */
export function swingOf(song: Song, material: Material): number {
  const written = material.kind === "follow" ? get(song, material.phrase, "phrase") : material;
  // A shape is a line and not steps, so it goes round evenly.
  if (written.kind === "shape") return 0;
  return written.kind === "chords" ? song.swing : written.swing ?? song.swing;
}

/** Give a melody or beat its own swing. One that's the same as the song's goes along with the song. */
export function setSwing(song: Song, id: Id, to: number): Song {
  const thing = get(song, id), swing = clamp(to, ...limits.swing);
  if (thing.kind !== "phrase" && thing.kind !== "beat") return song;
  const { swing: _, ...rest } = thing;
  return put(song, swing === song.swing ? rest : { ...rest, swing });
}

/** When you hear a step that's written here. */
export function heardAt(step: number, swing: number): number {
  const pair = 2 * Math.floor(step / 2), into = step - pair;
  return pair + (into < 1 ? into * (1 + swing) : 1 + swing + (into - 1) * (1 - swing));
}

/** Which written step you're hearing. */
export function writtenAt(heard: number, swing: number): number {
  const pair = 2 * Math.floor(heard / 2), into = heard - pair, late = 1 + swing;
  return pair + (into < late ? into / late : 1 + (into - late) / (1 - swing));
}
