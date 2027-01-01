import assert from "node:assert/strict";
import { keyOn, sampleOf } from "../web/song/byhand.ts";
import { emptySong, remove } from "../web/song/edit.ts";
import { addEffect, wherePlayed } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { get, type Id, playedBy, soundOf } from "../web/song/model.ts";
import { put } from "../web/song/things.ts";
import { TestDesk } from "./desk.ts";

const song = firstLight(), idOf = (kind: string) => song.things.find((each) => each.kind === kind)!.id;
const [chords, beat, section] = ["chords", "beat", "section"].map(idOf) as [Id, Id, Id];
const bass = song.things.find(({ name }) => name === "Bass")!.id;
const pitches = ({ held }: TestDesk) => [...held.values()].flatMap((each) => each.pitches);

Deno.test("your keys play the ring you're at, and go on playing it while you look at the sky", () => {
  const desk = new TestDesk(song, { near: beat });
  assert.equal(desk.piano.plays, beat);
  desk.go(null);
  assert.equal(desk.piano.plays, beat);
  desk.piano.press("here", 36, 1);
  assert.deepEqual([...desk.held.values()], [keyOn(song, { thing: beat, part: null }, 36, 1)]);
  desk.go(chords);
  assert.equal(desk.piano.plays, chords);
});

Deno.test("in a section your keys play what the part you chose plays there", () => {
  const { parts } = get(song, section, "section");
  assert.ok(parts.length > 2);
  parts.forEach((part, item) => {
    const desk = new TestDesk(song, { near: section, item, visit: 0 });
    assert.ok(playedBy(part).includes(desk.piano.plays!));
  });
  const last = { section, part: parts.at(-1)!.id };
  const desk = new TestDesk(addEffect(song, [{ ...last, visit: 0 }]).song, {
    near: section,
    item: parts.length - 1,
  });
  const through = () => {
    desk.piano.press("here", 60, 1);
    return [...desk.held.values()][0]!.through.length;
  };
  assert.equal(through(), 0);
  desk.look.visit = 0;
  assert.equal(through(), 1, "and with what it goes through on the visit you're at");
});

Deno.test("with nothing to play, a key says what to do about it", () => {
  const desk = new TestDesk(emptySong());
  desk.piano.press("here", 60, 1);
  assert.deepEqual([desk.held.size, desk.said.length, desk.piano.down.size], [0, 1, 0]);
});

Deno.test("the same key in two places is two keys, and a pedal holds only what's played beside it", () => {
  const desk = new TestDesk(song, { near: chords }), { piano } = desk;
  piano.press("a", 60, 1);
  piano.press("b", 60, 1);
  piano.release("a", 60);
  assert.deepEqual([pitches(desk), [...piano.down]], [[60], [60]]);
  piano.pedal("b", true);
  piano.press("a", 64, 1);
  piano.press("b", 67, 1);
  piano.release("a", 64);
  piano.release("b", 60);
  assert.deepEqual(pitches(desk), [60, 67]);
  // A key you've pressed again is under your finger again.
  piano.press("b", 60, 1);
  piano.release("b", 67);
  piano.pedal("b", false);
  assert.deepEqual(pitches(desk), [60]);
  piano.pedal("a", true);
  piano.press("a", 64, 1);
  piano.release("a", 64);
  piano.pedal("b", true);
  piano.pedal("b", false);
  assert.deepEqual(pitches(desk), [60, 64]);
  piano.letGo((from) => from === "a");
  assert.deepEqual(pitches(desk), [60]);
  piano.letGo((from) => from === "b");
  assert.deepEqual([pitches(desk), piano.down.size], [[], 0]);
});

Deno.test("everything you hold follows the song as it changes, wherever you were when you pressed it", () => {
  const desk = new TestDesk(song, { near: chords });
  const warm = (thing: Id) => desk.book.change((song) => addEffect(song, wherePlayed(song, thing)).song);
  const wanted = () =>
    new Map([[chords, "left 60"], [bass, "right 40"]].map(([thing, name]) => [
      name,
      keyOn(desk.book.song, { thing: thing as Id, part: null }, Number(name!.split(" ")[1]), 1),
    ]));
  warm(chords);
  assert.equal(desk.steered.length, 0, "there's nothing to follow until you hold something");
  desk.piano.press("left", 60, 1);
  desk.go(bass);
  desk.piano.press("right", 40, 1);
  desk.go(null);
  for (const thing of [chords, bass]) {
    warm(thing);
    assert.deepEqual(desk.steered.at(-1), wanted());
  }
  assert.deepEqual(desk.ended, []);
});

