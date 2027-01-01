// What a thing sounds like, and where in it the music is. The rings, the meters
// and the sound engine all read the same strikes.
import { dialOf, levelAt } from "./shape.ts";
import {
  type Beat,
  type Chords,
  type Effect,
  find,
  type Follow,
  get,
  type Id,
  isEffect,
  isMaterial,
  isPlayed,
  joined,
  limits,
  type Material,
  type Mix,
  once,
  type Part,
  partOn,
  type Phrase,
  type Played,
  playedBy,
  remixed,
  runsIn,
  type Section,
  sections,
  type Shape,
  shapesOn,
  type Song,
  soundOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  type Strip,
  type Thing,
  users,
  type Visit,
} from "./model.ts";
import { drumOf, heardOn, onlyThrough, stripOf, strips } from "./mixing.ts";
import { heardAt, swingOf, writtenAt } from "./swing.ts";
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

const byTime = (a: { at: number }, b: { at: number }) => a.at - b.at;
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
export interface Passage {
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

export interface Track {
  /** Stays the same between edits. Visits with the same mix share a track, so its effects carry on between them. */
  readonly key: string;
  /** Every visit it plays on, by a name that stays the same too, so a change can find the notes it's about. */
  readonly visits: readonly string[];
  readonly sound: Id;
  /** The strip it comes out on, by its place among them. Without one, it's only there to push a compressor. */
  readonly out: number | null;
  readonly level: number;
  readonly through: readonly Effect[];
}

/** A strip, with everything it needs to run. */
export interface Lane {
  readonly id: Id;
  readonly level: number;
  readonly side: number;
  readonly through: readonly Effect[];
  /** Whether you hear it, or only what it sends. */
  readonly direct: boolean;
  /** To lanes that come after this one. */
  readonly sends: readonly LaneSend[];
  /** Whether any shape moves its level, its side or a send. */
  readonly moved: boolean;
}
export interface LaneSend {
  readonly to: number;
  readonly level: number;
  /** What a shape moves it by. */
  readonly dial: string;
}

/** Where a note goes: a track, and which of its visits this is. */
interface Place {
  readonly track: number;
  readonly visit: number;
}

export interface Cue extends Place {
  readonly at: number;
  readonly length: number;
  readonly pitch: number;
  readonly force: number;
  readonly piece: number;
}

/** A shape moving things, from one step until another. It starts from its beginning. */
export interface Ride {
  readonly from: number;
  readonly to: number;
  readonly shape: Shape;
  /** What it moves, by the names the engine keeps them under. */
  readonly moves: readonly { readonly dial: string; readonly by: number }[];
}
function ride(shape: Shape, from: number, to: number): Ride {
  return { from, to, shape, moves: shape.moves.map((move) => ({ dial: dialOf(move), by: move.by })) };
}

/**
 * How far shapes have moved each thing from where it rests at a step, by the names of what they move. What
 * moves the same thing adds up. Anything that asks often can have the answer put in a map it already has.
 */
export function liftsAt(rides: readonly Ride[], step: number, into = new Map<string, number>()) {
  into.clear();
  for (const { from, to, shape, moves } of rides) {
    if (step < from || step >= to) continue;
    const height = levelAt(shape, (step - from) % shape.steps);
    for (const { dial, by } of moves) into.set(dial, (into.get(dial) ?? 0) + by * height);
  }
  return into;
}

export interface Ear {
  readonly by: Id;
  readonly hears: readonly Id[];
}
export interface Plan {
  readonly steps: number;
  readonly tempo: number;
  readonly level: number;
  readonly lanes: readonly Lane[];
  readonly tracks: readonly Track[];
  readonly cues: readonly Cue[];
  readonly rides: readonly Ride[];
  /** Every compressor, for the engine to say how far each is holding things down. */
  readonly compressors: readonly Id[];
  /** What pushes them, and the sounds to listen to for each. A kit is all of its drums. */
  readonly ears: readonly Ear[];
}

/** The whole song, one thing going round by itself, or only one part of a section. */
export type Playing = "song" | Id | { readonly section: Id; readonly part: Id };

/** Whether two of those are the same. */
export function alike(a: Playing, b: Playing): boolean {
  return typeof a === "object" && typeof b === "object"
    ? a.section === b.section && a.part === b.part
    : a === b;
}

/** The thing that goes round by itself, if that's what is playing and the song still has it. */
function lone(song: Song, playing: Playing): Thing | undefined {
  return typeof playing === "object" ? undefined : find(song, playing);
}

/** Whether a song has what's playing. */
export function has(song: Song, playing: Playing): boolean {
  if (typeof playing !== "object") return playing === "song" || find(song, playing) !== undefined;
  const section = find(song, playing.section);
  return section?.kind === "section" && section.parts.some(({ id }) => id === playing.part);
}

/** Is there a section with something in it to play? */
export function arranged(song: Song): boolean {
  return song.visits.some((visit) => get(song, visit.section, "section").parts.length > 0);
}

/** What you'd hear if everything in the sky went round at once. A tune that follows is heard following. */
function sky(song: Song): Material[] {
  const followed = new Set(song.things.flatMap((each) => each.kind === "follow" ? [each.phrase] : []));
  return song.things.filter(isMaterial).filter((each) => !followed.has(each.id));
}

/** What you hear a shape through when it goes round by itself: everything it moves, on its way through that. */
function movedBy(song: Song, shape: Shape): { material: Played; through: readonly Id[] }[] {
  const heard = new Set(shape.moves.flatMap(({ of }) => heardThrough(song, of)));
  const runs = new Set(shape.moves.flatMap(({ of }) => runsIn(song, of)));
  const way = firstWay(shape.moves.flatMap(({ of }) => partsThrough(song, of)));
  return sky(song).filter(isPlayed).filter((each) => {
    const sound = find(song, soundOf(song, each))!;
    if (heard.has(each.id)) return true;
    return sound.kind === "kit" ? sound.sounds.some((id) => runs.has(id)) : runs.has(sound.id);
  }).map((material) => ({ material, through: way.get(material.id) ?? usual(song, material.id) }));
}

/** Long enough for every ring to come round together, unless that would take all night. */
function together(song: Song, materials: readonly Material[]): number {
  const turns = materials.map((each) => cycle(song, each));
  const all = turns.reduce((a, b) => a * b / gcd(a, b), 1);
  return all <= 64 * STEPS_PER_BAR ? all : Math.max(...turns);
}

/** About how many notes there are in one turn of a material. */
function notesIn(song: Song, material: Material): number {
  switch (material.kind) {
    case "phrase":
      return material.notes.length;
    case "beat":
      return material.hits.length;
    case "chords":
      return material.chords.reduce((sum, chord) => sum + chordTones(chord).length, 0);
    case "follow": {
      const tune = get(song, material.phrase, "phrase");
      return tune.notes.length * cycle(song, material) / tune.steps;
    }
    case "shape":
      return 0;
  }
}

/**
 * About how many notes there are to play at the most, whatever you play by itself. It never makes them, because
 * a small file can ask for billions. What stops partway counts as if it went on, and so does a part that's
 * silent, because you can still hear it alone.
 */
export const busiest = once((song: Song): number => {
  /** A shape is one thing to run however often it comes round. */
  const turns = (material: Material, steps: number) =>
    material.kind === "shape" ? 1 : Math.ceil(steps / cycle(song, material)) * notesIn(song, material);
  const notes = (playing: Playing) => {
    const { steps, sections, materials } = course(song, playing);
    const arranged = sections.flatMap(({ section, visit }) =>
      section.parts.flatMap((part) => passages(song, section, partOn(part, visit)))
    );
    return arranged.reduce((sum, { from, to, plays }) => sum + (plays ? turns(plays, to - from) : 0), 0) +
      materials.reduce((sum, { material }) => sum + turns(material, steps), 0);
  };
  const alone = song.things.filter((each) => each.kind === "section" || isMaterial(each));
  return alone.reduce((most, { id }) => Math.max(most, notes(id)), notes("song"));
});

/** How many effects there are to run at the most. Each strip has its own, and so does each track. */
const running = once((song: Song): number => {
  const tracks = new Map<string, number>();
  for (const section of sections(song)) {
    for (const visit of [undefined, ...visitsTo(song, section)]) {
      for (const written of section.parts) {
        const part = partOn(written, visit), count = part.through.length;
        const sounds = count ? playedBy(part).map((id) => find(song, id)!).filter(isPlayed) : [];
        for (const id of sounds.map((each) => soundOf(song, each))) {
          const sound = find(song, id)!, pieces = sound.kind === "kit" ? [...sound.sounds.keys()] : [0];
          for (const piece of pieces) {
            const strip = stripOf(song, id, piece)?.id ?? "";
            tracks.set(joined(mixOf(section, written, visit), id, strip), count);
          }
        }
      }
    }
  }
  return strips(song).reduce((sum, { through }) => sum + through.length, 0) +
    tracks.values().reduce((sum, count) => sum + count, 0);
});

const visitsTo = (song: Song, { id }: Section) => song.visits.filter(({ section }) => section === id);

/** Visits with the same mix for a part share its tracks, so its effects carry on between them. */
const mixOf = ({ id }: Section, part: Part, visit?: Visit): string =>
  visit && remixed(part, visit) ? joined(id, part.id, visit.id) : joined(id, part.id);

/** Whether there's little enough in a song for a browser to play it. */
export const playable = (song: Song): boolean =>
  busiest(song) <= limits.plays && running(song) <= limits.running;

/** The strip you're hearing alone, when you're playing one or an effect that's only on strips. */
function onStrip(song: Song, playing: Playing): Strip | undefined {
  const thing = lone(song, playing);
  if (thing?.kind === "strip") return thing;
  if (!thing || !isEffect(thing) || firstThrough(song, thing.id)) return undefined;
  return users(song, thing.id).map((id) => find(song, id)!).find((each) => each.kind === "strip");
}

/** What a material goes through in the first part that plays it. By itself it sounds the same way. */
export function usual(song: Song, id: Id): readonly Id[] {
  return ways(song).get(id) ?? [];
}
const ways = once((song: Song) => firstWay(sections(song).flatMap((section) => section.parts)));
/** What each thing goes through in the first of some parts that plays it. */
function firstWay(parts: readonly Part[]): ReadonlyMap<Id, readonly Id[]> {
  const first = new Map<Id, readonly Id[]>();
  for (const part of parts) {
    for (const id of playedBy(part)) if (!first.has(id)) first.set(id, part.through);
  }
  return first;
}

/** Every way a section's parts play: as they're written, and however a visit changes them. */
function waysOf(song: Song, section: Section): Part[] {
  const visits = visitsTo(song, section);
  // A visit that changes nothing plays a part as it's written.
  return section.parts.flatMap((part) => [...new Set([part, ...visits.map((visit) => partOn(part, visit))])]);
}

/** Every part that goes through an effect, whenever it plays or only on one visit. */
function partsThrough(song: Song, effect: Id): readonly Part[] {
  return goers(song).get(effect) ?? [];
}
const goers = once((song: Song): ReadonlyMap<Id, readonly Part[]> => {
  const all = new Map<Id, Part[]>();
  for (const part of sections(song).flatMap((section) => waysOf(song, section))) {
    for (const effect of part.through) {
      const others = all.get(effect);
      if (others) others.push(part);
      else all.set(effect, [part]);
    }
  }
  return all;
});

/** Everything you hear through a strip, or through an effect on parts or strips. */
function heardThrough(song: Song, id: Id): Id[] {
  const thing = find(song, id)!;
  if (thing.kind === "strip") return heardOn(song, id);
  if (!isEffect(thing)) return [];
  const on = strips(song).filter(({ through }) => through.includes(id));
  return [...partsThrough(song, id).flatMap(playedBy), ...on.flatMap((strip) => heardOn(song, strip.id))];
}
/** The first thing that goes through an effect, and everything on its way. An effect by itself is heard on that. */
export function firstThrough(song: Song, effect: Id): { of: Played; through: readonly Id[] } | undefined {
  for (const part of partsThrough(song, effect)) {
    const of = playedBy(part).map((id) => find(song, id)!).find(isPlayed);
    if (of) return { of, through: part.through };
  }
  return undefined;
}
/** What goes round, and how long that takes: sections one after another, or materials all at once. */
interface Course {
  readonly steps: number;
  readonly sections: readonly {
    readonly section: Section;
    readonly start: number;
    readonly visit?: Visit;
  }[];
  readonly materials: ByItself["materials"];
}
function course(song: Song, playing: Playing): Course {
  const { song: whole, section, materials } = byItself(song, playing), first = materials[0]?.material;
  if (section) return { steps: cycle(song, section), sections: [{ section, start: 0 }], materials: [] };
  if (first) {
    const steps = whole ? together(song, materials.map(({ material }) => material)) : cycle(song, first);
    return { steps, sections: [], materials };
  }
  if (whole) {
    const sections = spots(song).map((spot) => ({ ...spot, visit: song.visits[spot.index]! }));
    const steps = sections.reduce((sum, { section }) => sum + cycle(song, section), 0);
    return { steps, sections, materials: [] };
  }
  const thing = lone(song, playing);
  return { steps: thing ? cycle(song, thing) : 0, sections: [], materials: [] };
}

/** What plays when the whole song doesn't: one section, or things going round by themselves and what they go through. */
export interface ByItself {
  /** The song goes round, or everything in the sky until there is one. */
  readonly song: boolean;
  /** Only what goes through this strip is heard. */
  readonly strip?: Strip;
  readonly section?: Section;
  readonly materials: readonly { readonly material: Material; readonly through: readonly Id[] }[];
}
const alone = once((_: Song) => new Map<string, ByItself>());
/** The sky asks many times a second, so it's worked out once for each song. */
export function byItself(song: Song, playing: Playing): ByItself {
  const key = typeof playing === "object" ? joined(playing.section, playing.part) : playing;
  let known = alone(song).get(key);
  if (!known) alone(song).set(key, known = hearing(song, playing));
  return known;
}
function hearing(song: Song, playing: Playing): ByItself {
  if (typeof playing === "object") return { song: false, ...onlyPart(song, playing), materials: [] };
  const strip = onStrip(song, playing);
  const each = (material: Material) => ({ material, through: usual(song, material.id) });
  if (playing === "song" || strip) {
    return { song: true, ...(strip ? { strip } : {}), materials: arranged(song) ? [] : sky(song).map(each) };
  }
  const first = firstThrough(song, playing);
  if (first) return { song: false, materials: [{ material: first.of, through: first.through }] };
  const thing = find(song, playing);
  if (thing?.kind === "section") return { song: false, section: thing, materials: [] };
  if (!thing || !isMaterial(thing)) return { song: false, materials: [] };
  // A shape is heard on everything it moves.
  return { song: false, materials: [each(thing), ...(thing.kind === "shape" ? movedBy(song, thing) : [])] };
}

/**
 * A section with only one of its parts, even if you've silenced it. Shapes make no sound of
 * their own, so they stay and move what they would. If the part is a shape, so does what it moves.
 */
function onlyPart(song: Song, { section, part }: { section: Id; part: Id }): Pick<ByItself, "section"> {
  const whole = find(song, section);
  if (whole?.kind !== "section") return {};
  const shape = (id: Id | null) => {
    const thing = id === null ? undefined : find(song, id);
    return thing?.kind === "shape" ? [thing] : [];
  };
  const chosen = whole.parts.find(({ id }) => id === part);
  const moved = new Set(
    (chosen ? playedBy(chosen) : []).flatMap(shape).flatMap((each) => movedBy(song, each))
      .map(({ material }) => material.id),
  );
  const parts = whole.parts.flatMap((each) => {
    const plays = playedBy(each);
    if (each === chosen || plays.some((id) => moved.has(id))) return { ...each, silent: false };
    if (!plays.some((id) => shape(id).length)) return [];
    const stretches = each.stretches.map(({ from, plays }) => ({ from, plays: shape(plays)[0]?.id ?? null }));
    return { ...each, stretches };
  });
  return { section: { ...whole, parts } };
}

export function effects(song: Song, through: readonly Id[]): Effect[] {
  return through.map((id) => find(song, id)).filter((each) => each !== undefined).filter(isEffect);
}

/** A strike as it's heard. What swings is where it falls in the song, so a ring of five steps alternates. */
function cue({ at, length, pitch, force, piece }: Strike, start: number, swing: number, place: Place): Cue {
  const from = heardAt(start + at, swing);
  return { at: from, length: heardAt(start + at + length, swing) - from, pitch, force, piece, ...place };
}

/** Every strip, ready to run. */
const lanes = once((song: Song): readonly Lane[] => {
  const all = strips(song), at = new Map(all.map(({ id }, i) => [id, i]));
  return all.map(({ id, level, side, through, sends }) => ({
    id,
    level,
    side,
    through: effects(song, through),
    direct: true,
    sends: sends.map(({ to, level }) => ({
      to: at.get(to)!,
      level,
      dial: dialOf({ of: id, dial: { sends: to } }),
    })),
    moved: shapesOn(song, id).length > 0,
  }));
});

/** The most notes that can sound at once. */
export const VOICES = 64;

/** When more notes begin together than can sound, the loudest of them do. */
function loudest(cues: readonly Cue[], tracks: readonly Track[]): readonly Cue[] {
  const loud = ({ force, track }: Cue) => force * tracks[track]!.level;
  if (cues.every(({ at }, i) => cues[i + VOICES]?.at !== at)) return cues;
  return [...Map.groupBy(cues, ({ at }) => at).values()].flatMap((all) =>
    all.length > VOICES ? all.toSorted((a, b) => loud(b) - loud(a)).slice(0, VOICES) : all
  );
}

export function plan(song: Song, playing: Playing): Plan {
  const tracks: Track[] = [];
  const cues: Cue[] = [], rides: Ride[] = [];
  const { strip: alone } = byItself(song, playing), { steps, sections, materials } = course(song, playing);
  const heard = alone && onlyThrough(song, alone.id);
  const compressors = song.things.filter((each) => each.kind === "compressor");
  const ears = [...new Set(compressors.flatMap(({ by }) => by ?? []))].map((by): Ear => {
    const thing = find(song, by);
    return { by, hears: thing?.kind === "kit" ? thing.sounds : [by] };
  });
  const pushing = new Set(ears.flatMap(({ hears }) => hears));
  const places = new Map<string, Place>(), outs = lanes(song).map(({ id }) => id);
  const known = new Map<string, { track: number; visits: string[] }>();
  /**
   * Where a hit or a note goes, unless nobody would hear what it does. Each track has one
   * sound and comes out on one strip, so a kit whose kick has a strip to itself needs two.
   */
  const placeFor = (
    { key, visit, level, through }: Mix & { key: string; visit: string },
    sound: Id,
    piece: number,
  ): Place | undefined => {
    const strip = stripOf(song, sound, piece), silent = heard && strip && !heard.has(strip.id);
    if (!strip || silent && !pushing.has(drumOf(song, sound, piece))) return undefined;
    const named = (from: string) => joined(from, sound, silent ? "" : strip.id);
    const already = places.get(named(visit));
    if (already) return already;
    let on = known.get(named(key));
    if (!on) {
      const visits: string[] = [], out = silent ? null : outs.indexOf(strip.id);
      const track = { key: named(key), visits, sound, out, level, through: effects(song, through) };
      known.set(named(key), on = { track: tracks.push(track) - 1, visits });
    }
    const place = { track: on.track, visit: on.visits.push(named(visit)) - 1 };
    places.set(named(visit), place);
    return place;
  };
  const lay = (section: Section, start: number, visit?: Song["visits"][number]) => {
    for (const written of section.parts) {
      const part = partOn(written, visit), heard = passages(song, section, part);
      if (part.silent) continue;
      const key = mixOf(section, written, visit);
      const mix = { ...part, key, visit: joined(section.id, part.id, ...visit ? [visit.id] : []) };
      for (const { from, to, plays } of heard) {
        if (plays?.kind === "shape") rides.push(ride(plays, start + from, start + to));
      }
      let now = 0;
      for (const strike of partStrikes(song, section, part)) {
        while (strike.at >= heard[now]!.to) now++;
        const plays = heard[now]!.plays as Played;
        const place = placeFor(mix, soundOf(song, plays), strike.piece);
        if (place) cues.push(cue(strike, start, swingOf(song, plays), place));
      }
    }
  };
  const layAlone = (material: Material, end: number, way: readonly Id[]) => {
    if (material.kind === "shape") return void rides.push(ride(material, 0, end));
    const key = joined("", material.id), mix = { key, visit: key, level: 1, through: way };
    const sound = soundOf(song, material);
    for (let start = 0; start < end; start += cycle(song, material)) {
      for (const strike of strikes(song, material.id)) {
        if (start + strike.at >= end) continue;
        const place = placeFor(mix, sound, strike.piece);
        if (place) cues.push(cue(strike, start, swingOf(song, material), place));
      }
    }
  };
  for (const { section, start, visit } of sections) lay(section, start, visit);
  for (const { material, through } of materials) layAlone(material, steps, through);
  const { tempo, level } = song;
  // On the way to a return, all that's heard is what goes there.
  const mixed = lanes(song).map((lane) =>
    heard?.has(lane.id) && lane.id !== alone!.id
      ? { ...lane, direct: false, sends: lane.sends.filter(({ to }) => heard.has(outs[to]!)) }
      : lane
  );
  return {
    steps,
    tempo,
    level,
    lanes: mixed,
    tracks,
    cues: loudest(cues.sort(byTime), tracks),
    rides,
    compressors: compressors.map(({ id }) => id),
    ears,
  };
}

export interface Spot {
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

/**
 * Where the music is inside each thing that's playing, in the steps it's written
 * in. `struck` leaves out chords that are only being followed: they're read, but
 * nobody hears them.
 */
export interface Heads {
  readonly all: ReadonlyMap<Id, number>;
  readonly struck: ReadonlyMap<Id, number>;
}

export function heads(song: Song, playing: Playing, step: number): Heads {
  const all = new Map<Id, number>(), struck = new Map<Id, number>();
  const enter = (thing: Thing, local: number, into = struck) => {
    const step = isMaterial(thing) ? writtenAt(local, swingOf(song, thing)) : local;
    for (const heads of [all, into]) heads.set(thing.id, step % cycle(song, thing));
    if (thing.kind === "follow") {
      enter(get(song, thing.phrase, "phrase"), local);
      enter(get(song, thing.chords, "chords"), local, all);
    }
  };
  const inside = (section: Section, local: number, visit?: Song["visits"][number]) => {
    enter(section, local);
    for (const written of section.parts) {
      const part = partOn(written, visit);
      if (part.silent) continue;
      const now = passages(song, section, part).find(({ from, to }) => local >= from && local < to);
      if (now?.plays) enter(now.plays, local - now.from);
    }
  };
  const { song: whole, section, materials } = byItself(song, playing);
  if (section) inside(section, step);
  for (const { material } of materials) enter(material, step);
  if (whole && !materials.length) {
    const spot = spotAt(song, step);
    if (spot) inside(spot.section, step - spot.start, song.visits[spot.index]);
  }
  return { all, struck };
}

/** Where to start so you hear something: here if it's about to come in, or else the bar where it next does. */
export function soonest(song: Song, playing: Playing, from: number): number {
  const { tracks, cues: all } = plan(song, playing);
  const cues = all.filter(({ track }) => tracks[track]!.out !== null);
  const next = cues.find(({ at }) => at >= from) ?? cues[0];
  if (!next || next.at >= from && next.at - from < STEPS_PER_BAR) return from;
  return Math.floor(next.at / STEPS_PER_BAR) * STEPS_PER_BAR;
}

/** Whether something you hear by itself is also in what was playing, so that's where to go back to. */
export function within(song: Song, inner: Playing, outer: Playing): boolean {
  if (outer === "song") return true;
  if (typeof inner === "object") return outer === inner.section;
  if (typeof outer !== "object") return heardIn(song, inner).some(({ id }) => id === outer);
  const carriers = carriersOf(song, inner);
  return waysOf(song, get(song, outer.section, "section")).some((part) =>
    part.id === outer.part && [...playedBy(part), ...part.through].some((id) => carriers.has(id))
  );
}

/** Every section that ends up playing a thing, by whatever way it gets there. */
export function heardIn(song: Song, id: Id): Section[] {
  const carriers = carriersOf(song, id);
  return sections(song).filter((section) => section.id !== id && carriers.has(section.id));
}

/** A thing and everything it's part of, however far away. */
function carriersOf(song: Song, id: Id): ReadonlySet<Id> {
  const carriers = new Set([id]);
  // A set visits what's added to it on the way, so this reaches everything.
  for (const each of carriers) {
    const thing = find(song, each);
    for (const user of users(song, each)) carriers.add(user);
    if (thing?.kind === "strip") { for (const sound of thing.hears) carriers.add(sound); }
  }
  return carriers;
}

/** A note going through a sound: how long ago it began and how long it's held, in seconds. */
export interface Sounding {
  readonly age: number;
  readonly gate: number;
}

/** Every note a sound could still be playing, from where the music has struck. */
export function notesThrough(song: Song, struck: ReadonlyMap<Id, number>, sound: Id): Sounding[] {
  const perSecond = song.tempo * STEPS_PER_BEAT / 60;
  const { rings, loudness } = get(song, sound, "sound");
  const { rise, fall } = get(song, loudness, "envelope");
  const from = (player: Id, drum: number | null): Sounding[] => {
    const written = find(song, player);
    if (!written || !isMaterial(written)) return [];
    const heard = written.kind === "phrase"
      ? song.things.find((each) => each.kind === "follow" && each.phrase === player && struck.has(each.id)) as
        | Follow
        | undefined ?? written
      : written;
    const head = struck.get(heard.id);
    if (head === undefined) return [];
    const turn = cycle(song, heard);
    return strikes(song, heard.id).filter((strike) => drum === null || strike.piece === drum).map((
      strike,
    ) => ({
      age: ((head - strike.at + turn) % turn) / perSecond,
      gate: rings ? rise + fall : strike.length / perSecond,
    }));
  };
  return users(song, sound).flatMap((user) => {
    const kit = find(song, user);
    if (kit?.kind !== "kit") return from(user, null);
    return users(song, user).flatMap((beat) => from(beat, kit.sounds.indexOf(sound)));
  });
}
