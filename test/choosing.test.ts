import assert from "node:assert/strict";
import { MANY, ways } from "../web/sky/fan.ts";
import { chordOn } from "../web/song/byhand.ts";
import { addPhrase } from "../web/song/edit.ts";
import { addEffect, characters } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { CORE, get, type Id, isEffect, limits, type Song, STEPS_PER_BAR } from "../web/song/model.ts";
import { soonest } from "../web/song/plan.ts";
import type { Playing } from "../web/song/playing.ts";
import { spots } from "../web/song/visits.ts";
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

Deno.test("moving to another choice stops the one you were hearing, and so does putting them away", async () => {
  opens();
  // One is something new, and the other brings in something that's in the song already.
  const offers = [[first("phrase"), "right", [1, 0]], [first("section"), "left", [0]]] as const;
  for (const [near, way, tries] of offers) {
    const desk = new TestDesk(song, { near }), { choosing, player } = desk;
    for (const leave of [() => choosing.consider(null), () => choosing.close()]) {
      choosing.press(way);
      for (const index of tries) {
        choosing.consider(index);
        assert.equal(
          player.position,
          0,
          "each begins from its start, however much of the last one you heard",
        );
        await turn();
        listen(1);
        assert.ok(player.position > 1);
      }
      leave();
      assert.ok(player.stopped);
      choosing.close();
    }
  }
});

Deno.test("a choice that can't be played leaves you with the song as it was", () => {
  const desk = new TestDesk(song, { near: first("wave") }), { choosing, look } = desk;
  choosing.press("up");
  const { offer } = look, [good] = offer!.choices, note = { at: 0, degree: 0, length: 1, force: 1 };
  const full = {
    ...song,
    things: song.things.map((each) =>
      each.kind === "phrase"
        ? { ...each, steps: 1, notes: Array.from({ length: limits.notes }, () => note) }
        : each.kind === "section"
        ? { ...each, bars: limits.bars[1] }
        : each
    ),
  };
  look.offer = { ...offer!, choices: [good!, { ...good!, song: full }] };
  choosing.consider(0);
  assert.equal(desk.book.song, good!.song);
  choosing.consider(1);
  assert.equal(desk.book.song, song);
  assert.match(desk.said.join(), /more than Aster can play/);
  choosing.decide();
  assert.ok(choosing.open, "there's nothing to keep, so you're still choosing");
});

Deno.test("keeping a choice puts you where it says", () => {
  const places = [[first("chords"), 0], [first("phrase"), null], [first("section"), null], [
    CORE,
    0,
  ]] as const;
  const went = new Set<string>();
  for (const [near, item] of places) {
    for (const way of ways) {
      const desk = new TestDesk(song, { near, item }), { choosing, look } = desk;
      choosing.press(way);
      if (!choosing.open) continue;
      look.offer!.choices.forEach((choice, i) => {
        const desk = new TestDesk(song, { near, item }), { choosing, look } = desk;
        choosing.press(way);
        choosing.consider(i);
        const shown = desk.book.song;
        choosing.decide();
        assert.deepEqual(desk.book.song, shown, choice.label);
        assert.equal(look.near, choice.goes ?? near, choice.label);
        if (!choice.goes && choice.item !== undefined) assert.equal(look.item, choice.item, choice.label);
        went.add(choice.goes ? "goes" : choice.item === undefined ? "stays" : "item");
      });
    }
  }
  assert.deepEqual([...went].sort(), ["goes", "item", "stays"]);
});

Deno.test("the keys start from the likely choice, and the one you're at faces you when they turn", () => {
  const seen = { likely: 0, turning: 0 };
  let many = song;
  for (let i = 0; i < MANY; i++) many = addPhrase(many).song;
  for (const id of [...song.things.map(({ id }) => id), CORE] as const) {
    for (const way of ways) {
      const desk = new TestDesk(many, { near: id, item: id === CORE ? 0 : null }), { choosing, look } = desk;
      choosing.press(way);
      if (!choosing.open) continue;
      const { choices } = look.offer!, likely = choices.findIndex((each) => each.likely);
      const on = way === "up" || way === "down" ? "right" : "down", { turns } = desk.layout;
      if (turns) assert.equal(desk.layout.facing, Math.max(0, likely));
      choosing.press(on);
      const start = turns ? Math.max(0, likely) : likely < 0 ? Math.floor((choices.length - 1) / 2) : likely;
      assert.equal(look.offer!.aim, start);
      if (likely > 0) seen.likely++;
      if (!turns) continue;
      seen.turning++;
      choosing.press(on);
      assert.equal(look.offer!.aim, (start + 1) % choices.length);
      assert.equal(desk.layout.facing, look.offer!.aim);
    }
  }
  assert.ok(seen.likely && seen.turning, JSON.stringify(seen));

  // Something many things go through offers to split off the one you came from, so that one faces you.
  const strips = many.things.filter((each) => each.kind === "strip" && each.hears.length);
  const shared = addEffect(many, strips.map(({ id }) => ({ strip: id })), characters.drive[0]!);
  const desk = new TestDesk(shared.song, { near: strips[17]!.id });
  desk.go(shared.id);
  desk.choosing.press("left");
  assert.ok(desk.layout.turns);
  assert.equal(desk.look.offer!.choices[desk.layout.facing]!.label, strips[17]!.name);
});

Deno.test("what you hear begins where you are: the visit, the bar, or where the song is for a strip", () => {
  opens();
  const section = first("section"), at = spots(song).findLast((each) => each.section.id === section)!;
  const there = new TestDesk(song, { near: section, visit: at.index });
  there.listening.toggle();
  assert.equal(there.player.place, at.start);

  const { parts } = get(song, section, "section"), part = parts[0]!.id, what = { section, part };
  for (const bar of [0, 1]) {
    const desk = new TestDesk(song, { near: section, item: 0, bar });
    desk.listening.alone()!.act();
    assert.equal(desk.player.position, soonest(song, what, bar * STEPS_PER_BAR));
  }

  const strip = first("strip"), desk = new TestDesk(song, { near: strip });
  desk.player.seek(at.start);
  desk.listening.alone()!.act();
  assert.deepEqual(desk.player.what, { thing: strip });
  assert.equal(desk.player.position, soonest(song, { thing: strip }, at.start));
});

Deno.test("trying an effect on a strip plays the strip, and trying a chord plays the chord", async () => {
  opens();
  const strip = song.things.find((each) => each.kind === "strip" && each.hears.length)!.id;
  const desk = new TestDesk(song, { near: strip }), { choosing, look } = desk;
  choosing.press("up");
  choosing.consider(0);
  const { song: made, shows } = look.offer!.choices[0]!;
  assert.ok(isEffect(get(made, shows)));
  await turn();
  assert.deepEqual(desk.player.what, { thing: strip });

  const chords = first("chords"), other = new TestDesk(song, { near: chords, item: 0 });
  other.choosing.press("right");
  other.choosing.consider(1);
  const { song: tried, item } = other.look.offer!.choices[1]!;
  assert.deepEqual(other.heard, [chordOn(tried, chords, item!)]);
  assert.ok(other.player.stopped);
});
