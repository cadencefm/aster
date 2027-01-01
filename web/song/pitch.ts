// Degrees, pitches and their names. A song's key is the only place they meet.
import type { Chord, Follow, Scale, Song } from "./model.ts";
import { keysOf } from "./records.ts";

const intervals: Record<Scale, readonly number[]> = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
};
export const scales = keysOf(intervals);

type Key = Pick<Song, "tonic" | "scale">;

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** MIDI pitch of a degree. The tonic at degree 0 sits near middle C. */
export function pitch(key: Key, degree: number, octave = 0): number {
  const base = 60 + (key.tonic > 6 ? key.tonic - 12 : key.tonic);
  return base + 12 * (Math.floor(degree / 7) + octave) + intervals[key.scale][mod(degree, 7)]!;
}

const letters = ["C", "D", "E", "F", "G", "A", "B"];
const naturals = [0, 2, 4, 5, 7, 9, 11];
const sharpish = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "G♯", "A", "B♭", "B"];
const flattish = ["C", "D♭", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];

export function tonicName(key: Key): string {
  return (key.scale === "minor" || key.scale === "dorian" ? sharpish : flattish)[key.tonic]!;
}

/** Spell a degree with the letter it has in this key, so D major has F♯ and never G♭. */
export function noteName(key: Key, degree: number, octave?: number, alter = 0): string {
  const index = mod(letters.indexOf(tonicName(key)[0]!) + degree, 7);
  const sounding = pitch(key, degree, octave ?? 0) + alter;
  const off = mod(sounding - naturals[index]! + 6, 12) - 6;
  const sign = off > 0 ? "♯".repeat(off) : "♭".repeat(-off);
  const height = octave === undefined ? "" : String(Math.round((sounding - off - naturals[index]!) / 12) - 1);
  return letters[index] + sign + height;
}

function quality(key: Key, root: number): "" | "m" | "°" | "+" {
  const third = pitch(key, root + 2) - pitch(key, root);
  const fifth = pitch(key, root + 4) - pitch(key, root);
  return fifth === 6 ? "°" : fifth === 8 ? "+" : third === 3 ? "m" : "";
}

export function chordName(key: Key, chord: Chord): string {
  return noteName(key, chord.root) + quality(key, chord.root) + (chord.seventh ? "7" : "");
}

export function chordNumeral(key: Key, chord: Chord): string {
  const numeral = ["I", "II", "III", "IV", "V", "VI", "VII"][mod(chord.root, 7)]!;
  const kind = quality(key, chord.root);
  return (kind === "m" || kind === "°" ? numeral.toLowerCase() : numeral) + (kind === "°" ? "°" : "");
}

/**
 * The degrees a chord sounds. Each tone takes its place in the same seven, so
 * notes two chords share stay where they are and the rest move by a step.
 */
export function chordTones(chord: Chord): number[] {
  const stack = chord.seventh ? [0, 2, 4, 6] : [0, 2, 4];
  return stack.map((third) => mod(chord.root + third + 2, 7) - 2).sort((a, b) => a - b);
}

/** Where a phrase's degree lands while a chord is sounding. */
export function through(how: Follow["how"], degree: number, chord: Chord): number {
  if (how === "move") return degree + chord.root;
  const tones = new Set(chordTones(chord).map((tone) => mod(tone, 7)));
  for (const step of [0, -1, 1, -2, 2]) if (tones.has(mod(degree + step, 7))) return degree + step;
  return degree;
}
