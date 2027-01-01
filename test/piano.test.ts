import assert from "node:assert/strict";
import { keyOn } from "../web/song/byhand.ts";
import { emptySong, remove } from "../web/song/edit.ts";
import { addEffect, wherePlayed } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { get, type Id, playedBy } from "../web/song/model.ts";
import { heard, listened } from "../web/page/midi.ts";
import { TestDesk } from "./desk.ts";

const song = firstLight(), idOf = (kind: string) => song.things.find((each) => each.kind === kind)!.id;
const [chords, beat, section] = ["chords", "beat", "section"].map(idOf) as [Id, Id, Id];
const pitches = ({ held }: TestDesk) => [...held.values()].flatMap((each) => each.pitches);

Deno.test("your keys play the ring you're at, and go on playing it while you look at the sky", () => {
  const desk = new TestDesk(song, { near: beat });
  assert.equal(desk.piano.plays, beat);
  desk.go(null);
  assert.equal(desk.piano.plays, beat);
  desk.piano.press("here", 36, 1);
  assert.deepEqual([...desk.held.values()], [keyOn(song, beat, 36, 1)]);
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

Deno.test("a key you hold follows the song as it changes, and you can let go of it whatever becomes of it", () => {
  const desk = new TestDesk(song, { near: chords });
  const warm = () => desk.book.change((song) => addEffect(song, wherePlayed(song, chords)).song);
  warm();
  assert.equal(desk.steered.length, 0, "there's nothing to follow until you hold something");
  desk.piano.press("here", 60, 1);
  warm();
  assert.deepEqual(desk.steered, [keyOn(desk.book.song, chords, 60, 1)]);
  assert.notDeepEqual(desk.steered, [...desk.held.values()]);
  desk.book.change((song) => remove(song, chords));
  desk.piano.release("here", 60);
  assert.equal(desk.held.size, 0);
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

Deno.test("what a keyboard says is about a key or a pedal, or nothing to do with playing", () => {
  const all: [number[], ReturnType<typeof heard>][] = [
    [[0x90, 60, 127], { did: "press", channel: 0, key: 60, force: 1 }],
    [[0x99, 36, 1], { did: "press", channel: 9, key: 36, force: 1 / 127 }],
    [[0x90, 60, 0], { did: "release", channel: 0, key: 60 }],
    [[0x83, 60, 64], { did: "release", channel: 3, key: 60 }],
    [[0xb0, 64, 64], { did: "pedal", channel: 0, down: true }],
    [[0xb0, 64, 63], { did: "pedal", channel: 0, down: false }],
    [[0xb2, 123, 0], { did: "stop", channel: 2 }],
    [[0xb0, 120, 0], { did: "stop", channel: 0 }],
    [[0xb0, 1, 90], null],
    [[0xe0, 0, 64], null],
    [[0xf8], null],
    [[0xfe], null],
    [[], null],
  ];
  for (const [message, wanted] of all) assert.deepEqual(heard(message), wanted, String(message));
});

Deno.test("a keyboard with several ports is heard on the one for its keys, until you say otherwise", () => {
  const on = (names: string[], chosen = {}) =>
    listened(names.map((name) => ({ id: name, name })), chosen).filter((each) => each.on)
      .map(({ name }) => name);
  const mini = ["Minilab3 MIDI", "Minilab3 DIN THRU", "Minilab3 MCU/HUI", "Minilab3 ALV"];
  assert.deepEqual(on([...mini, "Digital Piano"]), ["Minilab3 MIDI", "Digital Piano"]);
  assert.deepEqual(on(["Interface DIN 1"]), ["Interface DIN 1"], "it's all there is");
  const [keys, thru] = mini as [string, string];
  assert.deepEqual(on(mini, { [keys]: false, [thru]: true }), [thru]);
});
