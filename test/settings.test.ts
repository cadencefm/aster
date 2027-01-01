import assert from "node:assert/strict";
import { addEffect, characters } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import { strips } from "../web/song/mixing.ts";
import { isEffect, isMaking, type Song, type Thing } from "../web/song/model.ts";
import { changeSettings } from "../web/song/settings.ts";

/** First light, with one of every effect there is. */
function everything(): Song {
  const song = firstLight(), at = [{ strip: strips(song)[0]!.id }];
  const like = [characters.drive[0]!, characters.room[0]!, characters.echo[0]!, characters.compressor[0]!];
  return like.reduce((next, each) => addEffect(next, at, each).song, song);
}

/** The same thing with each of its numbers, one at a time, turned all the way to somewhere else. */
function turned<T extends object>(from: T, to: number): T[] {
  return Object.entries(from).flatMap(([key, value]) =>
    typeof value === "number"
      ? [{ ...from, [key]: to }]
      : typeof value === "object" && value !== null && !Array.isArray(value)
      ? turned(value, to).map((each) => ({ ...from, [key]: each }))
      : []
  );
}

/** Each of these has something to turn. Noise is only noise. */
const all: readonly Thing["kind"][] = [
  "compressor",
  "drive",
  "echo",
  "envelope",
  "filter",
  "room",
  "strip",
  "wave",
];

Deno.test("however far you turn something, the song still opens", () => {
  const song = everything(), kinds = new Set<Thing["kind"]>();
  for (const thing of song.things) {
    if (!isEffect(thing) && !isMaking(thing) && thing.kind !== "strip") continue;
    for (const to of [-1e9, 1e9]) {
      for (const each of turned(thing, to)) {
        const next: Song = changeSettings(song, thing.id, thing.kind, each);
        assert.deepEqual(read(write(next)), next, JSON.stringify(each));
        // Some are as far as they go already.
        if (write(next) !== write(song)) kinds.add(thing.kind);
      }
    }
  }
  assert.deepEqual([...kinds].toSorted(), all);
});
