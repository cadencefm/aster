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
  type Song,
  soundOf,
  soundsOf,
  type Thing,
} from "./model.ts";
import { pitch } from "./pitch.ts";
import { effects } from "./plan.ts";
import { byItself } from "./playing.ts";
import { DRUM, type Strike, strikes } from "./strikes.ts";
import { firstThrough, playersOf, usual } from "./ways.ts";

export interface ByHand {
  readonly sound: Id;
  readonly piece: number;
  readonly pitches: readonly number[];
  readonly force: number;
  readonly seconds: number;
  /** The strip it comes out on, and what it goes through on the way. */
  readonly out: Id | null;
  readonly through: readonly Effect[];
}

type Note = Pick<Strike, "pitch" | "force" | "piece">;
/** How long you hold a note and a chord, in seconds. */
const NOTE = 0.32, CHORD = 0.9;
/** How hard you play a sound to hear what it's like. */
const FORCE = 0.75;

/** Notes played together through a sound. */
function play(song: Song, sound: Id, way: readonly Id[], notes: readonly [Note, ...Note[]]): ByHand {
  const [{ piece, force }] = notes;
  return {
    sound,
    piece,
    force,
    pitches: notes.map(({ pitch }) => pitch),
    seconds: notes.length > 1 ? CHORD : NOTE,
    through: effects(song, way),
    out: (stripOf(song, sound, piece) ?? stripAround(song, sound))?.id ?? null,
  };
}

/** The notes of a material, through its own sound and whatever the song usually puts it through. */
function playOn(song: Song, id: Id, notes: readonly [Note, ...Note[]]): ByHand {
  return play(song, soundOf(song, get(song, id, isPlayed)), usual(song, heardAs(song, id).id), notes);
}

/** A note where you're pointing in a melody, or a hit on one drum of a beat, whether or not one is written there. */
export function noteOn(song: Song, id: Id, row: number, force: number, alter = 0): ByHand {
  const thing = get(song, id, isPlayed);
  if (thing.kind === "beat") return playOn(song, id, [{ pitch: DRUM, force, piece: row }]);
  const { octave } = thing.kind === "follow" ? get(song, thing.phrase, "phrase") : thing;
  return playOn(song, id, [{ pitch: pitch(song, row, octave) + alter, force, piece: 0 }]);
}

/** Something that's written in a material, as the song plays it. */
export const strikeOn = (song: Song, id: Id, strike: Strike): ByHand => playOn(song, id, [strike]);

/** One of the chords in some chords. */
export function chordOn(song: Song, id: Id, index: number): ByHand {
  const [first, ...rest] = strikes(song, id).filter(({ note }) => note === index);
  return playOn(song, id, [first!, ...rest]);
}

/**
 * The home note through a sound, in the range of what uses it. An effect is heard on the first thing that goes
 * through it, a strip on the first that comes out there, and a piece of a sound in the first sound it's in.
 */
export function sampleOf(song: Song, id: Id): ByHand | undefined {
  const { strip } = byItself(song, { thing: id });
  if (strip) {
    const [first] = outOn(song, strip.id);
    return first && home(song, soundOf(song, first.of), first.piece, first.of, []);
  }
  const first = firstThrough(song, id);
  const sound = first ? soundOf(song, first.of) : find(song, id)?.kind === "kit" ? id : soundsOf(song, id)[0];
  if (sound === undefined) return undefined;
  return home(song, sound, 0, first?.of ?? find(song, playersOf(song, sound)[0]), first?.through ?? []);
}

/** The home note, in the range of whatever plays the sound. */
function home(song: Song, sound: Id, piece: number, by: Thing | undefined, way: readonly Id[]): ByHand {
  const player = by?.kind === "follow" ? get(song, by.phrase, "phrase") : by;
  const note = player?.kind === "phrase" || player?.kind === "chords" ? pitch(song, 0, player.octave) : DRUM;
  return play(song, sound, way, [{ pitch: note, force: FORCE, piece }]);
}
