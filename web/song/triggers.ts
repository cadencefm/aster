// What sets off what, from the core outwards. The song sets off a section, the
// section what it plays, and that sets off its sound, once for every note. The
// song is already written, so each of them leaves early enough for the last one
// to land as you hear it.
import {
  get,
  type Id,
  isPlayed,
  type Material,
  once,
  partOn,
  type Section,
  type Song,
  soundOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
} from "./model.ts";
import { byItself, type Playing } from "./playing.ts";
import { cycle, passages, spots, strikes } from "./strikes.ts";
import { heardAt, swingOf } from "./swing.ts";

/** One thing setting off another that it points at. */
export interface Trigger {
  /** Null is the song itself, setting off one of its visits. */
  readonly from: Id | null;
  readonly to: Id;
  readonly visit: number | null;
  /** What's being played, and the section it's for. */
  readonly plays: Id | null;
  readonly section: Id | null;
  /** From 0 as it leaves to 1 as it lands, and a little past that. */
  readonly along: number;
  readonly force: number;
  /** The effects it's asking to be heard through. */
  readonly through: readonly Id[];
}

/** How long it takes to get from one ring to the next, in seconds, however far that is. */
export const HOP = 0.32;
/** How long you can still tell where one landed, in hops. */
export const LANDED = 0.6;
/** The longest way out: to a section, a melody that follows chords, the melody itself and its sound. */
const LONGEST = 4;

/** When something strikes, and how hard. Notes together are one attack. */
const attacks = once((_: Song) => new Map<Id, readonly { at: number; force: number }[]>());
function attacksOf(song: Song, material: Material): readonly { at: number; force: number }[] {
  const known = attacks(song).get(material.id);
  if (known) return known;
  const hardest = new Map<number, number>();
  for (const { at, force } of strikes(song, material.id)) {
    hardest.set(at, Math.max(force, hardest.get(at) ?? 0));
  }
  const made = [...hardest].map(([at, force]) => ({ at, force }));
  attacks(song).set(material.id, made);
  return made;
}

/** How many more things have to be set off after this one before there's a sound. */
const still = (material: Material) => material.kind === "follow" ? 2 : material.kind === "shape" ? 0 : 1;

/** How far through what's playing the music is, how long all of it is, and whether it starts over at the end. */
export interface Round {
  readonly position: number;
  readonly steps: number;
  readonly loop: boolean;
}

/** Everything on its way from one ring to the next right now. */
export function triggers(song: Song, playing: Playing, { position, steps, loop }: Round): Trigger[] {
  const found: Trigger[] = [], hop = HOP * song.tempo * STEPS_PER_BEAT / 60;
  // Near the end of a loop, what's next is the beginning.
  for (const now of loop ? [position, position - steps] : [position]) {
    const add = (each: Omit<Trigger, "along">, heard: number, left: number) => {
      const along = (now - heard) / hop + left + 1;
      if (along >= 0 && along <= 1 + LANDED) found.push({ ...each, along });
    };
    const soon = now + LONGEST * hop, before = now - LANDED * hop;
    /** Every time round that's close enough to matter. */
    const rounds = (start: number, end: number, turn: number, each: (at: number) => void) => {
      const first = Math.max(0, Math.floor((before - start) / turn));
      for (let at = start + first * turn; at < end && at <= soon; at += turn) each(at);
    };
    const play = (
      material: Material,
      start: number,
      end: number,
      through: readonly Id[],
      section: Id | null,
    ) => {
      const { id } = material,
        base = { visit: null, plays: id, section, through },
        turn = cycle(song, material);
      if (section !== null) {
        rounds(
          start,
          end,
          turn,
          (at) => add({ ...base, from: section, to: id, force: 1 }, at, still(material)),
        );
      }
      if (!isPlayed(material)) return;
      if (material.kind === "follow") {
        const { phrase, chords } = material;
        rounds(
          start,
          end,
          cycle(song, get(song, phrase, "phrase")),
          (at) => add({ ...base, from: id, to: phrase, force: 1 }, at, 1),
        );
        // The chords only say what they are, so nothing goes on from there.
        rounds(
          start,
          end,
          cycle(song, get(song, chords, "chords")),
          (at) => add({ ...base, from: id, to: chords, force: 1, through: [] }, at, 1),
        );
      }
      const from = material.kind === "follow" ? material.phrase : id;
      const to = soundOf(song, material), swing = swingOf(song, material);
      rounds(start, end, turn, (round) => {
        for (const { at, force } of attacksOf(song, material)) {
          if (round + at < end) add({ ...base, from, to, force }, heardAt(round + at, swing), 0);
        }
      });
    };
    const inside = (section: Section, start: number, visit?: Song["visits"][number]) => {
      let left = 0;
      for (const written of section.parts) {
        const part = partOn(written, visit);
        if (part.silent) continue;
        for (const { from, to, plays } of passages(song, section, part)) {
          if (!plays) continue;
          play(plays, start + from, start + to, part.through, section.id);
          left = Math.max(left, 1 + still(plays));
        }
      }
      return left;
    };
    const { song: whole, section, materials } = byItself(song, playing);
    if (section) inside(section, 0);
    for (const { material, through } of materials) play(material, 0, steps, through, null);
    if (section || materials.length || !whole) continue;
    for (const { index, start, section } of spots(song)) {
      if (start > soon || start + section.bars * STEPS_PER_BAR < before) continue;
      const left = inside(section, start, song.visits[index]);
      add(
        { from: null, to: section.id, visit: index, plays: null, section: null, force: 1, through: [] },
        start,
        left,
      );
    }
  }
  return found;
}
