import assert from "node:assert/strict";
import { degreeAt, HUB, on, outOf, RIM, spanOf, where, writtenIn } from "../web/sky/ring.ts";
import { addChord, addChords, addNote, addPhrase, emptySong, follow, shift } from "../web/song/edit.ts";
import { get, type Song } from "../web/song/model.ts";

Deno.test("a point on a ring reads back as the same turn and pitch", () => {
  const ring = { x: 40, y: 90, r: 270 }, span = { low: -5, high: 12 };
  for (const turn of [0, 0.125, 0.5, 0.9]) {
    for (const degree of [-5, 0, 7, 12]) {
      const back = where(ring, on(ring, turn, outOf(span, degree)));
      assert.ok(Math.abs(((back.turn - turn + 1.5) % 1) - 0.5) < 1e-9);
      assert.equal(degreeAt(span, back.out), degree);
    }
  }
});

Deno.test("adding notes to a tune that follows chords leaves the ring's spacing alone", () => {
  const chords = addChords(emptySong());
  let song = chords.song;
  for (const after of [0, 1, 2]) song = addChord(song, chords.id, after);
  const bass = addPhrase(song, "bass");
  const heard = follow(bass.song, bass.id, chords.id);
  song = heard.song;
  const span = () => spanOf(song, get(song, heard.id, "follow"), null);
  const before = span();
  for (const degree of [0, 4, 7]) {
    song = addNote(song, bass.id, { at: degree, degree, length: 1, force: 0.7 }).song;
    assert.deepEqual(span(), before);
  }
});

Deno.test("when all of a melody goes down while you're there, the ring makes room for it", () => {
  const { song, id } = addPhrase(emptySong()), phrase = (song: Song) => get(song, id, "phrase");
  const written = addNote(song, id, { at: 0, degree: 0, length: 1, force: 0.7 }).song;
  const range = writtenIn(written, phrase(written)), before = spanOf(written, phrase(written), range);
  const lower = shift(written, id, [0], { up: -8 }).song;
  assert.deepEqual(spanOf(lower, phrase(lower), range), { low: before.low - 7, high: before.high });
});

Deno.test("notes past the last ring are in order, clear of the middle and the rim", () => {
  const span = { low: -2, high: 9 }, outs = Array.from({ length: 60 }, (_, i) => outOf(span, i - 25));
  assert.ok(outs.every((out, i) => i === 0 || out > outs[i - 1]!));
  assert.ok(outs[0]! > HUB && outs.at(-1)! < RIM);
});
