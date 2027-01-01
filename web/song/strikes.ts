// What notes a thing has and when they strike, whoever is playing it. The rings, the meters
// and the sound engine all read the same strikes.
import {
  type Beat,
  type Chords,
  find,
  type Follow,
  get,
  type Id,
  isMaterial,
  type Material,
  once,
  type Part,
  type Phrase,
  type Section,
  type Song,
  STEPS_PER_BAR,
  type Thing,
} from "./model.ts";
import { chordTones, pitch, through } from "./pitch.ts";

/** One attack. `note` finds it again in the thing that wrote it. */
export interface Strike {
  readonly at: number;
  readonly length: number;
  readonly degree: number;
  /** Half steps above its degree, for a note outside the key. */
  readonly alter: number;
  readonly pitch: number;
  readonly force: number;
  readonly piece: number;
  readonly note: number;
}

export function gcd(a: number, b: number): number {
  return b ? gcd(b, a % b) : a;
}

export function chordSteps(chords: Chords): number {
  return chords.chords.reduce((sum, chord) => sum + chord.steps, 0);
}

/** Steps before a thing repeats itself. */
export function cycle(song: Song, thing: Thing): number {
  switch (thing.kind) {
    case "phrase":
    case "beat":
    case "shape":
      return thing.steps;
    case "chords":
      return chordSteps(thing);
    case "follow": {
      const tune = get(song, thing.phrase, "phrase").steps;
      const harmony = chordSteps(get(song, thing.chords, "chords"));
      return (tune * harmony) / gcd(tune, harmony);
    }
    case "section":
      return thing.bars * STEPS_PER_BAR;
    default:
      // A sound has no length of its own.
      return STEPS_PER_BAR;
  }
}

export function chordAt(chords: Chords, step: number): { index: number; start: number } {
  let start = 0;
  for (let index = 0; index < chords.chords.length; index++) {
    const end = start + chords.chords[index]!.steps;
    if (step < end) return { index, start };
    start = end;
  }
  return { index: 0, start: 0 };
}

function phraseStrikes(song: Song, phrase: Phrase): Strike[] {
  return phrase.notes.map((note, index) => ({
    at: note.at,
    length: note.length,
    degree: note.degree,
    alter: note.alter ?? 0,
    pitch: pitch(song, note.degree, phrase.octave) + (note.alter ?? 0),
    force: note.force,
    piece: 0,
    note: index,
  }));
}

function followStrikes(song: Song, follow: Follow): Strike[] {
  const phrase = get(song, follow.phrase, "phrase");
  const chords = get(song, follow.chords, "chords");
  const total = cycle(song, follow);
  const strikes: Strike[] = [];
  for (let start = 0; start < total; start += phrase.steps) {
    phrase.notes.forEach((note, index) => {
      const at = start + note.at;
      const chord = chords.chords[chordAt(chords, at % chordSteps(chords)).index]!;
      const degree = through(follow.how, note.degree, chord);
      strikes.push({
        at,
        length: note.length,
        degree,
        alter: note.alter ?? 0,
        pitch: pitch(song, degree, phrase.octave) + (note.alter ?? 0),
        force: note.force,
        piece: 0,
        note: index,
      });
    });
  }
  return strikes;
}

function chordStrikes(song: Song, chords: Chords): Strike[] {
  let at = 0;
  return chords.chords.flatMap((chord, index) => {
    const start = at;
    at += chord.steps;
    return chordTones(chord).map((degree) => ({
      at: start,
      length: chord.steps,
      degree,
      alter: 0,
      pitch: pitch(song, degree, chords.octave),
      force: 0.66,
      piece: 0,
      note: index,
    }));
  });
}

export const byTime = (a: { at: number }, b: { at: number }) => a.at - b.at;

const known = once((_: Song) => new Map<Id, readonly Strike[]>());

/** A beat can come from a bigger kit. It keeps the hits this one has no drum for, and nothing plays them. */
function beatStrikes(song: Song, { sound, hits }: Beat): Strike[] {
  const drums = get(song, sound, "kit").sounds.length;
  return hits.flatMap(({ at, force, piece }, note) =>
    piece < drums ? [{ at, length: 1, degree: 0, alter: 0, pitch: 60, force, piece, note }] : []
  );
}

/**
 * One turn of a material, in time order. A shape never strikes. It takes an id because the same material in
 * the song before a change has other notes.
 */
export function strikes(song: Song, id: Id): readonly Strike[] {
  let made = known(song).get(id);
  if (!made) {
    const material = find(song, id);
    if (!material || !isMaterial(material)) throw new Error(`${id} has no notes in this song.`);
    const list = material.kind === "phrase"
      ? phraseStrikes(song, material)
      : material.kind === "follow"
      ? followStrikes(song, material)
      : material.kind === "chords"
      ? chordStrikes(song, material)
      : material.kind === "shape"
      ? []
      : beatStrikes(song, material);
    known(song).set(id, made = list.sort(byTime));
  }
  return made;
}

/** A stretch you can hear in its section, from one step to another. */
interface Passage {
  /** Which of the part's stretches it is. */
  readonly index: number;
  readonly from: number;
  readonly to: number;
  readonly plays: Material | null;
}

export function passages(song: Song, section: Section, part: Part): Passage[] {
  return part.stretches.flatMap(({ from, plays }, index) => {
    const to = Math.min(section.bars, part.stretches[index + 1]?.from ?? section.bars);
    if (from >= to) return [];
    const material = plays === null ? null : find(song, plays) as Material;
    return { index, from: from * STEPS_PER_BAR, to: to * STEPS_PER_BAR, plays: material };
  });
}

const rows = once((_: Song) => new Map<Part["stretches"], Map<string, readonly Strike[]>>());

/**
 * A part's strikes across its whole section, on the steps they're written. What it plays starts over with each
 * stretch, and is let go where that ends.
 */
export function partStrikes(song: Song, section: Section, part: Part): readonly Strike[] {
  let known = rows(song).get(part.stretches);
  if (!known) rows(song).set(part.stretches, known = new Map());
  const key = `${section.bars} ${part.octave}`, already = known.get(key);
  if (already) return already;
  const all: Strike[] = [];
  for (const { from, to, plays } of passages(song, section, part)) {
    if (!plays) continue;
    for (let start = from; start < to; start += cycle(song, plays)) {
      for (const strike of strikes(song, plays.id)) {
        const at = start + strike.at;
        if (at >= to) break;
        const length = Math.min(strike.length, to - at);
        all.push({ ...strike, at, length, pitch: strike.pitch + 12 * part.octave });
      }
    }
  }
  known.set(key, all);
  return all;
}

interface Spot {
  readonly index: number;
  readonly start: number;
  readonly section: Section;
}

/** Each visit with the step it starts on. */
export const spots = once((song: Song): readonly Spot[] => {
  let start = 0;
  return song.visits.map((visit, index) => {
    const section = get(song, visit.section, "section");
    const spot = { index, start, section };
    start += section.bars * STEPS_PER_BAR;
    return spot;
  });
});

export function spotAt(song: Song, step: number): Spot | undefined {
  return spots(song).findLast((spot) => spot.start <= step);
}

export const visitsTo = (song: Song, { id }: Section) => song.visits.filter(({ section }) => section === id);
