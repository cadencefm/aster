// A song is a set of things. Each is written once and can play in many places.
// Wires are never stored: they are the references one thing makes to another.

/** Time is counted in steps. Four steps make a beat. */
export const STEPS_PER_BEAT = 4;
export const STEPS_PER_BAR = 16;

export type Id = string;

/** Where a thing rests in the sky. Opening a neighbour never changes it. */
export interface Place {
  readonly x: number;
  readonly y: number;
}

interface Named {
  readonly id: Id;
  readonly name: string;
  readonly at: Place;
}

/** Degree 0 is the tonic, 7 the tonic an octave up. Negative degrees go below it. */
export interface Note {
  readonly at: number;
  readonly degree: number;
  readonly length: number;
  readonly force: number;
}

export interface Phrase extends Named {
  readonly kind: "phrase";
  readonly steps: number;
  readonly octave: number;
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
  readonly hits: readonly Hit[];
  readonly sound: Id;
}

export type Wave = "sine" | "triangle" | "saw" | "square";

/**
 * One stage of a sound. A stage can only listen to stages listed before it, so
 * a patch always has an order to run in.
 */
export type Stage =
  | {
    readonly kind: "wave";
    readonly wave: Wave;
    readonly ratio: number;
    readonly cents: number;
    readonly level: number;
    /** Semitones added to the pitch as the envelope opens. */
    readonly bend?: { readonly by: number; readonly semitones: number };
    /** Another wave that shakes this one's phase, in radians. */
    readonly shake?: { readonly by: number; readonly depth: number };
  }
  | { readonly kind: "noise"; readonly level: number }
  | {
    readonly kind: "envelope";
    readonly rise: number;
    readonly fall: number;
    readonly hold: number;
    readonly tail: number;
  }
  | {
    readonly kind: "filter";
    readonly pass: "low" | "high" | "band";
    readonly cutoff: number;
    readonly peak: number;
    /** 1 keeps the filter in step with the note's pitch. */
    readonly track: number;
    /** Octaves the cutoff opens for a hard note compared with a soft one. */
    readonly touch: number;
    readonly hears: readonly number[];
    readonly sweep?: { readonly by: number; readonly octaves: number };
  }
  | { readonly kind: "level"; readonly hears: readonly number[]; readonly by: number };

export interface Patch {
  readonly stages: readonly Stage[];
  /** A ringing sound runs its course. Otherwise it is released when the note ends. */
  readonly rings: boolean;
}

export interface Piece {
  readonly name: string;
  readonly patch: Patch;
}

/** A pitched sound has one piece. A kit has one for each drum. */
export interface Sound extends Named {
  readonly kind: "sound";
  readonly pieces: readonly Piece[];
}

export interface Part {
  readonly id: Id;
  readonly plays: Id;
  readonly level: number;
  readonly side: number;
  readonly room: number;
  readonly echo: number;
  readonly octave: number;
  readonly silent: boolean;
}

export interface Section extends Named {
  readonly kind: "section";
  readonly bars: number;
  readonly parts: readonly Part[];
}

/** What one visit does differently. Anything left out comes from the section. */
export interface Change {
  readonly silent?: boolean;
  readonly octave?: number;
}

export interface Visit {
  readonly id: Id;
  readonly section: Id;
  readonly changes: Readonly<Record<Id, Change>>;
}

export type Material = Phrase | Chords | Follow | Beat;
export type Thing = Material | Sound | Section;
export type Kind = Thing["kind"];

export type Scale = "major" | "minor" | "dorian" | "lydian" | "mixolydian";

export interface Song {
  readonly name: string;
  readonly tempo: number;
  readonly tonic: number;
  readonly scale: Scale;
  readonly level: number;
  /** Seconds the room takes to fall by 60 dB. */
  readonly room: number;
  /** Steps between echoes. */
  readonly echo: number;
  readonly things: readonly Thing[];
  readonly visits: readonly Visit[];
}

export const limits = {
  steps: [1, 128],
  bars: [1, 32],
  tempo: [40, 220],
  degree: [-10, 21],
  octave: [-3, 3],
  root: [-3, 3],
  chords: 32,
  notes: 512,
  parts: 12,
  visits: 64,
  things: 256,
  name: 40,
} as const;

export function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

export function find(song: Song, id: Id): Thing | undefined {
  return song.things.find((thing) => thing.id === id);
}

/** Look up a reference that a valid song always resolves. */
export function get<K extends Kind>(song: Song, id: Id, kind: K): Extract<Thing, { kind: K }> {
  const thing = find(song, id);
  if (thing?.kind !== kind) throw new Error(`${id} is not a ${kind} in this song.`);
  return thing as Extract<Thing, { kind: K }>;
}

export function isMaterial(thing: Thing): thing is Material {
  return thing.kind !== "sound" && thing.kind !== "section";
}

export function sections(song: Song): Section[] {
  return song.things.filter((thing) => thing.kind === "section");
}

/** The sound a material is heard through. A follow borrows its phrase's. */
export function soundOf(song: Song, material: Material): Id {
  return material.kind === "follow" ? get(song, material.phrase, "phrase").sound : material.sound;
}

export interface Wire {
  readonly from: Id;
  readonly to: Id;
  /** Reads from `from` to `to`: "Melody goes into Follow". */
  readonly verb: "tune" | "chords" | "plays" | "in";
}

export function wires(song: Song): Wire[] {
  return song.things.flatMap((thing): Wire[] => {
    switch (thing.kind) {
      case "phrase":
      case "beat":
      case "chords":
        return [{ from: thing.id, to: thing.sound, verb: "plays" }];
      case "follow":
        return [
          { from: thing.phrase, to: thing.id, verb: "tune" },
          { from: thing.chords, to: thing.id, verb: "chords" },
        ];
      case "section":
        return [...new Set(thing.parts.map((part) => part.plays))]
          .map((id) => ({ from: id, to: thing.id, verb: "in" }));
      case "sound":
        return [];
    }
  });
}

/** How a part plays on one visit, or everywhere when no visit is given. */
export function partOn(part: Part, visit?: Visit): Part {
  return visit ? { ...part, ...visit.changes[part.id] } : part;
}
