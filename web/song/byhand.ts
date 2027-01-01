// What you hear when you play something by hand. It goes the way it would in the song, as loud as it's written. How
// loud a part is in a section doesn't count, and nor does it when you hear a thing by itself.
import { heardAs } from "./edit.ts";
import { outOn, stripAround, stripOf } from "./mixing.ts";
import {
  type Effect,
  find,
  get,
  type Id,
  isPlayed,
  type PartId,
  type Played,
  playedBy,
  sectionOn,
  type Song,
  soundOf,
  soundsOf,
  type VisitId,
} from "./model.ts";
import { pitch } from "./pitch.ts";
import { effects } from "./plan.ts";
import { byItself } from "./playing.ts";
import { DRUM, type Strike, strikes } from "./strikes.ts";
import { firstThrough, playersOf, usual } from "./ways.ts";

/** The way a sound goes: through these, and out on that strip. */
export interface Way {
  readonly sound: Id;
  readonly through: readonly Effect[];
  readonly out: Id | null;
}

/** Notes that begin together, and the way they go. */
export interface Press extends Way {
  readonly piece: number;
  readonly pitches: readonly number[];
  readonly force: number;
}

/** The same, for as long as it takes to hear what they're like. */
export interface ByHand extends Press {
  readonly seconds: number;
}

type Note = Pick<Strike, "pitch" | "force" | "piece">;
/** How long you hold a note and a chord, in seconds. */
const NOTE = 0.32, CHORD = 0.9;
/** How hard you play a sound to hear what it's like. */
const FORCE = 0.75;

/** What sounds when you play something by hand, and what that goes through. */
interface Playable {
  readonly sound: Id;
  readonly through: readonly Id[];
  /** Which piece of a kit it is, and how many octaves up it's usually played. Nothing says how high a drum is. */
  readonly piece: number;
  readonly octave: number | null;
}

/** Notes played together. */
function press(
  song: Song,
  { sound, through }: Pick<Playable, "sound" | "through">,
  notes: readonly [Note, ...Note[]],
): Press {
  const [{ piece, force }] = notes;
  return {
    sound,
    piece,
    force,
    pitches: notes.map(({ pitch }) => pitch),
    through: effects(song, through),
    out: (stripOf(song, sound, piece) ?? stripAround(song, sound))?.id ?? null,
  };
}

/** The same, let go of by itself. */
const play = (...[song, by, notes]: Parameters<typeof press>): ByHand => ({
  ...press(song, by, notes),
  seconds: notes.length > 1 ? CHORD : NOTE,
});

/** A material plays through its own sound and whatever the song usually puts it through. */
function playableOf(song: Song, id: Id): Playable {
  const thing = get(song, id, isPlayed), through = usual(song, heardAs(song, id).id);
  return { sound: soundOf(song, thing), through, piece: 0, octave: octaveOf(song, thing) };
}

/** How many octaves up a material is written, unless it's drums. */
function octaveOf(song: Song, thing: Played): number | null {
  return thing.kind === "beat"
    ? null
    : (thing.kind === "follow" ? get(song, thing.phrase, "phrase") : thing).octave;
}

/** The notes of a material. */
const playOn = (song: Song, id: Id, notes: readonly [Note, ...Note[]]): ByHand =>
  play(song, playableOf(song, id), notes);

/** A note where you're pointing in a melody, or a hit on one drum of a beat, whether or not one is written there. */
export function noteOn(song: Song, id: Id, row: number, force: number, alter = 0): ByHand {
  const thing = get(song, id, isPlayed);
  if (thing.kind === "beat") return playOn(song, id, [{ pitch: DRUM, force, piece: row }]);
  return playOn(song, id, [{ pitch: pitch(song, row, octaveOf(song, thing)!) + alter, force, piece: 0 }]);
}

/** Something that's written in a material, as the song plays it. */
export const strikeOn = (song: Song, id: Id, strike: Strike): ByHand => playOn(song, id, [strike]);

/** One of the chords in some chords. */
export function chordOn(song: Song, id: Id, index: number): ByHand {
  const [first, ...rest] = strikes(song, id).filter(({ note }) => note === index);
  return playOn(song, id, [first!, ...rest]);
}

