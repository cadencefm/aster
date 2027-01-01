// A small song to open and take apart. It's built with the same edits you have:
// one tune and one bass line written once, two sections, and the first section
// heard twice with one difference.
import {
  addBeat,
  addChords,
  addPhrase,
  addSection,
  andThen,
  bringIn,
  changePart,
  emptySong,
  follow,
  removePart,
  setHit,
  setHow,
  visit,
} from "./edit.ts";
import { type Chord, get, type Id, type Note, playedBy, type Song } from "./model.ts";
import { addNote } from "./edit.ts";
import { changeEffect } from "./effects.ts";
import { changeStrip, returns, sendTo, stripFor } from "./mixing.ts";
import { rename } from "./things.ts";

type Line = readonly (readonly [at: number, degree: number, length: number, force?: number])[];

function write(song: Song, id: Id, steps: number, line: Line): Song {
  const phrase = get(song, id, "phrase");
  let next: Song = {
    ...song,
    things: song.things.map((each) => each === phrase ? { ...phrase, steps } : each),
  };
  for (const [at, degree, length, force = 0.7] of line) {
    next = addNote(next, id, { at, degree, length, force } satisfies Note).song;
  }
  return next;
}

function harmonize(song: Song, id: Id, chords: readonly Chord[]): Song {
  return {
    ...song,
    things: song.things.map((each) => each.id === id ? { ...each, chords } as typeof each : each),
  };
}

export function firstLight(): Song {
  let song: Song = { ...emptySong("First light"), tempo: 92, tonic: 2, scale: "major" };
  let made = addChords(song);
  const chords = made.id;
  song = harmonize(made.song, chords, [
    { steps: 16, root: 0, seventh: true },
    { steps: 16, root: -2, seventh: true },
    { steps: 16, root: 3, seventh: true },
    { steps: 16, root: -3, seventh: false },
  ]);

  made = addPhrase(song);
  const tune = made.id;
  song = write(made.song, tune, 32, [
    [0, 4, 3, 0.8],
    [3, 5, 1, 0.55],
    [4, 4, 2, 0.65],
    [6, 2, 2, 0.6],
    [8, 1, 4, 0.7],
    [13, 2, 1, 0.5],
    [14, 4, 2, 0.65],
    [16, 7, 5, 0.85],
    [22, 6, 2, 0.6],
    [24, 4, 4, 0.7],
    [28, 2, 2, 0.55],
    [30, 1, 2, 0.5],
  ]);
  made = follow(song, tune, chords);
  const sung = made.id;
  song = setHow(made.song, sung, "bend");

  made = addPhrase(song, "bass");
  const bass = made.id;
  song = write(made.song, bass, 16, [
    [0, 0, 4, 0.85],
    [6, 0, 2, 0.6],
    [8, 7, 2, 0.65],
    [11, 4, 1, 0.5],
    [12, 4, 2, 0.65],
    [14, 0, 2, 0.6],
  ]);
  song = follow(song, bass, chords).song;

  made = addPhrase(song);
  const ripple = made.id;
  song = rename(
    write(made.song, ripple, 16, [
      [0, 7, 1, 0.5],
      [2, 9, 1, 0.4],
      [3, 11, 1, 0.5],
      [6, 9, 1, 0.4],
      [8, 14, 1, 0.55],
      [10, 11, 1, 0.4],
      [11, 9, 1, 0.45],
      [14, 11, 1, 0.4],
    ]),
    ripple,
    "Ripples",
  );
  made = follow(song, ripple, chords);
  const ripples = made.id;
  song = setHow(made.song, ripples, "bend");

  made = addBeat(song);
  const beat = made.id;
  song = made.song;
  for (const [at, force] of [[0, 0.95], [7, 0.55], [8, 0.8], [10, 0.7]] as const) {
    song = setHit(song, beat, 0, at, true, force);
  }
  for (const at of [4, 12]) song = setHit(song, beat, 1, at, true, 0.7);
  for (let at = 0; at < 16; at += 2) song = setHit(song, beat, 2, at, true, at % 4 ? 0.62 : 0.4);

  made = addSection(song);
  const dawn = made.id;
  song = rename(made.song, dawn, "Dawn");
  for (const plays of [chords, tune, bass, beat]) song = bringIn(song, dawn, plays);

  made = andThen(song, dawn);
  const rise = made.id;
  song = bringIn(rename(made.song, rise, "Rise"), rise, ripple);
  const parts = get(song, rise, "section").parts;
  const out = stripFor(song, get(song, ripple, "phrase").sound)!;
  song = sendTo(
    changeStrip(song, out.id, { side: 0.45, level: 0.5 }),
    out.id,
    returns(song).find(({ name }) => name === "Echo")!.id,
    0.45,
  );
  song = removePart(song, rise, parts.find((part) => playedBy(part).includes(sung))!.id);

  song = visit(song, dawn, 2);
  const drums = get(song, dawn, "section").parts.find((part) => playedBy(part).includes(beat))!;
  song = changePart(song, dawn, drums.id, { silent: true }, 0);
  // Everything's in a slightly bigger room than usual.
  const walls = song.things.find((each) => each.kind === "room")!;
  return changeEffect(song, walls.id, "room", { seconds: 2.8 });
}
