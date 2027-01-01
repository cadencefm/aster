// A song is a set of things. Each is written once and can play in many places.
// Wires are never stored: they are the references one thing makes to another.

/** Time is counted in steps. Four steps make a beat. */
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_BAR = 16;

/** What an id is for. It's only a string when Aster runs, but here one kind can't pass for another. */
declare const names: unique symbol;
/** One of the things in a song. */
export type Id = string & { readonly [names]: "thing" };
/** A part, in its section. */
export type PartId = string & { readonly [names]: "part" };
export type VisitId = string & { readonly [names]: "visit" };

interface Named {
  readonly id: Id;
  readonly name: string;
}

/** Degree 0 is the tonic, 7 the tonic an octave up. Negative degrees go below it. */
export interface Note {
  readonly at: number;
  readonly degree: number;
  /** Half a step above or below its degree, for a note the key doesn't have. */
  readonly alter?: 1 | -1;
  readonly length: number;
  readonly force: number;
}

export interface Phrase extends Named {
  readonly kind: "phrase";
  readonly steps: number;
  readonly octave: number;
  /** How late every second step is. Left out, it swings as the song does. */
  readonly swing?: number;
  readonly notes: readonly Note[];
  readonly sound: Id;
}

/** The root is a degree from -3 to 3, so a phrase that moves with it stays in reach. */
export interface Chord {
  readonly steps: number;
  readonly root: number;
  readonly seventh: boolean;
}

export interface Chords extends Named {
  readonly kind: "chords";
  readonly octave: number;
  readonly chords: readonly Chord[];
  readonly sound: Id;
}

/**
 * A phrase heard through chords. "move" carries every note with the root.
 * "bend" leaves the tune alone and moves only the notes outside the chord.
 */
export interface Follow extends Named {
  readonly kind: "follow";
  readonly phrase: Id;
  readonly chords: Id;
  readonly how: "move" | "bend";
}

export interface Hit {
  readonly at: number;
  readonly piece: number;
  readonly force: number;
}

export interface Beat extends Named {
  readonly kind: "beat";
  readonly steps: number;
  /** How late every second step is. Left out, it swings as the song does. */
  readonly swing?: number;
  readonly hits: readonly Hit[];
  readonly sound: Id;
}

/** A corner of a shape. The height is 0 at the bottom and 1 at the top. */
export interface Corner {
  readonly at: number;
  readonly height: number;
}

/** Something to move besides what a thing is for: how loud it comes out, which side it's on, or how much it sends somewhere. */
export type Dial = "level" | "side" | { readonly sends: Id };
/** Something a shape can move. Where a thing has more than one, `dial` says which. */
export interface Target {
  readonly of: Id;
  readonly dial?: Dial;
}
/** What a shape moves, and how far at its highest. */
export interface Move extends Target {
  /** How far the top of the shape moves it. Octaves for a filter, semitones for a wave, and dB for a level, a drive's push or where a compressor starts. */
  readonly by: number;
}

/**
 * A line you draw. It moves other things while a section plays it, and the rest of
 * the time they're where they were. A shape points at what it moves without keeping it.
 */
export interface Shape extends Named {
  readonly kind: "shape";
  readonly steps: number;
  /** In order, with straight lines between them. Two on the same step make a jump. */
  readonly corners: readonly Corner[];
  readonly moves: readonly Move[];
}

export type WaveShape = "sine" | "triangle" | "saw" | "square";

/** One wave, going round for as long as a note sounds. */
export interface Wave extends Named {
  readonly kind: "wave";
  readonly shape: WaveShape;
  /** How many times it goes round while the note it plays goes round once. */
  readonly ratio: number;
  readonly cents: number;
  /** Semitones added to the pitch as an envelope opens. */
  readonly bend?: { readonly by: Id; readonly semitones: number };
  /** Another wave that shakes this one's phase, in radians. An envelope can fade the shaking. */
  readonly shake?: { readonly by: Id; readonly depth: number; readonly fades?: Id };
}

export interface Noise extends Named {
  readonly kind: "noise";
}

/** How something opens and closes over one note, in seconds. It holds while the note does. */
export interface Envelope extends Named {
  readonly kind: "envelope";
  readonly rise: number;
  readonly fall: number;
  readonly hold: number;
  readonly tail: number;
}