Deno.test("if what you hold is taken away you hear no more of it, and undo brings it back under your finger", () => {
  const desk = new TestDesk(song, { near: chords });
  desk.piano.press("here", 60, 1);
  desk.book.change((song) => remove(song, chords));
  assert.deepEqual([desk.held.size, desk.ended], [0, ["here 60"]]);
  desk.book.undo();
  assert.deepEqual(pitches(desk), [60]);
  desk.book.change((song) => remove(song, chords));
  desk.piano.release("here", 60);
  desk.book.undo();
  assert.equal(desk.held.size, 0);
});

Deno.test("while you hold a key you hear what you try and what you turn through it, and nothing else plays", () => {
  const sound = soundOf(song, get(song, chords, "chords")),
    hat = get(song, get(song, beat, "beat").sound, "kit");
  const desk = new TestDesk(song, { near: chords }),
    { choosing, look } = desk,
    heard = () => desk.heard.length;
  desk.piano.press("here", 60, 1);
  desk.go(sound);
  const before = [...desk.held.values()];
  assert.ok(choosing.offer("right"), "it can be another sound");
  look.offer!.choices.forEach(({ song }, i) => {
    choosing.consider(i);
    assert.deepEqual([...desk.held.values()].map(({ sound }) => sound), [
      soundOf(song, get(song, chords, "chords")),
    ]);
  });
  choosing.close();
  assert.deepEqual([...desk.held.values()], before);
  desk.preview(sampleOf(song, sound));
  assert.equal(heard(), 0);
  desk.preview(sampleOf(song, bass));
  assert.equal(heard(), 1, "another sound");
  desk.piano.release("here", 60);
  desk.preview(sampleOf(song, sound));
  assert.equal(heard(), 2, "nothing holds it any more");
  desk.go(beat);
  desk.piano.press("here", 36, 1);
  desk.preview(sampleOf(song, hat.sounds[0]!));
  assert.equal(heard(), 3, "a drum is soon over, however long you hold it");
});

Deno.test("if what you hold has another sound from now on, it begins again in that", () => {
  const other = soundOf(song, get(song, bass, "phrase")), desk = new TestDesk(song, { near: chords });
  desk.piano.press("here", 60, 1);
  desk.book.change((song) => put(song, { ...get(song, chords, "chords"), sound: other }));
  assert.deepEqual([...desk.held.values()].map(({ sound }) => sound), [other]);
  assert.deepEqual([desk.ended, desk.steered.length], [["here 60"], 0]);
});

Deno.test("when every finger comes up at once, the pedal still holds what you played", () => {
  const desk = new TestDesk(song, { near: chords }), { piano } = desk;
  piano.press("a", 60, 1);
  piano.press("b", 62, 1);
  piano.lift("a");
  assert.deepEqual(pitches(desk), [62]);
  piano.pedal("a", true);
  piano.press("a", 64, 1);
  piano.press("a", 67, 1);
  piano.lift("a");
  assert.deepEqual(pitches(desk), [62, 64, 67]);
  piano.pedal("a", false);
  assert.deepEqual(pitches(desk), [62]);
});

Deno.test("another song lets go of everything, and your keys don't play what you were at in the last one", () => {
  const desk = new TestDesk(song, { near: beat });
  desk.piano.pedal("here", true);
  desk.piano.press("here", 36, 1);
  desk.piano.release("here", 36);
  assert.equal(desk.held.size, 1);
  desk.book.begin({ ...song, name: "Another" });
  assert.equal(desk.held.size, 0);
  assert.notEqual(desk.piano.plays, beat);
  desk.piano.press("here", 62, 1);
  desk.piano.release("here", 62);
  assert.equal(desk.held.size, 0, "the pedal is up too");
});
