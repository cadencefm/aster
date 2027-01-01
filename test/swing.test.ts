import assert from "node:assert/strict";
import { feelOf, on, where } from "../web/sky/ring.ts";
import { addBeat, addPhrase, addSection, bringIn, emptySong, setHit, visit } from "../web/song/edit.ts";
import { read, write } from "../web/song/file.ts";
import { get, type Id, type Song } from "../web/song/model.ts";
import { put } from "../web/song/things.ts";
import { heads } from "../web/song/playing.ts";
import { plan } from "../web/song/plan.ts";
import { addShape } from "../web/song/shaping.ts";
import { heardAt, setSwing, swingOf, writtenAt } from "../web/song/swing.ts";

const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is ${b}`);

/** Four hits in a row, as a beat and as a five-step melody, together in one section. */
function song(): { song: Song; beat: Id; tune: Id; section: Id } {
  const drums = addBeat(emptySong()), melody = addPhrase(drums.song);
  let song = put(melody.song, { ...get(melody.song, drums.id, "beat"), hits: [] });
  for (const at of [0, 1, 2, 3]) song = setHit(song, drums.id, 0, at, true);
  const notes = [0, 1, 2, 3, 4].map((at) => ({ at, length: 1, degree: at, force: 0.7 }));
  song = put(song, { ...get(song, melody.id, "phrase"), steps: 5, notes });
  const section = addSection(song);
  song = bringIn(bringIn(section.song, section.id, drums.id), section.id, melody.id);
  return { song: visit(song, section.id, 0), beat: drums.id, tune: melody.id, section: section.id };
}

const starts = (song: Song, sound: Id) => {
  const { cues, tracks } = plan(song, "song");
  return cues.filter((cue) => tracks[cue.track]!.sound === sound).map((cue) => cue.at).slice(0, 7);
};

Deno.test("every second step of the song comes late, whatever length the ring is", () => {
  const made = song(), swung = { ...made.song, swing: 0.25 };
  const kit = get(swung, made.beat, "beat").sound, bell = get(swung, made.tune, "phrase").sound;
  assert.deepEqual(starts(swung, kit).slice(0, 4), [0, 1.25, 2, 3.25]);
  assert.deepEqual(starts(swung, bell), [0, 1.25, 2, 3.25, 4, 5.25, 6]);
  const { cues } = plan(swung, { thing: made.section });
  assert.ok(
    cues.every((cue) => cue.length > 0.7 && cue.length < 1.3),
    "a note still ends where the next begins",
  );
});

Deno.test("a ring can have its own swing, and goes back with the song when they match", () => {
  const made = song(), own = setSwing({ ...made.song, swing: 0.25 }, made.beat, 0);
  const kit = get(own, made.beat, "beat").sound, bell = get(own, made.tune, "phrase").sound;
  assert.deepEqual(starts(own, kit).slice(0, 4), [0, 1, 2, 3]);
  assert.equal(starts(own, bell)[1], 1.25);
  assert.deepEqual(read(write(own)), own);
  const again = setSwing(own, made.beat, 0.25);
  assert.equal("swing" in get(again, made.beat, "beat"), false);
  assert.equal(swingOf({ ...again, swing: 0.4 }, get(again, made.beat, "beat")), 0.4);
});

Deno.test("what you press is the step you see, and the hand is on it when you hear it", () => {
  const made = song(), swung = { ...made.song, swing: 1 / 3 }, beat = get(swung, made.beat, "beat");
  const ring = { x: 300, y: 200, r: 100, ...feelOf(swung, beat) };
  for (let step = 0; step < 16; step += 0.25) {
    near(writtenAt(heardAt(step, 1 / 3), 1 / 3), step);
    near(where(ring, on(ring, step / 16, 0.7)).turn * 16, step);
  }
  const quarter = on({ x: 300, y: 200, r: 100 }, (1 + 1 / 3) / 16, 1), drawn = on(ring, 1 / 16, 1);
  near(drawn.x, quarter.x);
  near(drawn.y, quarter.y);
  for (const cue of plan(swung, { thing: made.beat }).cues) {
    const written = heads(swung, { thing: made.beat }, cue.at).all.get(made.beat)!;
    near(written, Math.round(written));
  }
  // A shape is a line and not steps, so its hand goes round evenly.
  const shape = addShape(swung);
  for (const step of [0.5, 1.5]) {
    near(heads(shape.song, { thing: shape.id }, step).all.get(shape.id)!, step);
  }
  assert.deepEqual(
    feelOf(swung, get(swung, made.tune, "phrase")),
    {},
    "five steps swap over each time round",
  );
});
