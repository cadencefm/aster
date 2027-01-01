import assert from "node:assert/strict";
import { choose } from "../web/sky/chosen.ts";
import { remove } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { CORE, get, type Id } from "../web/song/model.ts";
import { strikes } from "../web/song/strikes.ts";
import { TestDesk } from "./desk.ts";

const song = firstLight(), first = (kind: string): Id => song.things.find((each) => each.kind === kind)!.id;
const phrase = first("phrase"), section = first("section"), sound = first("sound");

Deno.test("Q goes back the way you came, as you were there, and then out to the sky", () => {
  const desk = new TestDesk(song);
  desk.go(CORE, { item: 1 });
  desk.go(section, { visit: 1 });
  desk.go(phrase);
  assert.equal(desk.came, section);
  desk.back();
  assert.deepEqual([desk.look.near, desk.look.visit], [section, 1]);
  desk.back();
  assert.equal(desk.look.near, CORE, "a visit is always chosen there, so it isn't in the way");
  desk.back();
  assert.equal(desk.look.near, null);
  assert.equal(desk.came, null);
});

Deno.test("after a long way round, Q still goes back, but not for ever", () => {
  const desk = new TestDesk(song), rings = song.things.slice(0, 40).map(({ id }) => id);
  for (const id of rings) desk.go(id);
  let back = 0;
  for (desk.back(); desk.look.near; desk.back()) assert.equal(desk.look.near, rings.at(-2 - back++));
  assert.equal(back, 24);
});

Deno.test("Q lets go of one thing at a time before it leaves", () => {
  const desk = new TestDesk(song, { near: section, item: 0 });
  desk.choosing.press("up");
  assert.ok(desk.choosing.open);
  desk.back();
  assert.ok(!desk.choosing.open);
  assert.equal(desk.look.item, 0);
  desk.back();
  assert.deepEqual([desk.look.near, desk.look.item], [section, null]);
  desk.go(phrase);
  desk.look.chosen = choose(song, get(song, phrase, "phrase"), strikes(song, phrase).slice(0, 1));
  desk.back();
  assert.deepEqual([desk.look.near, desk.look.chosen.notes], [phrase, []]);
  desk.back();
  assert.equal(desk.look.near, section);
});

Deno.test("a ring that has gone isn't somewhere to go back to", () => {
  const desk = new TestDesk(song, { near: phrase });
  desk.go(sound);
  desk.keep((song) => remove(song, phrase));
  desk.back();
  assert.equal(desk.look.near, null);
});

Deno.test("when the ring you're at goes, you're in the sky, and when it comes back you can go to it", () => {
  const desk = new TestDesk(song, { near: phrase });
  desk.keep((song) => remove(song, phrase));
  assert.equal(desk.look.near, null);
  desk.undo();
  desk.go(phrase);
  assert.equal(desk.look.near, phrase);
});

Deno.test("a stretch of rim you chose doesn't outlast an undo, and the notes in it do", () => {
  const desk = new TestDesk(song, { near: phrase }), thing = get(song, phrase, "phrase");
  desk.keep((song) => ({ ...song, tempo: 90 }));
  const slice = { from: 0, long: 8 }, chosen = choose(song, thing, strikes(song, phrase).slice(0, 2), slice);
  desk.look.chosen = chosen;
  desk.undo();
  assert.equal(desk.look.chosen.slice, null);
  assert.deepEqual(desk.look.chosen.notes, chosen.notes);
});

Deno.test("you can choose every note of what you're at, and nothing where there are none", () => {
  const desk = new TestDesk(song, { near: phrase });
  desk.settle();
  desk.chooseAll();
  assert.equal(desk.look.chosen.notes.length, get(song, phrase, "phrase").notes.length);
  desk.go(sound);
  desk.settle();
  desk.chooseAll();
  assert.equal(desk.look.chosen.notes.length, 0);
});