export interface Filter extends Named {
  readonly kind: "filter";
  readonly pass: "low" | "high" | "band";
  readonly cutoff: number;
  readonly peak: number;
  /** 1 keeps the filter in step with the note's pitch. */
  readonly track: number;
  /** Octaves the cutoff opens for a hard note compared with a soft one. */
  readonly touch: number;
  readonly sweep?: { readonly by: Id; readonly octaves: number };
}

/** A wave, some noise or a whole sound in a sound, and how much of it. */
export interface Layer {
  readonly of: Id;
  readonly level: number;
}

/**
 * Layers, through filters one after another, with an envelope for how loud it is.
 * It points at each of them, so two sounds can share one. Every note still runs its own.
 * A layer that is a sound fades by its own loudness, like the click at the start of a drum.
 */
export interface Sound extends Named {
  readonly kind: "sound";
  readonly hears: readonly Layer[];
  readonly through: readonly Id[];
  readonly loudness: Id;
  /**
   * A ringing sound runs its course. Otherwise it is released when the note ends.
   * The sound you play decides, and not the ones inside it.
   */
  readonly rings: boolean;
}

/**
 * Something a part goes through on its way into its section. It pushes the whole
 * part up against a ceiling, which flattens whatever won't fit under it.
 * Two parts can share one. Each still runs its own, so they never mix inside it.
 */
export interface Drive extends Named {
  readonly kind: "drive";
  /** How much louder it gets on its way to the ceiling, in dB. */
  readonly push: number;
  /** 0 bends gently into the ceiling and 1 is cut straight off. */
  readonly edge: number;
  /** How loud the ceiling is. */
  readonly level: number;
}

/** Fills in after a sound, as a room would. Only the filling in comes out. */
export interface Room extends Named {
  readonly kind: "room";
  /** Seconds it takes to fall by 60 dB. */
  readonly seconds: number;
}

/** Repeats that cross from side to side, each a little darker than the last. Only the repeats come out. */
export interface Echo extends Named {
  readonly kind: "echo";
  readonly steps: number;
  /** How much of each repeat is in the next. */
  readonly again: number;
}

/** Turns things down when something gets loud. */
export interface Compressor extends Named {
  readonly kind: "compressor";
  /** How loud it has to get before anything happens, in dB. */
  readonly over: number;
  /** How many dB louder it has to get past that for each dB you'd hear. */
  readonly ratio: number;
  /** How long it takes to turn things down and to let them back up, in seconds. */
  readonly attack: number;
  readonly release: number;
  /** How much louder everything is made afterwards, in dB. */
  readonly gain: number;
  /** The sound or kit it goes by, before anything else is done to that. Without one, it goes by what goes through it. */
  readonly by?: Id;
}
/** What a part or a strip can go through. A part only goes through what shapes it. */
/** An effect that shapes what goes through it, so a part can go through it. */
export type Shaper = Drive | Compressor;
/** The others add something after it, so a part is sent to those. */
export type Effect = Shaper | Room | Echo;

/** How much of a strip goes to another, as well as on its way out. */
export interface Send {
  readonly to: Id;
  readonly level: number;
}

/**
 * Where an instrument comes out. All it hears is added together, goes through its
 * effects, and then takes its level and its place from side to side. A return hears
 * nothing by itself, only what other strips send to it.
 */
export interface Strip extends Named {
  readonly kind: "strip";
  /** Sounds and kits. A drum heard here by itself doesn't come out with the rest of its kit. */
  readonly hears: readonly Id[];
  readonly level: number;
  readonly side: number;
  /** In the order the sound goes through them, before its level. */
  readonly through: readonly Id[];
  readonly sends: readonly Send[];
}

/** A sound for each drum. A hit says which one by its place here. */
export interface Kit extends Named {
  readonly kind: "kit";
  readonly sounds: readonly Id[];
}

/** What a part plays from the start of one bar until its next stretch. Nothing is a rest. */
export interface Stretch {
  readonly from: number;
  readonly plays: Id | null;
}

/** How a part goes into the sound that plays it. Everything after that is up to the sound's strip. */
export interface Mix {
  /** On top of its strip's level, so 1 leaves that as it is. */
  readonly level: number;
  /** In the order the sound goes through them, before its level. */
  readonly through: readonly Id[];
}

export interface Part extends Mix {
  readonly id: PartId;
  /**
   * In order, with the first from the very start. A section can be shorter than its
   * parts, so making it longer again brings back what was there.
   */
  readonly stretches: readonly Stretch[];
  readonly octave: number;
  readonly silent: boolean;
}

export interface Section extends Named {
  readonly kind: "section";
  readonly bars: number;
  readonly parts: readonly Part[];
}

