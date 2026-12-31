// What a thing sounds like, and where in it the music is. The rings, the meters
// and the sound engine all read the same strikes.
import {
  type Chords,
  find,
  type Follow,
  get,
  type Id,
  isMaterial,
  type Material,
  type Part,
  partOn,
  type Phrase,
  type Section,
  sections,
  type Song,
  soundOf,
  STEPS_PER_BAR,
  type Thing,
} from "./model.ts";
import { chordTones, pitch, through } from "./pitch.ts";

/** One attack. `note` finds it again in the thing that wrote it. */
export interface Strike {
  readonly at: number;
  readonly length: number;
  readonly degree: number;
  readonly pitch: number;
  readonly force: number;
  readonly piece: number;
  readonly note: number;
}

function gcd(a: number, b: number): number {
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
    case "sound":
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
    pitch: pitch(song, note.degree, phrase.octave),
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
        pitch: pitch(song, degree, phrase.octave),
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
      pitch: pitch(song, degree, chords.octave),
      force: 0.66,
      piece: 0,
      note: index,
    }));
  });
}

const byTime = (a: { at: number }, b: { at: number }) => a.at - b.at;
const known = new WeakMap<Song, Map<Id, readonly Strike[]>>();

/** One turn of a material, in time order. */
export function strikes(song: Song, material: Material): readonly Strike[] {
  let cache = known.get(song);
  if (!cache) known.set(song, cache = new Map());
  let made = cache.get(material.id);
  if (!made) {
    const list = material.kind === "phrase"
      ? phraseStrikes(song, material)
      : material.kind === "follow"
      ? followStrikes(song, material)
      : material.kind === "chords"
      ? chordStrikes(song, material)
      : material.hits.map((hit, note) => ({
        at: hit.at,
        length: 1,
        degree: 0,
        pitch: 60,
        force: hit.force,
        piece: hit.piece,
        note,
      }));
    cache.set(material.id, made = list.sort(byTime));
  }
  return made;
}

/** A part's strikes across its whole section. Its material starts over with the section. */
export function partStrikes(song: Song, section: Section, part: Part): Strike[] {
  const material = find(song, part.plays) as Material;
  const turn = cycle(song, material);
  const end = section.bars * STEPS_PER_BAR;
  const once = strikes(song, material);
  const all: Strike[] = [];
  for (let start = 0; start < end; start += turn) {
    for (const strike of once) {
      if (start + strike.at >= end) break;
      all.push({ ...strike, at: start + strike.at, pitch: strike.pitch + 12 * part.octave });
    }
  }
  return all;
}

export interface Track {
  /** Stays the same between edits, so a ringing note keeps its channel. */
  readonly key: string;
  readonly sound: Id;
  readonly level: number;
  readonly side: number;
  readonly room: number;
  readonly echo: number;
}

export interface Cue {
  readonly at: number;
  readonly length: number;
  readonly pitch: number;
  readonly force: number;
  readonly piece: number;
  readonly track: number;
}

export interface Plan {
  readonly steps: number;
  readonly tempo: number;
  readonly level: number;
  readonly room: number;
  readonly echo: number;
  readonly tracks: readonly Track[];
  readonly cues: readonly Cue[];
}

/** The whole song, or one thing going round by itself. */
export type Playing = "song" | Id;

/** Is there a section with something in it to play? */
export function arranged(song: Song): boolean {
  return song.visits.some((visit) => get(song, visit.section, "section").parts.length > 0);
}

/** What you'd hear if everything in the sky went round at once. A tune that follows is heard following. */
function sky(song: Song): Material[] {
  const followed = new Set(song.things.flatMap((each) => each.kind === "follow" ? [each.phrase] : []));
  return song.things.filter(isMaterial).filter((each) => !followed.has(each.id));
}

/** Long enough for every ring to come round together, unless that would take all night. */
function together(song: Song, materials: readonly Material[]): number {
  const turns = materials.map((each) => cycle(song, each));
  const all = turns.reduce((a, b) => a * b / gcd(a, b), 1);
  return all <= 64 * STEPS_PER_BAR ? all : Math.max(...turns);
}

/** A thing on its own still needs a channel to be heard through. */
export const alone = { level: 0.7, side: 0, room: 0.25, echo: 0.1 } as const;

