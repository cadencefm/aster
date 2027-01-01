import assert from "node:assert/strict";
import { reach } from "../web/desk/words.ts";
import { choose } from "../web/sky/chosen.ts";
import { emptySong, remove, visit } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { CORE, get, type Id, limits } from "../web/song/model.ts";
import { strikes } from "../web/song/strikes.ts";
import { spots } from "../web/song/visits.ts";
import { listen, opens, turn } from "./browser.ts";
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

Deno.test("when a song can't hold any more visits, playing a section again says so and leaves you where you are", () => {
  const other = song.things.findLast((each) => each.kind === "section")!.id;
  let full = song;
  while (full.visits.length < limits.visits) full = visit(full, section, full.visits.length);
  for (const near of [section, other]) {
    const desk = new TestDesk(full, { near }), { look } = desk;
    desk.choosing.press("up");
    assert.equal(desk.book.song, full);
    assert.equal(desk.said.length, 1);
    assert.deepEqual([look.near, look.visit], [near, null]);
    reach(full, look);
  }
});

Deno.test("another song begins in its sky, all of it, with nothing playing", async () => {
  opens();
  const desk = new TestDesk(song, { near: section, item: 1 }), { look, layout, player, book } = desk;
  desk.settle();
  layout.zoom(2, layout.centre);
  desk.listening.toggle();
  await turn();
  listen(3);
  assert.ok(layout.moved && player.place > 0 && player.sounding.size > 0);
  book.begin(emptySong());
  assert.deepEqual([look.near, look.item, look.spot], [null, null, { x: 0, y: 0 }]);
  assert.ok(!layout.moved);
  assert.ok(player.stopped);
  assert.equal(player.place, 0);
  listen(0.1);
  assert.equal(player.sounding.size, 0);

  // Even one where everything has the same ids, and even if you were only looking at the sky more closely.
  for (const near of [section, null]) {
    desk.go(near);
    desk.settle();
    layout.zoom(2, layout.centre);
    assert.ok(layout.moved);
    book.begin({ ...song, name: `Another ${near}` });
    desk.settle();
    assert.deepEqual([look.near, layout.near, layout.moved], [null, null, false]);
  }
});

Deno.test("wherever you go, you arrive with nothing open, chosen or pointed at from where you were", async () => {
  opens();
  const desk = new TestDesk(song, { near: section, item: 0, bar: 1 }), { look, player } = desk;
  desk.choosing.press("up");
  desk.choosing.consider(0);
  const tried = desk.book.song;
  look.hover = phrase;
  desk.go(phrase);
  assert.ok(!desk.choosing.open);
  assert.ok(tried !== song && desk.book.song === song, "what you were trying has gone back");
  assert.deepEqual([look.near, look.item, look.bar, look.hover], [phrase, null, 0, null]);

  // The part you last heard by itself isn't where the song is.
  desk.listening.alone()!.act();
  await turn();
  desk.listening.alone()!.act();
  player.alone({ thing: phrase }, 0);
  player.pause();
  assert.notEqual(player.what, "song");
  desk.go(sound);
  assert.equal(player.what, "song");

  // At the core you're at the visit you're hearing.
  for (const { index, start } of spots(song)) {
    player.seek(start + 1);
    desk.go(CORE);
    assert.equal(look.item, index);
    desk.go(null);
  }
});

Deno.test("when you come back, you're as close to a ring as you were when you left", () => {
  assert.equal(new TestDesk(song).layout.closeness, 1);
  const before = new TestDesk(song, { near: section }),
    size = (desk: TestDesk) => desk.layout.ring(section)!.r;
  before.settle();
  const usual = size(before);
  before.layout.zoom(1.4, before.layout.centre);
  before.settle();
  before.leave();

  const after = new TestDesk(song, { near: section }, before.shelf);
  after.settle();
  assert.ok(Math.abs(size(after) - size(before)) < 1 && size(after) > 1.3 * usual);
});