/**
 * What you'd play at a thing. An effect is heard on the first thing that goes through it, a strip on the first that
 * comes out there, and a piece of a sound in the first sound it's in. Nothing sounds if it isn't part of any.
 */
function playableAt(song: Song, id: Id): Playable | undefined {
  const thing = find(song, id);
  if (!thing) return undefined;
  if (isPlayed(thing)) return playableOf(song, id);
  const { strip } = byItself(song, { thing: id });
  if (strip) {
    const [first] = outOn(song, strip.id);
    return first &&
      { sound: soundOf(song, first.of), through: [], piece: first.piece, octave: octaveOf(song, first.of) };
  }
  const first = firstThrough(song, id);
  if (first) return { ...playableOf(song, first.of.id), through: first.through };
  const sound = thing.kind === "kit" ? id : soundsOf(song, id)[0];
  if (sound === undefined) return undefined;
  const player = find(song, playersOf(song, sound)[0]);
  return { sound, through: [], piece: 0, octave: player && isPlayed(player) ? octaveOf(song, player) : null };
}

/** The home note at a thing, in the range of whatever plays it. */
export function sampleOf(song: Song, id: Id): ByHand | undefined {
  const by = playableAt(song, id);
  return by && play(song, by, [{ pitch: homeOf(song, by), force: FORCE, piece: by.piece }]);
}

const homeOf = (song: Song, { octave }: Playable): number => octave === null ? DRUM : pitch(song, 0, octave);

/** Where a keyboard's drums begin, which is the lowest C on most. */
export const DRUMS = 36;

/** What the keys of a keyboard play at a thing. */
export interface Keys {
  /** The sound or kit they play. */
  readonly sound: Id;
  /** The key for the home note, which is about where to start. */
  readonly home: number;
  /** The drum on each key from a C up, if they play drums. */
  readonly drums: readonly Id[] | null;
}

export function keysAt(song: Song, id: Id): Keys | undefined {
  const by = playableAt(song, id);
  if (!by) return undefined;
  const drums = drumsOf(song, by);
  return { sound: by.sound, home: drums ? DRUMS : homeOf(song, by), drums };
}

function drumsOf(song: Song, { sound }: Playable): readonly Id[] | null {
  const thing = get(song, sound);
  return thing.kind === "kit" ? thing.sounds : null;
}

/**
 * Which drum a key plays. They start again at every C, or at every other one if there are too many for an octave,
 * so wherever your hands are the first isn't far away.
 */
export function drumOn({ length }: readonly Id[], key: number): number | null {
  const around = 12 * Math.ceil(length / 12), piece = (((key - DRUMS) % around) + around) % around;
  return piece < length ? piece : null;
}

/** What your keys play: a thing, and the part playing it, if you're at one in a section. */
export interface Subject {
  readonly thing: Id;
  readonly part: {
    readonly section: Id;
    readonly part: PartId;
    readonly visit: VisitId | undefined;
  } | null;
}

/** What a part goes through where you are, for as long as it still plays what you play. */
function throughIn(song: Song, { thing, part: at }: Subject): readonly Id[] | undefined {
  const section = at && find(song, at.section);
  if (section?.kind !== "section") return undefined;
  const { parts } = sectionOn(section, song.visits.find(({ id }) => id === at!.visit));
  const part = parts.find(({ id }) => id === at!.part);
  return part && playedBy(part).includes(thing) ? part.through : undefined;
}

/** A key pressed. It plays any note, in the song's key or not. In a section it goes the way the part does there. */
export function keyOn(song: Song, subject: Subject, key: number, force: number): Press | undefined {
  const usually = playableAt(song, subject.thing);
  if (!usually) return undefined;
  const by = { ...usually, through: throughIn(song, subject) ?? usually.through };
  const drums = drumsOf(song, by);
  if (!drums) return press(song, by, [{ pitch: key, force, piece: 0 }]);
  const piece = drumOn(drums, key);
  return piece === null ? undefined : press(song, by, [{ pitch: DRUM, force, piece }]);
}
