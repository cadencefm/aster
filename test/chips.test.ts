import assert from "node:assert/strict";
import { chips } from "../web/sky/chips.ts";
import { choose } from "../web/sky/chosen.ts";
import { strikeOn } from "../web/song/byhand.ts";
import { firstLight } from "../web/song/example.ts";
import { get, type Id } from "../web/song/model.ts";
import { strikes } from "../web/song/strikes.ts";
import { opens, turn } from "./browser.ts";
import { TestDesk } from "./desk.ts";

const song = firstLight(), first = (kind: string): Id => song.things.find((each) => each.kind === kind)!.id;
const phrase = first("phrase"), section = first("section"), beat = first("beat");
const lit = (desk: TestDesk) => chips(desk).filter(({ on }) => on).map(({ label }) => label);
const press = (desk: TestDesk, label: string) => chips(desk).find((each) => each.label === label)!.act();

Deno.test("a sharp moves every note you've chosen, and you hear the one you chose first", async () => {
  opens();
  const thing = get(song, phrase, "phrase"), all = strikes(song, phrase);
  const desk = new TestDesk(song, { near: phrase, chosen: choose(song, thing, [all[2]!, all[0]!]) });
  assert.deepEqual(chips(desk).map(({ label }) => label), ["♭", "♮", "♯"]);
  press(desk, "♯");
  const now = desk.book.song, { notes } = get(now, phrase, "phrase");
  assert.deepEqual(lit(desk), ["♯"]);
  notes.forEach(({ alter = 0 }, i) => assert.equal(alter, i === all[0]!.note || i === all[2]!.note ? 1 : 0));
  const sharp = strikes(now, phrase).find(({ note, at }) => note === all[2]!.note && at === all[2]!.at)!;
  assert.deepEqual(desk.heard, [strikeOn(now, phrase, sharp)]);

  // While the song plays you hear it there.
  desk.listening.toggle();
  await turn();
  press(desk, "♮");
  assert.deepEqual(lit(desk), ["♮"]);
  assert.equal(desk.heard.length, 1);
});

Deno.test("hits have no pitch, and with no notes chosen there's nothing to change", () => {
  const hits = choose(song, get(song, beat, "beat"), strikes(song, beat).slice(0, 2));
  assert.deepEqual(chips(new TestDesk(song, { near: beat, chosen: hits })), []);
  assert.deepEqual(chips(new TestDesk(song, { near: phrase })), []);
});

Deno.test("a section you visit more than once can be changed on one visit or on all of them", () => {
  const desk = new TestDesk(song, { near: section });
  assert.deepEqual(chips(desk).map(({ label }) => label), ["Every time", "1st", "2nd"]);
  assert.deepEqual(lit(desk), ["Every time"]);
  press(desk, "2nd");
  assert.deepEqual(lit(desk), ["2nd"]);
  assert.equal(song.visits[desk.look.visit!]!.section, section);
  const once = song.things.findLast(({ kind }) => kind === "section")!.id;
  assert.deepEqual(chips(new TestDesk(song, { near: once })), []);
});

Deno.test("choosing which visit to change puts away choices made for another", () => {
  const desk = new TestDesk(song, { near: section, item: 0 });
  desk.choosing.press("up");
  assert.ok(desk.choosing.open);
  press(desk, "2nd");
  assert.ok(!desk.choosing.open);
});
