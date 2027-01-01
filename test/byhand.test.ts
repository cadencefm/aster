import assert from "node:assert/strict";
import {
  type ByHand,
  chordOn,
  drumOn,
  keyOn,
  keysAt,
  noteOn,
  sampleOf,
  strikeOn,
  type Subject,
} from "../web/song/byhand.ts";
import { removePart } from "../web/song/edit.ts";
import { addEffect, takeOff, wherePlayed } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { find, get, type Id, isEffect, isPlayed, type Song, soundOf } from "../web/song/model.ts";
import { comeOutAlone, onlyThrough, stripFor, strips } from "../web/song/mixing.ts";
import { plan } from "../web/song/plan.ts";
import { playsThrough } from "../web/song/playing.ts";
import { strikes } from "../web/song/strikes.ts";
import { spotsOf } from "../web/song/visits.ts";

const song = firstLight();
const all = <K extends string>(kind: K) => song.things.filter((each) => each.kind === kind);

/** What the song itself does with a material's notes: how they're played, and the way they go. */
function inSong(song: Song, id: Id) {
  const { tracks, cues, lanes } = plan(song, { thing: id });
  return cues.map(({ track, pitch, force, piece }) => {
    const { sound, out, through } = tracks[track]!;
    return { sound, pitch, force, piece, out: out === null ? null : lanes[out]!.id, through };
  });
}

/** The same, for notes played by hand. */
const byHand = ({ pitches, seconds: _, ...rest }: ByHand) => pitches.map((pitch) => ({ ...rest, pitch }));

Deno.test("what's written in a material sounds the same by hand as it does in the song", () => {
  const played = song.things.filter(isPlayed);
  assert.ok(played.length > 3);
  for (const { id, kind } of played) {
    const wanted = inSong(song, id);
    for (const strike of strikes(song, id)) {
      const [note] = byHand(strikeOn(song, id, strike));
      assert.ok(
        wanted.some((each) => JSON.stringify(sorted(each)) === JSON.stringify(sorted(note!))),
        `${kind} ${id}: ${JSON.stringify(note)}`,
      );
    }
  }
});

const sorted = (each: object) => Object.entries(each).toSorted(([a], [b]) => a.localeCompare(b));

Deno.test("a chord you press has every note it has in the song, as loud", () => {
  const [chords] = all("chords"), { id } = chords!;
  get(song, id, "chords").chords.forEach((_, index) => {
    const written = strikes(song, id).filter(({ note }) => note === index);
    const { pitches, force, seconds } = chordOn(song, id, index);
    assert.deepEqual(pitches, written.map(({ pitch }) => pitch));
    assert.ok(pitches.length > 2);
    // There's more in a chord to listen to than in one note.
    assert.ok(seconds > 2 * strikeOn(song, id, written[0]!).seconds);
    assert.deepEqual(new Set(written.map((each) => each.force)), new Set([force]));
  });
});

Deno.test("a note in a melody that follows chords is played in the melody's range", () => {
  const follows = all("follow").map(({ id }) => get(song, id, "follow"));
  const notes = follows.map(({ id, phrase }) => {
    const [[note], [sharp]] = [0, 1].map((alter) => noteOn(song, id, 0, 0.5, alter).pitches) as [
      [number],
      [number],
    ];
    assert.equal(note, noteOn(song, phrase, 0, 0.5).pitches[0]);
    assert.equal(sharp, note + 1);
    return note;
  });
  assert.ok(new Set(notes).size > 1, "they aren't all in the same range");
});

Deno.test("a sound is heard in the range of what plays it", () => {
  const notes = song.things.filter((each) => each.kind === "phrase").map(({ id, sound }) => {
    const [note] = sampleOf(song, sound)!.pitches;
    assert.equal(note, noteOn(song, id, 0, 0.5).pitches[0]);
    return note;
  });
  assert.ok(new Set(notes).size > 1, "they aren't all in the same range");
});

Deno.test("everything that makes or changes a sound can be heard by itself", () => {
  const voicing = song.things.filter((each) =>
    isEffect(each) || ["sound", "kit", "wave", "noise", "filter", "envelope", "strip"].includes(each.kind)
  );
  assert.ok(voicing.length > 10);
  for (const { id, kind } of voicing) {
    const heard = sampleOf(song, id);
    assert.ok(heard, `${kind} ${id}`);
    assert.ok(["sound", "kit"].includes(find(song, heard.sound)!.kind), `${kind} ${id}`);
    assert.notEqual(heard.out, null, `${kind} ${id} comes out somewhere`);
  }
});