export function plan(song: Song, playing: Playing): Plan {
  const tracks: Track[] = [];
  const cues: Cue[] = [];
  const lay = (section: Section, start: number, visit?: Song["visits"][number]) => {
    for (const written of section.parts) {
      const part = partOn(written, visit);
      const key = `${section.id}/${part.id}`;
      let track = tracks.findIndex((each) => each.key === key);
      if (track < 0) {
        const { level, side, room, echo } = part;
        const sound = soundOf(song, find(song, part.plays) as Material);
        track = tracks.push({ key, sound, level, side, room, echo }) - 1;
      }
      if (part.silent) continue;
      for (const { at, length, pitch, force, piece } of partStrikes(song, section, part)) {
        cues.push({ at: start + at, length, pitch, force, piece, track });
      }
    }
  };
  const layAlone = (material: Material, end: number) => {
    const track = tracks.push({ key: `alone/${material.id}`, sound: soundOf(song, material), ...alone }) - 1;
    for (let start = 0; start < end; start += cycle(song, material)) {
      for (const { at, length, pitch, force, piece } of strikes(song, material)) {
        if (start + at < end) cues.push({ at: start + at, length, pitch, force, piece, track });
      }
    }
  };
  let steps = 0;
  if (playing === "song" && !arranged(song)) {
    const materials = sky(song);
    if (materials.length) steps = together(song, materials);
    for (const material of materials) layAlone(material, steps);
  } else if (playing === "song") {
    for (const visit of song.visits) {
      const section = get(song, visit.section, "section");
      lay(section, steps, visit);
      steps += section.bars * STEPS_PER_BAR;
    }
  } else {
    const thing = find(song, playing);
    if (thing) steps = cycle(song, thing);
    if (thing?.kind === "section") lay(thing, 0);
    else if (thing && isMaterial(thing)) layAlone(thing, steps);
  }
  cues.sort(byTime);
  const { tempo, level, room, echo } = song;
  return { steps, tempo, level, room, echo, tracks, cues };
}

export interface Spot {
  readonly index: number;
  readonly start: number;
  readonly section: Section;
}

/** Each visit with the step it starts on. */
export function spots(song: Song): Spot[] {
  let start = 0;
  return song.visits.map((visit, index) => {
    const section = get(song, visit.section, "section");
    const spot = { index, start, section };
    start += section.bars * STEPS_PER_BAR;
    return spot;
  });
}

export function spotAt(song: Song, step: number): Spot | undefined {
  return spots(song).findLast((spot) => spot.start <= step);
}

/** Where the music is inside each thing that is sounding. */
export function heads(song: Song, playing: Playing, step: number): Map<Id, number> {
  const found = new Map<Id, number>();
  const enter = (thing: Thing, local: number) => {
    found.set(thing.id, local % cycle(song, thing));
    if (thing.kind === "follow") {
      enter(get(song, thing.phrase, "phrase"), local);
      enter(get(song, thing.chords, "chords"), local);
    }
  };
  const inside = (section: Section, local: number, visit?: Song["visits"][number]) => {
    enter(section, local);
    for (const part of section.parts) {
      if (!partOn(part, visit).silent) enter(find(song, part.plays)!, local);
    }
  };
  if (playing === "song" && !arranged(song)) { for (const each of sky(song)) enter(each, step); }
  else if (playing === "song") {
    const spot = spotAt(song, step);
    if (spot) inside(spot.section, step - spot.start, song.visits[spot.index]);
  } else {
    const thing = find(song, playing);
    if (thing?.kind === "section") inside(thing, step);
    else if (thing) enter(thing, step);
  }
  return found;
}

/** Every section that ends up playing a thing, directly or through a follow. */
export function heardIn(song: Song, id: Id): Section[] {
  const thing = find(song, id);
  if (!thing) return [];
  const carriers = new Set<Id>([id]);
  for (const each of song.things) {
    if (each.kind === "follow" && (each.phrase === id || each.chords === id)) carriers.add(each.id);
    if (thing.kind === "sound" && each.kind !== "section" && each.kind !== "sound") {
      if (soundOf(song, each) === id) carriers.add(each.id);
    }
  }
  return sections(song).filter((section) => section.parts.some((part) => carriers.has(part.plays)));
}
