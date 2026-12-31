import assert from "node:assert/strict";
import { degreeAt, on, outOf, spanOf, where } from "../web/sky/ring.ts";
import { addChord, addChords, addNote, addPhrase, emptySong, follow } from "../web/song/edit.ts";
import { get } from "../web/song/model.ts";

const here = { x: 0, y: 0 };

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
  const chords = addChords(emptySong(), here);
  let song = chords.song;
  for (const after of [0, 1, 2]) song = addChord(song, chords.id, after);
  const bass = addPhrase(song, here, "bass");
  const heard = follow(bass.song, bass.id, chords.id);
  song = heard.song;
  const span = () => spanOf(song, get(song, heard.id, "follow"));
  const before = span();
  for (const degree of [0, 4, 7]) {
    song = addNote(song, bass.id, { at: degree, degree, length: 1, force: 0.7 }).song;
    assert.deepEqual(span(), before);
  }
});