/** What one visit does differently. Anything left out comes from the section. */
export interface Change extends Partial<Mix> {
  readonly silent?: boolean;
  readonly octave?: number;
  readonly stretches?: readonly Stretch[];
}

export interface Visit {
  readonly id: VisitId;
  readonly section: Id;
  readonly changes: Readonly<Record<PartId, Change>>;
}

/** What has notes or hits, and a sound to play them through. */
export type Played = Phrase | Chords | Follow | Beat;
/** What a section can play. */
export type Material = Played | Shape;
/** What sounds are made from. */
export type Making = Wave | Noise | Envelope | Filter;
export type Instrument = Sound | Kit;
export type Voicing = Instrument | Making;
export type Thing = Material | Section | Voicing | Effect | Strip;
export type Kind = Thing["kind"];

export type Scale = "major" | "minor" | "dorian" | "lydian" | "mixolydian";

export interface Song {
  readonly name: string;
  readonly tempo: number;
  readonly tonic: number;
  readonly scale: Scale;
  /** How late every second step is, as a share of a step. */
  readonly swing: number;
  /** How loud all of it is, after every strip. */
  readonly level: number;
  readonly things: readonly Thing[];
  readonly visits: readonly Visit[];
}

export const limits = {
  steps: [1, 128],
  bars: [1, 32],
  tempo: [40, 220],
  degree: [-10, 21],
  octave: [-3, 3],
  swing: [0, 0.5],
  root: [-3, 3],
  chords: 32,
  notes: 512,
  shape: [1, 512],
  corners: 256,
  moves: 64,
  parts: 16,
  through: 4,
  push: [0, 48],
  /** 1 is as loud as what comes in, and the top is 12 dB over that. */
  level: [0, 4],
  room: [0.1, 20],
  echo: [0.25, 32],
  again: [0, 0.95],
  over: [-48, 0],
  squeeze: [1, 20],
  attack: [0.0001, 0.2],
  release: [0.005, 2],
  gain: [0, 30],
  hears: 64,
  sends: 16,
  visits: 512,
  things: 1024,
  /** Notes in all of it. On a new computer, an edit to this many takes 0.1 s. */
  plays: 200_000,
  /** Effects in all of it. Each echo can have 1 MB of sound to remember. */
  running: 500,
  name: 40,
  layers: 8,
  ratio: [0.01, 32],
  cents: [-1200, 1200],
  bend: [-60, 60],
  shake: [0, 20],
  seconds: [0.0001, 20],
  cutoff: [20, 20000],
  touch: [0, 6],
  sweep: [-8, 8],
} as const;

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

/** How many steps go by in a second. */
export const speedOf = ({ tempo }: Pick<Song, "tempo">): number => tempo * STEPS_PER_BEAT / 60;

/** A song never changes, so what's worked out from one, or from part of one, is kept with it. */
export function once<From extends object, T>(work: (from: From) => T): (from: From) => T {
  const known = new WeakMap<From, { readonly found: T }>();
  return (from) => {
    const already = known.get(from);
    if (already) return already.found;
    const found = work(from);
    known.set(from, { found });
    return found;
  };
}

/** Between ids that are joined into one name. An id can't have it, so no two names come out the same. */
const BETWEEN = "/";
export const joined = (...ids: readonly string[]): string => ids.join(BETWEEN);
export const joinable = (id: string): boolean => !id.includes(BETWEEN);

const byId = once((things: readonly Thing[]) => new Map(things.map((thing) => [thing.id, thing])));

/** The song itself, when you're at all of it. It holds the visits, so it isn't one of the things. */
export const CORE = "core";
/** Anywhere you can go. */
export type Where = Id | typeof CORE;

/** The thing there, if there is one. The song itself isn't a thing, and you can be at nothing at all. */
export function find(song: Pick<Song, "things">, at: Where | null | undefined): Thing | undefined {
  return at === null || at === undefined || at === CORE ? undefined : byId(song.things).get(at);
}

/** Whether something is one of these kinds. */
type Is<T extends Thing> = (thing: Thing | undefined) => thing is T;
/** Every kind has to be written out, and nothing else can be, so a new one can't be forgotten. */
type Each<T extends Thing> = Readonly<Record<T["kind"], true>>;
export const oneOf = <T extends Thing>(kinds: Each<T>) => (thing: Thing | undefined): thing is T =>
  thing !== undefined && Object.hasOwn(kinds, thing.kind);

