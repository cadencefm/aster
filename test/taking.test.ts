import assert from "node:assert/strict";
import type { Act } from "../web/desk/option.ts";
import { choose } from "../web/sky/chosen.ts";
import { taking } from "../web/sky/taking.ts";
import { addPhrase, follow, remove, removeChord } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { neededBy } from "../web/song/making.ts";
import { CORE, find, get, type Id, type Song, users } from "../web/song/model.ts";
import { strikes } from "../web/song/strikes.ts";
import { TestDesk } from "./desk.ts";

const first = (song: Song, kind: string): Id => song.things.find((each) => each.kind === kind)!.id;

/** What X does here. It has to be something you can do. */
function act(desk: TestDesk): Act {
  const what = taking(desk);
  assert.ok(what && "act" in what, "there's something to take away");
  return what;
}

Deno.test("anything you can go to either comes out when you ask, or says why it stays", () => {
  const tune = addPhrase(firstLight()), { song } = follow(tune.song, tune.id, first(tune.song, "chords"));
  const went = new Set<number>();
  for (const thing of song.things) {
    const desk = new TestDesk(song, { near: thing.id }), what = taking(desk)!;
    if ("act" in what) {
      what.act();
      assert.equal(find(desk.book.song, thing.id), undefined, `${thing.name} is gone`);
      assert.notEqual(desk.look.near, thing.id, "and you're somewhere else");
      const others = song.things.length - desk.book.song.things.length - 1;
      const also = others ? ` and ${others} that needed it` : "";
      assert.deepEqual(desk.said, [`Removed ${thing.name}${also}. Undo brings it back.`]);
      went.add(others);
      desk.book.undo();
      assert.deepEqual(desk.book.song, song);
    } else assert.throws(() => remove(song, thing.id), { message: what.stays }, thing.name);
  }
  assert.ok(went.has(0) && went.has(1) && Math.max(...went) > 1, "alone, with one other, and with more");
});

Deno.test("what you chose inside a ring goes, and the ring stays", () => {
  const song = firstLight();
  const tune = first(song, "phrase"), chords = first(song, "chords"), section = first(song, "section");
  const { notes } = get(song, tune, "phrase"), [one, two] = strikes(song, tune);
  const some = new TestDesk(song, {
    near: tune,
    chosen: choose(song, get(song, tune, "phrase"), [one!, two!]),
  });
  const count = some.look.chosen.notes.length;
  assert.equal(act(some).label, `Remove ${count} notes`);
  act(some).act();
  assert.equal(get(some.book.song, tune, "phrase").notes.length, notes.length - count);
  assert.equal(act(some).label, "Remove", "nothing is chosen now, so it's the ring");

  const chord = new TestDesk(song, { near: chords, item: 1 });
  assert.equal(act(chord).label, "Remove chord");
  act(chord).act();
  const left = get(song, chords, "chords").chords.toSpliced(1, 1);
  assert.deepEqual(get(chord.book.song, chords, "chords").chords, left);

  while (get(chord.book.song, chords, "chords").chords.length > 1) act(chord).act();
  assert.deepEqual(taking(chord), { stays: "There has to be one chord to play." });
  assert.throws(() => removeChord(chord.book.song, chords, 0), {
    message: "There has to be one chord to play.",
  });

  const part = new TestDesk(song, { near: section, item: 0 }), { parts } = get(song, section, "section");
  assert.equal(act(part).label, "Remove part");
  act(part).act();
  assert.deepEqual(
    get(part.book.song, section, "section").parts.map(({ id }) => id),
    parts.slice(1).map(({ id }) => id),
  );
  assert.deepEqual([part.look.near, part.look.item], [section, 0], "you're at the next part");
  for (const _ of parts.slice(1)) act(part).act();
  assert.deepEqual([part.look.near, part.look.item], [section, null]);
});

Deno.test("taking out visits one after another ends with you back in the sky", () => {
  const desk = new TestDesk(firstLight(), { near: CORE, item: 2 });
  for (const [left, item] of [[2, 1], [1, 0], [0, null]] as const) {
    assert.equal(act(desk).label, "Remove visit");
    act(desk).act();
    assert.equal(desk.book.song.visits.length, left);
    assert.equal(desk.look.item, item);
  }
  assert.equal(desk.look.near, null);
  assert.equal(taking(desk), null);
});

Deno.test("X says why something has to stay, and leaves you there", () => {
  const song = firstLight();
  let stayed = 0;
  for (const { id } of song.things) {
    const desk = new TestDesk(song, { near: id }), what = taking(desk)!;
    if (!("stays" in what)) continue;
    desk.take();
    assert.deepEqual(desk.said, [what.stays]);
    assert.deepEqual([desk.look.near, desk.book.song], [id, song]);
    stayed++;
  }
  assert.ok(stayed > 1);
});

Deno.test("taking out a piece leaves you at what it was in, and anything else leaves you in the sky", () => {
  const song = firstLight();
  const wave = song.things.find(({ id, kind }) => kind === "wave" && neededBy(song, id) === null)!;
  const inSound = new TestDesk(song, { near: wave.id }), [user] = users(song, wave.id);
  inSound.take();
  assert.equal(inSound.look.near, user);

  const desk = new TestDesk(song, { near: first(song, "phrase") });
  desk.take();
  assert.equal(desk.look.near, null);
});
