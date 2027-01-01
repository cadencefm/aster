import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { CORE, get, type Id, type Song } from "../web/song/model.ts";
import type { Playing } from "../web/song/playing.ts";
import { browser, listen, opens, turn } from "./browser.ts";
import { TestDesk } from "./desk.ts";

const song = firstLight();
const first = (kind: string, of: Song = song): Id => of.things.find((each) => each.kind === kind)!.id;

Deno.test("the key that opens choices also keeps one, the one across from it leaves, and the others go along", () => {
  const desk = new TestDesk(song, { near: first("wave") }), { choosing, look } = desk;
  choosing.press("up");
  assert.ok(choosing.open);
  assert.equal(look.offer!.aim, null, "nothing is being tried until you ask");
  choosing.press("right");
  const aim = look.offer!.aim!, tried = desk.book.song;
  assert.notEqual(tried, song, "you see it in the song");
  choosing.press("left");
  assert.equal(look.offer!.aim, Math.max(0, aim - 1));
  choosing.press("down");
  assert.ok(!choosing.open);
  assert.deepEqual(desk.book.song, song, "leaving puts it back");

  choosing.press("up");
  choosing.press("right");
  choosing.press("up");
  assert.ok(!choosing.open);
  assert.deepEqual(desk.book.song, tried, "and keeping keeps what you saw");
  desk.undo();
  assert.deepEqual(desk.book.song, song, "as one step");
});

/** Whether there's a choice to press anywhere in the window. */
function showing(desk: TestDesk): boolean {
  desk.settle();
  for (let x = 0; x < 1280; x += 10) {
    for (let y = 0; y < 800; y += 10) if (desk.layout.choiceAt({ x, y }) !== null) return true;
  }
  return false;
}

Deno.test("choices are put away when the song changes some other way", () => {
  const desk = new TestDesk(song, { near: first("wave") }), { choosing } = desk;
  for (const change of [() => desk.undo(), () => desk.keep((song) => ({ ...song, tempo: 90 }))]) {
    choosing.press("up");
    choosing.consider(0);
    assert.ok(showing(desk));
    change();
    assert.ok(!choosing.open);
    assert.ok(!showing(desk), "and there's none left to press");
    desk.redo();
    if (!desk.look.near) desk.go(first("wave"));
  }
});

/** Hear what's here with F, and say what F would do next. */
async function press(desk: TestDesk): Promise<string> {
  desk.listening.alone()!.act();
  await turn();
  listen(0.5);
  return desk.listening.alone()!.label;
}

Deno.test("F always does what it says, whatever you're at and whatever is playing", async () => {
  opens();
  const section = first("section"), [part] = get(song, section, "section").parts;
  const places: [string, Id, number | null, Playing][] = [
    ["Hear just this", section, null, { thing: section }],
    ["Hear just this", section, 0, { section, part: part!.id }],
    ["Hear just this", first("phrase"), null, { thing: first("phrase") }],
    ["Hear just this", first("strip"), null, { thing: first("strip") }],
  ];
  for (const [label, near, item, what] of places) {
    const desk = new TestDesk(song, { near, item });
    assert.equal(desk.listening.alone()!.label, label);
    assert.equal(await press(desk), "Stop");
    assert.deepEqual(desk.player.what, what);
    assert.equal(await press(desk), label);
    assert.ok(desk.player.stopped);

    // Something else in the same section is something else to hear.
    if (item !== null) {
      await press(desk);
      desk.look.item = item + 1;
      assert.equal(desk.listening.alone()!.label, label);
      assert.equal(await press(desk), "Stop");
      desk.look.item = item;
      assert.equal(desk.listening.alone()!.label, label);
      desk.look.item = item + 1;
      assert.equal(await press(desk), label);
      desk.look.item = item;
    }

    desk.listening.toggle();
    assert.equal(await press(desk), "Hear the rest");
    assert.equal(await press(desk), label);
    assert.equal(desk.player.what, "song");
    assert.ok(!desk.player.stopped);
  }
  const core = new TestDesk(song, { near: CORE });
  assert.equal(core.listening.alone()!.label, "Hear it all");
  assert.equal(await press(core), "Stop");
  const sound = new TestDesk(song, { near: first("sound") });
  assert.equal(await press(sound), "Hear a note");
  assert.equal(sound.heard.length, 1);
  assert.equal(new TestDesk(song).listening.alone(), null, "in the sky there's nothing to hear by itself");
});

Deno.test("if the browser stopped the sound, F goes on with it instead of stopping", async () => {
  opens();
  const desk = new TestDesk(song, { near: first("section") });
  await press(desk);
  browser.turn("interrupted");
  assert.equal(desk.listening.alone()!.label, "Hear just this");
  assert.equal(await press(desk), "Stop");
});

Deno.test("what you try plays until you leave it, and then what was playing goes on", async () => {
  opens();
  const phrase = first("phrase"), desk = new TestDesk(song, { near: phrase }), { choosing } = desk;
  // Nothing was playing, so it's quiet again once you've finished.
  choosing.press("right");
  choosing.consider(0);
  await turn();
  assert.deepEqual(desk.player.what, { thing: desk.look.offer!.choices[0]!.shows });
  choosing.close();
  assert.ok(desk.player.stopped);

  // A note of a sound is played by hand, unless what's playing already goes through it.
  desk.go(first("sound"));
  choosing.press("right");
  choosing.consider(0);
  choosing.consider(1);
  assert.equal(desk.heard.length, 2);
  choosing.close();
  desk.listening.toggle();
  await turn();
  listen(0.5);
  choosing.press("right");
  choosing.consider(0);
  assert.equal(desk.heard.length, 2, "you hear it in the song");
  assert.equal(desk.player.what, "song");
});

Deno.test("Play while you're trying something plays the song with it in", async () => {
  opens();
  const phrase = first("phrase"), desk = new TestDesk(song, { near: phrase }), { choosing, listening } = desk;
  choosing.press("right");
  choosing.consider(0);
  await turn();
  const tried = desk.book.song;
  listening.toggle();
  assert.equal(desk.player.what, "song");
  assert.ok(!desk.player.stopped);
  assert.equal(desk.book.song, tried);
});