const played: Each<Played> = { phrase: true, chords: true, follow: true, beat: true };
const making: Each<Making> = { wave: true, noise: true, envelope: true, filter: true };
const instrument: Each<Instrument> = { sound: true, kit: true };
const shaper: Each<Shaper> = { drive: true, compressor: true };
export const isPlayed = oneOf<Played>(played);
export const isMaterial = oneOf<Material>({ ...played, shape: true });
export const isMaking = oneOf<Making>(making);
export const isInstrument = oneOf<Instrument>(instrument);
/** An instrument, or something one is made from. */
export const isVoicing = oneOf<Voicing>({ ...making, ...instrument });
export const isShaper = oneOf<Shaper>(shaper);
export const isEffect = oneOf<Effect>({ ...shaper, room: true, echo: true });

/** Look up something a valid song always has. Say what it has to be, and you can't get anything else. */
export function get(song: Pick<Song, "things">, id: Id): Thing;
export function get<K extends Kind>(song: Pick<Song, "things">, id: Id, kind: K): Extract<Thing, { kind: K }>;
export function get<T extends Thing>(song: Pick<Song, "things">, id: Id, is: Is<T>): T;
export function get(song: Pick<Song, "things">, id: Id, what?: Kind | Is<Thing>): Thing {
  const thing = find(song, id);
  const right = typeof what === "function" ? what(thing) : what === undefined || thing?.kind === what;
  if (!thing || !right) throw new Error(`${id} isn't the right kind of thing in this song.`);
  return thing;
}

/** Whether there's a strip for all of a sound, or for every drum of a kit. */
export function comesOut(song: Song, sound: Id): boolean {
  const heard = (id: Id) => song.things.some((each) => each.kind === "strip" && each.hears.includes(id));
  const thing = find(song, sound);
  return heard(sound) || thing?.kind === "kit" && thing.sounds.every(heard);
}

/** A part that a section has. */
export function partOf({ name, parts }: Section, id: PartId): Part {
  const part = parts.find((each) => each.id === id);
  if (!part) throw new Error(`${name} doesn't have the part ${id}.`);
  return part;
}

export function sections(song: Song): Section[] {
  return song.things.filter((thing) => thing.kind === "section");
}

/** Everything a part plays, each once, in the order it comes in. */
export function playedBy({ stretches = [] }: Pick<Change, "stretches">): Id[] {
  return [...new Set(stretches.flatMap(({ plays }) => plays ?? []))];
}

/** The stretch of a part you hear in a bar. */
export function stretchAt({ stretches }: Pick<Part, "stretches">, bar: number): number {
  return stretches.findLastIndex((each) => each.from <= bar);
}

/** The sound a material is heard through, or the kit for a beat. A follow borrows its phrase's. */
export function soundOf(song: Song, material: Played): Id {
  return material.kind === "follow" ? get(song, material.phrase, "phrase").sound : material.sound;
}

export interface Wire {
  readonly from: Id;
  readonly to: Id;
  /** Reads from `from` to `to`: "Melody is the tune of Follow", "Envelope opens Filter". */
  readonly verb:
    | "tune"
    | "chords"
    | "in"
    | "plays"
    | "drum"
    | "layer"
    | "filters"
    | "shapes"
    | "moves"
    | "through"
    | "out"
    | "sends"
    | "pushes"
    | Moves;
}
type Moves = "bends" | "shakes" | "fades" | "opens";

