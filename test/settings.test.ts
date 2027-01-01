import assert from "node:assert/strict";
import { changePart, setOctave } from "../web/song/edit.ts";
import { addEffect, characters } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import { addMover, addShaker, setLayer } from "../web/song/making.ts";
import { sendTo, strips } from "../web/song/mixing.ts";
import { get, type Id, type Kind, type Song } from "../web/song/model.ts";
import { keysOf } from "../web/song/records.ts";
import { changeMove, changeSettings, changeSong, turns } from "../web/song/settings.ts";
import { setSwing } from "../web/song/swing.ts";

type Turn = (song: Song, to: number) => Song;

/** First light with one of every effect there is, and something that moves each thing that can be moved. */
function everything(): Song {
  const song = firstLight(), at = [{ strip: strips(song)[0]!.id }];
  const all = Object.values(characters).reduce((next, [like]) => addEffect(next, at, like!).song, song);
  const wave = first(all, "wave"), filter = first(all, "filter");
  const bent = get(all, wave, "wave").bend ? all : addMover(all, wave).song;
  const shaken = get(bent, wave, "wave").shake ? bent : addShaker(bent, wave, 2).song;
  return get(shaken, filter, "filter").sweep ? shaken : addMover(shaken, filter).song;
}
const first = (song: Song, kind: Kind): Id => song.things.find((each) => each.kind === kind)!.id;

/** Everything there is to turn, by what you'd call it. */
function dials(song: Song): [string, Turn][] {
  const section = get(song, first(song, "section"), "section"), [part] = section.parts;
  const strip = strips(song).find(({ sends }) => sends.length)!,
    sound = get(song, first(song, "sound"), "sound");
  const wave = first(song, "wave"), filter = first(song, "filter");
  return [
    ...keysOf(turns).flatMap((kind) =>
      keysOf(turns[kind]).map((name): [string, Turn] => [
        `${kind} ${name}`,
        (song, to) => changeSettings(song, first(song, kind), kind, { [name]: to }),
      ])
    ),
    ["how far a wave bends", (song, to) => changeMove(song, wave, "bend", to)],
    ["how far a wave shakes", (song, to) => changeMove(song, wave, "shake", to)],
    ["how far a filter opens", (song, to) => changeMove(song, filter, "sweep", to)],
    ["the song's tempo", (song, tempo) => changeSong(song, { tempo })],
    ["the song's swing", (song, swing) => changeSong(song, { swing })],
    ["the song's level", (song, level) => changeSong(song, { level })],
    ["a melody's swing", (song, to) => setSwing(song, first(song, "phrase"), to)],
    ["a melody's octave", (song, to) => setOctave(song, first(song, "phrase"), to)],
    ["some chords' octave", (song, to) => setOctave(song, first(song, "chords"), to)],
    ["a part's level", (song, level) => changePart(song, section.id, part!.id, { level })],
    ["a part's octave", (song, octave) => changePart(song, section.id, part!.id, { octave })],
    ["a part's level on a visit", (song, level) => changePart(song, section.id, part!.id, { level }, 0)],
    ["a part's octave on a visit", (song, octave) => changePart(song, section.id, part!.id, { octave }, 0)],
    ["a send", (song, to) => sendTo(song, strip.id, strip.sends[0]!.to, to)],
    ["a layer", (song, to) => setLayer(song, sound.id, sound.hears[0]!.of, to)],
  ];
}

/** Every number in something, by the way to it. */
function numbers(inside: unknown, way: readonly string[] = []): [way: readonly string[], value: number][] {
  if (typeof inside === "number") return [[way, inside]];
  if (typeof inside !== "object" || inside === null) return [];
  return Object.entries(inside).flatMap(([name, each]) => numbers(each, [...way, name]));
}
/** The same with one number set. */
function having(inside: unknown, [name, ...rest]: readonly string[], to: number): unknown {
  if (name === undefined) return to;
  const copy = structuredClone(inside) as Record<string, unknown>;
  copy[name] = having(copy[name], rest, to);
  return copy;
}

Deno.test("everything turns as far as a song can have it and no further, so what you make always opens", () => {
  const song = everything();
  for (const [name, turn] of dials(song)) {
    const [low, high] = [turn(song, -1e9), turn(song, 1e9)];
    const before = new Map(numbers(low).map(([way, value]) => [way.join(), value]));
    const moved = numbers(high).filter(([way, value]) => before.get(way.join()) !== value);
    assert.equal(moved.length, 1, `${name} turns one thing`);
    const [[way, top]] = moved as [[string[], number]], bottom = before.get(way.join()) ?? 0;
    for (const [end, by] of [[low, bottom - 1], [high, top + 1]] as const) {
      assert.deepEqual(read(write(end)), end, name);
      assert.throws(
        () => read(JSON.stringify(having(JSON.parse(write(end)), way, by))),
        /should be from/,
        name,
      );
    }
  }
});
