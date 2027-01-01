import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { read } from "../web/song/file.ts";
import { andThenEmpty, emptySong, visit } from "../web/song/edit.ts";
import { type Song, speedOf } from "../web/song/model.ts";
import { kits } from "../web/song/patch.ts";
import { type Plan, plan } from "../web/song/plan.ts";
import { Player } from "../web/sound/player.ts";
import { record } from "../web/sound/recording.ts";
import { listenToBoth, opens, rate, turn } from "./browser.ts";
import { same } from "./recordings.ts";

/** Record all of a song, and read the file the way another program would. */
async function recorded(song: Song, level = 1, change: (plan: Plan) => Plan = (plan) => plan) {
  const through: number[] = [];
  for (const news of record({ kits: kits(song), plan: change(plan(song, "song")), level })) {
    if ("through" in news) through.push(news.through);
    else return { ...news, through, ...opened(await news.file.arrayBuffer()) };
  }
  assert.fail("there's no file");
}

function opened(file: ArrayBuffer) {
  const data = new DataView(file), word = (at: number) => new TextDecoder().decode(file.slice(at, at + 4));
  const long = (at: number) => data.getUint32(at, true), short = (at: number) => data.getUint16(at, true);
  assert.deepEqual([word(0), word(8), word(12), word(36)], ["RIFF", "WAVE", "fmt ", "data"]);
  assert.deepEqual([long(4), long(40)], [file.byteLength - 8, file.byteLength - 44]);
  // Plain numbers in stereo, 48000 times a second, in 24 bits. Then the same again in bytes.
  assert.deepEqual([long(16), short(20), short(22), long(24), short(34)], [16, 1, 2, 48000, 24]);
  assert.deepEqual([long(28), short(32)], [48000 * 6, 6]);
  const sample = (_: unknown, i: number) => (data.getInt32(43 + 3 * i, true) >> 8) / 2 ** 23;
  const all = Float64Array.from({ length: (file.byteLength - 44) / 3 }, sample);
  return { left: all.filter((_, i) => i % 2 === 0), right: all.filter((_, i) => i % 2 === 1) };
}

const fivefold = read(await Deno.readTextFile(new URL("./fivefold.aster.json", import.meta.url)));
const swung: Song = { ...fivefold, swing: 0.5, visits: fivefold.visits.slice(0, 2) };

const loudest = (sound: Float64Array) => sound.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

Deno.test("a song saved as audio is exactly what you hear on each side when you play it", async () => {
  // One that swings and is heard in fives, as well as the usual one.
  for (const song of [swung, firstLight()]) {
    const { left, right } = await recorded(song);
    opens();
    const player = new Player(() => {}, (message) => assert.fail(message));
    player.load(song);
    player.loop = false;
    player.play(0);
    await turn();
    const heard = listenToBoth(left.length / rate + 1);
    // The file counts in steps this small, and has no minus nothing.
    const stepped = (value: number) => Math.round(value * 2 ** 23) / 2 ** 23 + 0;
    for (const [saved, played] of [[left, heard.left], [right, heard.right]] as const) {
      same(saved, Float64Array.from(played.subarray(0, saved.length), stepped));
      assert.ok(
        played.subarray(saved.length).every((value) => stepped(value) === 0),
        "there was more to hear",
      );
    }
  }
});

Deno.test("a song saved as audio has the end of its last tail and no more, and says how far it's got", async () => {
  const song = firstLight(), { left, right, peak, through } = await recorded(song);
  const end = plan(song, "song").steps / speedOf(song) * rate;
  assert.ok(left.length > end + rate / 2, "the last notes are cut short");
  assert.ok(left.at(-1) || right.at(-1), "it goes on after there's nothing to hear");
  assert.ok(loudest(left.slice(-rate)) < 0.001, "it stops while you can still hear it");
  assert.ok(peak > 0.1 && peak <= 1);

  assert.ok(through.length > 20, "it says how far it's got");
  assert.ok(through.every((part, i) => part <= 1 && part >= (through[i - 1] ?? 0)), "it only goes forward");
  assert.ok(Math.abs(through[9]! - 10 * rate / end) < 1e-3, "ten seconds in");
  assert.equal(through.at(-1), 1);
});

Deno.test("what you hear on one side is on that side of the file, and counts towards how loud it is", async () => {
  for (const side of [-1, 1]) {
    const { left, right, peak } = await recorded({ ...firstLight(), level: 0.3 }, 1, (plan) => ({
      ...plan,
      lanes: plan.lanes.map((lane) => ({ ...lane, side, sends: [] })),
    }));
    const [near, far] = side < 0 ? [left, right] : [right, left];
    assert.ok(loudest(near) > 0.1 && loudest(far) < 1e-6);
    assert.ok(Math.abs(peak - loudest(near)) < 1e-6);
  }
});

Deno.test("a song that's too loud says by how much, and is the same song when it's turned down to fit", async () => {
  const song = { ...firstLight(), level: 2 }, loud = await recorded(song);
  assert.ok(loud.peak > 1);
  const fits = await recorded(song, 1 / loud.peak);
  assert.equal(fits.peak, loud.peak);
  assert.ok(Math.abs(Math.max(loudest(fits.left), loudest(fits.right)) - 1) < 1e-6);
  for (const [cut, whole] of [[loud.left, fits.left], [loud.right, fits.right]] as const) {
    let high = 0, low = 0;
    // The last of its tail is further down too, so it reaches silence sooner.
    cut.forEach((value, i) => {
      const was = (whole[i] ?? 0) * loud.peak;
      assert.ok(Math.abs(Math.max(-1, Math.min(1, was)) - value) < 1e-6, `${value} at ${i} was ${was}`);
      if (was > 1) high++;
      if (was < -1) low++;
    });
    assert.ok(high && low, "it has peaks to cut off both ways");
  }
});

Deno.test("a song that stops for a while, or ends on silence, is as long in the file as it is in Aster", async () => {
  const song = firstLight(), first = song.visits[0]!.section;
  // Long enough for everything before it to die away.
  let rests = andThenEmpty(song, song.visits.at(-1)!.section).song;
  const empty = rests.visits.at(-1)!.section;
  for (let i = 0; i < 6; i++) rests = visit(rests, empty, rests.visits.length);
  const ends = (song: Song) => Math.round(plan(song, "song").steps / speedOf(song) * rate);
  const { left } = await recorded(rests), after = ends(rests);
  assert.equal(left.length, after);
  assert.equal(loudest(left.slice(-rate)), 0);

  const more = visit(rests, first, rests.visits.length), again = await recorded(more);
  const alone = { ...song, visits: song.visits.slice(0, 1) },
    tail = (await recorded(alone)).left.length - ends(alone);
  assert.ok(tail > 0);
  assert.ok(
    Math.abs(again.left.length - ends(more) - tail) < rate / 10,
    "it ends with its tail, and no more",
  );
  assert.equal(loudest(again.left.slice(after - rate, after)), 0);
  assert.ok(loudest(again.left.slice(after, after + rate / 4)) > 0.02, "it comes back in on time");
});

Deno.test("a song with nothing in it is over at once", async () => {
  const { left, peak } = await recorded(emptySong());
  assert.deepEqual([left.length, peak], [0, 0]);
});

Deno.test("a song too long for an audio file says so before you've waited for it", () => {
  const song = firstLight(), all = plan(song, "song");
  const tries = (hours: number) =>
    record({ kits: {}, plan: { ...all, steps: hours * 3600 * all.speed, cues: [] }, level: 1 }).next();
  assert.throws(() => tries(4.2), /too long. An audio file can hold 4 hours/);
  assert.ok(tries(4.1).value);
});