export const wires = once((song: Song): readonly Wire[] => {
  const sometimes = Map.groupBy(song.visits, (visit) => visit.section);
  return song.things.flatMap((thing): Wire[] => {
    const to = thing.id;
    switch (thing.kind) {
      case "phrase":
      case "beat":
      case "chords":
        return [{ from: to, to: thing.sound, verb: "plays" }];
      case "follow":
        return [{ from: thing.phrase, to, verb: "tune" }, { from: thing.chords, to, verb: "chords" }];
      case "shape":
        return [...new Set(thing.moves.map(({ of }) => of))].map((of) => ({
          from: to,
          to: of,
          verb: "moves",
        }));
      case "section": {
        const ways = [
          ...thing.parts,
          ...(sometimes.get(to) ?? []).flatMap((visit) => Object.values(visit.changes)),
        ];
        const effects = new Set(ways.flatMap(({ through = [] }) => through));
        return [
          ...[...new Set(ways.flatMap(playedBy))].map((from): Wire => ({ from, to, verb: "in" })),
          ...[...effects].map((from): Wire => ({ from, to, verb: "through" })),
        ];
      }
      case "kit":
        return thing.sounds.map((from) => ({ from, to, verb: "drum" }));
      case "sound":
        return [
          ...thing.hears.map(({ of: from }): Wire => ({ from, to, verb: "layer" })),
          ...thing.through.map((from): Wire => ({ from, to, verb: "filters" })),
          { from: thing.loudness, to, verb: "shapes" },
        ];
      case "wave": {
        const { bend, shake } = thing;
        return [
          ...(shake ? [{ from: shake.by, to, verb: "shakes" } as const] : []),
          ...(shake?.fades ? [{ from: shake.fades, to, verb: "fades" } as const] : []),
          ...(bend ? [{ from: bend.by, to, verb: "bends" } as const] : []),
        ];
      }
      case "filter":
        return thing.sweep ? [{ from: thing.sweep.by, to, verb: "opens" }] : [];
      case "strip":
        return [
          ...thing.hears.map((from): Wire => ({ from, to, verb: "out" })),
          ...thing.through.map((from): Wire => ({ from, to, verb: "through" })),
          ...thing.sends.map(({ to: other }): Wire => ({ from: to, to: other, verb: "sends" })),
        ];
      case "compressor":
        return thing.by === undefined ? [] : [{ from: thing.by, to, verb: "pushes" }];
      case "noise":
      case "envelope":
      case "drive":
      case "room":
      case "echo":
        return [];
    }
  });
});

/** The same thing pointing somewhere else. */
export function relinked<T extends Thing>(thing: T, link: (id: Id) => Id): T;
export function relinked(thing: Thing, link: (id: Id) => Id): Thing {
  switch (thing.kind) {
    case "phrase":
    case "beat":
    case "chords":
      return { ...thing, sound: link(thing.sound) };
    case "follow":
      return { ...thing, phrase: link(thing.phrase), chords: link(thing.chords) };
    case "shape":
      return {
        ...thing,
        moves: thing.moves.map(({ of, dial, by }) => ({
          of: link(of),
          ...(typeof dial === "object" ? { dial: { sends: link(dial.sends) } } : dial ? { dial } : {}),
          by,
        })),
      };
    case "section":
      return {
        ...thing,
        parts: thing.parts.map((part) => ({
          ...part,
          stretches: part.stretches.map((each) => ({ ...each, plays: each.plays && link(each.plays) })),
          through: part.through.map(link),
        })),
      };
    case "kit":
      return { ...thing, sounds: thing.sounds.map(link) };
    case "sound":
      return {
        ...thing,
        hears: thing.hears.map((layer) => ({ ...layer, of: link(layer.of) })),
        through: thing.through.map(link),
        loudness: link(thing.loudness),
      };
    case "wave": {
      const { bend, shake } = thing;
      return {
        ...thing,
        ...(bend ? { bend: { ...bend, by: link(bend.by) } } : {}),
        ...(shake
          ? { shake: { ...shake, by: link(shake.by), ...(shake.fades ? { fades: link(shake.fades) } : {}) } }
          : {}),
      };
    }
    case "filter":
      return thing.sweep ? { ...thing, sweep: { ...thing.sweep, by: link(thing.sweep.by) } } : thing;
    case "strip":
      return {
        ...thing,
        hears: thing.hears.map(link),
        through: thing.through.map(link),
        sends: thing.sends.map(({ to, level }) => ({ to: link(to), level })),
      };
    case "compressor":
      return thing.by === undefined ? thing : { ...thing, by: link(thing.by) };
    case "noise":
    case "envelope":
    case "drive":
    case "room":
    case "echo":
      return thing;
  }
}

/**
 * What each thing points at, and what points at it. A melody needs its sound, and a section what it plays.
 * A shape and what it moves can each do without the other, and so can a compressor and what pushes it. A strip is there for the sounds it hears, not they for it.
 */
const links = once((song: Song) => {
  const needs = new Map<Id, Set<Id>>(song.things.map((thing) => [thing.id, new Set()]));
  const users = new Map<Id, Set<Id>>(song.things.map((thing) => [thing.id, new Set()]));
  for (const { from, to, verb } of wires(song)) {
    if (verb === "moves" || verb === "out" || verb === "pushes") continue;
    const [user, used] = verb === "plays" || verb === "sends" ? [from, to] : [to, from];
    needs.get(user)!.add(used);
    users.get(used)!.add(user);
  }
  return { needs, users };
});
export function needs(song: Song, id: Id): Id[] {
  return [...links(song).needs.get(id) ?? []];
}
export function users(song: Song, id: Id): Id[] {
  return [...links(song).users.get(id) ?? []];
}

