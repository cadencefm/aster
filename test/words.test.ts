import assert from "node:assert/strict";
import { asked, hint, nth, reach, whereabouts } from "../web/desk/words.ts";
import { blank } from "../web/sky/look.ts";
import { visit } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { CORE, get, type Id, type Song, STEPS_PER_BAR, type Where } from "../web/song/model.ts";
import { spots } from "../web/song/visits.ts";

const song = firstLight(), named = (name: string): Id => song.things.find((each) => each.name === name)!.id;
const at = (near: Where, inside: { item?: number; visit?: number } = {}, of: Song = song) =>
  reach(of, { ...blank(), near, ...inside });

Deno.test("places are counted the way people say them", () => {
  const said = [1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(nth).join(" ");
  assert.equal(said, "1st 2nd 3rd 4th 11th 12th 13th 21st 22nd 23rd 101st 111th");
});

Deno.test("you're told how far a change goes, wherever you are", () => {
  assert.equal(at(CORE), "3 visits. Drag one to move it.");
  assert.equal(at(named("Halo")), "Changes here reach Dawn ×2 and Rise");
  assert.equal(at(named("Repeats")), "On Echo");
  assert.equal(at(named("Dawn")), "Heard 2 times, 1 of them its own way");
  assert.equal(at(named("Rise")), "Heard once");
  const second = song.visits.findLastIndex(({ section }) => section === named("Dawn"));
  assert.equal(at(named("Dawn"), { visit: second }), "Only the second time");
  // A part is its own way only where that part is.
  const { parts } = get(song, named("Dawn"), "section");
  const own = parts.map((_, item) => at(named("Dawn"), { item }).replace(/^[^.]*\. /, ""));
  assert.equal(own.filter((each) => each === "Heard 2 times, always like this").length, parts.length - 1);
  assert.equal(own.filter((each) => each === "Heard 2 times, 1 of them its own way").length, 1);
  let many = song;
  for (let i = 0; i < 19; i++) many = visit(many, named("Dawn"), many.visits.length);
  assert.equal(at(named("Dawn"), { visit: many.visits.length - 1 }, many), "Only the 21st time");
});

Deno.test("you're only told to do what you can with what you have", () => {
  const offer = {
    ...{ way: "up", asks: "What should it be?", aim: null },
    choices: ["One", "Two"].map((label) => ({ label, run: assert.fail })),
  } as unknown as Parameters<typeof asked>[0];
  const all = (keyboard: boolean) =>
    [
      ...[false, true].map((moved) => hint(song, blank(), moved, keyboard)),
      ...[false, true].map((turns) => asked(offer, keyboard ? "W" : null, turns)),
      asked({ ...offer, aim: 1 }, keyboard ? "W" : null, false),
    ].join("\n");
  assert.match(
    all(true),
    /Scroll to look around[^]*Shift[^]*Scroll or drag through all 2[^]*Press it or W to keep it/,
  );
  assert.match(all(false), /Drag to look around[^]*Drag through all 2[^]*Press it to keep it/);
  assert.doesNotMatch(all(false), /scroll|Shift|\bW\b/i);
});

Deno.test("the place in the song is the section you're in, and the bar and beat of that", () => {
  const where = (what: Parameters<typeof whereabouts>[1]["what"], whole: boolean, position: number) =>
    whereabouts(song, { what, whole, position });
  const next = spots(song)[1]!;
  assert.equal(where("song", true, STEPS_PER_BAR + 4), "Dawn 2.2");
  assert.equal(where("song", true, next.start), `${next.section.name} 1.1`);
  assert.equal(where({ thing: named("Bass") }, false, 0), "Bass 1.1");
  assert.equal(
    whereabouts({ ...song, visits: [] }, { what: "song", whole: true, position: 4 }),
    "Everything 1.2",
  );
  assert.equal(
    whereabouts({ ...song, visits: [], things: [] }, { what: "song", whole: true, position: 0 }),
    "1.1",
  );
});