Deno.test("a strip, or an effect on one, is heard on something that comes out there", () => {
  const { sounds } = get(song, all("kit")[0]!.id, "kit");
  // Every drum gets a strip to itself, one after another.
  const apart = sounds.reduce((next, drum) => comeOutAlone(next, drum).song, song);
  assert.ok(strips(apart).length > strips(song).length + 1);
  for (const { id, name } of strips(apart)) {
    const on = onlyThrough(apart, id), made = addEffect(apart, [{ strip: id }]);
    for (const heard of [sampleOf(apart, id), sampleOf(made.song, made.id)]) {
      // With all its drums somewhere else, nothing comes out on the kit's own.
      if (name === "Kit") assert.equal(heard, undefined);
      else assert.ok(on.has(heard!.out!), `${name}: ${heard!.out}`);
    }
  }
});

Deno.test("a melody plays through its own sound, and not through the one its chords have", () => {
  const { id, phrase, chords } = get(song, all("follow")[0]!.id, "follow"), playing = { thing: id };
  const own = get(song, get(song, phrase, "phrase").sound, "sound");
  const other = get(song, get(song, chords, "chords").sound, "sound");
  assert.deepEqual([own.id, own.loudness].map((each) => playsThrough(song, playing, 1, each)), [true, true]);
  assert.deepEqual([other.id, other.loudness].map((each) => playsThrough(song, playing, 1, each)), [
    false,
    false,
  ]);
  assert.equal(playsThrough(song, { thing: chords }, 1, other.loudness), true, "until the chords play");
});

Deno.test("by hand, a note goes through what its part goes through", () => {
  const { id } = get(song, all("follow")[0]!.id, "follow"), { phrase } = get(song, id, "follow");
  const made = addEffect(song, wherePlayed(song, id));
  for (const each of [id, phrase]) {
    assert.deepEqual(noteOn(made.song, each, 0, 0.5).through.map((effect) => effect.id), [made.id]);
  }
  assert.deepEqual(sampleOf(made.song, made.id)!.through.map((effect) => effect.id), [made.id]);
  const strip = stripFor(made.song, soundOf(made.song, get(made.song, id, "follow")))!;
  assert.deepEqual(
    sampleOf(made.song, strip.id)!.through.map((effect) => effect.id),
    [made.id],
    "on its strip",
  );
});

Deno.test("in a section, a key goes the way the part does there, and on that visit", () => {
  const chords = all("chords")[0]!.id, [first, second] = wherePlayed(song, chords);
  assert.ok(first && second && first.section !== second.section);
  const made = addEffect(song, [second]),
    through = (at: Subject["part"], now = made.song) =>
      keyOn(now, { thing: chords, part: at }, 60, 1)!.through.map(({ id }) => id);
  const at = { ...second, visit: undefined };
  assert.deepEqual(through(at), [made.id]);
  assert.deepEqual(through({ ...first, visit: undefined }), []);
  assert.deepEqual(through(null), [], "by itself it goes the way it does where it's first played");
  const [visit] = spotsOf(song, second.section), index = visit!.index;
  const once = takeOff(made.song, made.id, [{ ...second, visit: index }]);
  assert.deepEqual(through({ ...at, visit: once.visits[index]!.id }, once), []);
  assert.deepEqual(through(at, once), [made.id]);
  assert.deepEqual(through(at, removePart(made.song, second.section, second.part)), [], "that part is gone");
});

Deno.test("a key at anything in the song sounds the way that thing does, at the note you press", () => {
  const places = [...song.things.map(({ id }) => id), ...strips(song).map(({ id }) => id)];
  const kinds = new Set<string>();
  for (const id of places) {
    const sample = sampleOf(song, id), keys = keysAt(song, id);
    assert.equal(keys === undefined, sample === undefined, id);
    if (!sample || !keys) continue;
    kinds.add(find(song, id)?.kind ?? "strip");
    const { seconds: _, ...wanted } = sample;
    const key = keys.drums ? keys.home + sample.piece : keys.home;
    assert.deepEqual(keyOn(song, { thing: id, part: null }, key, sample.force), wanted, id);
    if (keys.drums) continue;
    assert.deepEqual(keyOn(song, { thing: id, part: null }, key + 1, 1), {
      ...wanted,
      pitches: [key + 1],
      force: 1,
    }, id);
  }
  assert.ok(["phrase", "follow", "chords", "beat", "kit", "sound", "strip"].every((each) => kinds.has(each)));
});

Deno.test("there's a first drum on every C, and the next ones go up from there", () => {
  const few = ["Kick", "Snare", "Hat"] as Id[];
  assert.deepEqual([36, 37, 38, 39, 47, 48, 24, 0].map((key) => drumOn(few, key)), [
    0,
    1,
    2,
    null,
    null,
    0,
    0,
    0,
  ]);
  const many = Array.from({ length: 14 }, () => few[0]!);
  assert.deepEqual([36, 49, 50, 60, 12].map((key) => drumOn(many, key)), [0, 13, null, 0, 0]);
  const beat = all("beat")[0]!.id;
  assert.equal(keyOn(song, { thing: beat, part: null }, 36, 1)!.piece, 0);
  assert.equal(keyOn(song, { thing: beat, part: null }, 47, 1), undefined);
});