/** The shapes that move a thing. */
export function shapesOn(song: Song, id: Id): Shape[] {
  return movers(song).get(id) ?? [];
}
const movers = once((song: Song): ReadonlyMap<Id, Shape[]> => {
  const all = new Map<Id, Shape[]>();
  for (const thing of song.things) {
    if (thing.kind !== "shape") continue;
    for (const of of new Set(thing.moves.map(({ of }) => of))) all.set(of, [...all.get(of) ?? [], thing]);
  }
  return all;
});

/** The compressors that go by a sound or a kit. */
export function pushedOf(song: Song, id: Id): Compressor[] {
  return song.things.filter((each) => each.kind === "compressor").filter(({ by }) => by === id);
}

/** The closest sounds a thing is part of, by whatever way it gets there. */
export function soundsOf(song: Song, id: Id): Id[] {
  if (find(song, id)?.kind === "sound") return [id];
  return [...new Set(users(song, id).flatMap((user) => soundsOf(song, user)))];
}

/** Every sound that runs a thing, from the closest to the ones they're part of. */
export function runsIn(song: Song, id: Id): Id[] {
  const found = new Set(soundsOf(song, id));
  // A set visits what's added to it on the way, so this reaches everything.
  for (const each of found) {
    for (const user of users(song, each)) if (get(song, user).kind === "sound") found.add(user);
  }
  return [...found];
}

/**
 * What keeps each thing to itself: the closest sound or kit that all its uses go through.
 * A wave two drums share belongs to their kit. Anything used more widely belongs to nobody,
 * and keeps whatever only it needs, like the envelope that opens a shared filter.
 * An effect that one section or strip uses belongs to that one. A drum that pushes a compressor is out in the open.
 */
export const keepers = once((song: Song): ReadonlyMap<Id, Id> => {
  const known = new Map<Id, readonly Id[]>();
  /** Every sound and kit that all of a thing's uses go through, closest first. */
  const through = (id: Id): readonly Id[] => {
    const already = known.get(id);
    if (already) return already;
    const uses = [...users(song, id), ...pushedOf(song, id).map((each) => each.id)];
    const [first = [], ...others] = uses.map((user) => {
      const { kind } = get(song, user);
      return kind === "sound" || kind === "kit" ? [user, ...through(user)] : through(user);
    });
    const all = first.filter((each) => others.every((other) => other.includes(each)));
    known.set(id, all);
    return all;
  };
  return new Map(song.things.flatMap((thing): [Id, Id][] => {
    const [user, ...others] = users(song, thing.id);
    if (isEffect(thing)) return user && !others.length ? [[thing.id, user]] : [];
    if (thing.kind !== "sound" && !isMaking(thing)) return [];
    const keeper = through(thing.id)[0] ?? (isMaking(thing) && !others.length ? user : undefined);
    return keeper ? [[thing.id, keeper]] : [];
  }));
});

/** The rings in the open sky that these are, or are kept by. */
export function outermost(song: Song, ids: readonly Id[]): Id[] {
  const mine = keepers(song);
  const out = (id: Id): Id => mine.has(id) ? out(mine.get(id)!) : id;
  return [...new Set(ids.map(out))];
}

/** What a sound or a kit keeps to itself, in the order it runs. What moves something comes straight after it. */
export function kept(song: Song, id: Id): Id[] {
  const mine = keepers(song), seen = new Set<Id>();
  const look = (at: Id) => {
    for (const each of needs(song, at)) {
      if (seen.has(each)) continue;
      seen.add(each);
      look(each);
    }
  };
  look(id);
  return [...seen].filter((each) => mine.get(each) === id);
}

/** A section as it plays on one visit, or everywhere when no visit is given. */
export function sectionOn(section: Section, visit?: Visit): Section {
  return visit ? { ...section, parts: section.parts.map((part) => partOn(part, visit)) } : section;
}

/** Whether one visit has a mix of its own for a part. */
export function remixed(part: Part, visit: Visit): boolean {
  const { level, through } = visit.changes[part.id] ?? {};
  return level !== undefined || through !== undefined;
}

/** How a part plays on one visit, or everywhere when no visit is given. */
export function partOn(part: Part, visit?: Visit): Part {
  const change = visit?.changes[part.id];
  return change ? { ...part, ...change } : part;
}
