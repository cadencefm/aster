import assert from "node:assert/strict";
import { read, write } from "../web/song/file.ts";
import { addEffect, duck, otherKinds, pushedBy, pushers, takeOff } from "../web/song/effects.ts";
import { stripFor } from "../web/song/mixing.ts";
import { find, get, keepers, type Song, speedOf, STEPS_PER_BAR, users, wires } from "../web/song/model.ts";
import { plan, soonest } from "../web/song/plan.ts";
import type { Playing } from "../web/song/playing.ts";
import { heldAt, heldOut } from "../web/sky/ring.ts";
import { kits } from "../web/song/patch.ts";
import { Engine } from "../web/sound/engine.ts";
import { orbits } from "../web/sky/orbits.ts";
import { firmer, heldBack } from "../web/song/curves.ts";
import { changeSettings } from "../web/song/settings.ts";
import { begin, follow } from "./commands.ts";

const RATE = 48000;
const fivefold = read(await Deno.readTextFile(new URL("./fivefold.aster.json", import.meta.url)));
const named = (song: Song, name: string, kind?: string) =>
  song.things.find((each) => each.name === name && (!kind || each.kind === kind))!.id;
const kit = fivefold.things.find((each) => each.kind === "kit")!.id;
const kick = get(fivefold, kit, "kit").sounds[0]!;
const bass = named(fivefold, "Harmonic Weight", "strip");
const ducked = addEffect(fivefold, [{ strip: bass }], duck(kick));

function play(song: Song, what: Playing, from: number, seconds: number, each?: (engine: Engine) => void) {
  const engine = new Engine(RATE), made = plan(song, what);
  engine.send(...begin(kits(song), made, { from, loop: false }));
  const count = Math.round(seconds * RATE / 128) * 128;
  const left = new Float32Array(count), right = new Float32Array(count);
  for (let at = 0; at < count; at += 128) {
    engine.render(left.subarray(at, at + 128), right.subarray(at, at + 128));
    each?.(engine);
  }
  return { left, right, engine, made };
}
const loudness = (samples: Float32Array) =>
  Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);

Deno.test("things are held down more the further past the start they go, and not at all below it", () => {
  const how = { over: -20, ratio: 4 };
  assert.equal(heldBack(-40, how), 0);
  assert.equal(heldBack(-23, how), 0);
  assert.ok(Math.abs(heldBack(-12, how) - 6) < 1e-9);
  assert.ok(Math.abs(heldBack(0, how) - 15) < 1e-9);
  // It starts gently. Right where it starts, it's holding a little down already.
  assert.ok(Math.abs(heldBack(-20, how) - 0.5625) < 1e-9);
  let before = 0;
  for (let loud = -30; loud <= 0; loud += 0.1) {
    const now = heldBack(loud, how);
    assert.ok(now >= before && now - before < 0.1, `${loud} dB`);
    before = now;
  }
  // The ring's handle says how far down the loudest things are held.
  assert.ok(Math.abs(firmer({ over: -20, ratio: 1 }, 15) - 4) < 1e-9);
  assert.ok(Math.abs(firmer({ over: -20, ratio: 2 }, 5) - 4) < 1e-9);
  assert.ok(Math.abs(heldAt(heldOut(15)) - 15) < 1e-9);
});

/** A kick that a bass note comes in just after, in steps. The bass mostly keeps clear of it by itself. */
const { hit, note } = (() => {
  const { cues, tracks } = plan(ducked.song, { thing: bass });
  const [heard, silent] = [false, true].map((quiet) =>
    cues.filter(({ track }) => (tracks[track]!.out === null) === quiet)
  );
  for (const { at: note } of heard!) {
    const hit = silent!.findLast(({ at }) => at <= note && note - at <= 2);
    if (hit) return { hit: hit.at, note };
  }
  throw new Error("The bass never plays near the kick.");
})();
const seconds = (steps: number) => steps / speedOf(fivefold);

Deno.test("the bass makes room when the kick plays, and is untouched when it doesn't", () => {
  const first = Math.round(seconds(note - hit) * RATE), long = Math.round(0.05 * RATE);
  const during = ({ left }: { left: Float32Array }) => loudness(left.subarray(first, first + long));
  const plain = play(fivefold, { thing: bass }, hit, 1), held = play(ducked.song, { thing: bass }, hit, 1);
  const down = 20 * Math.log10(during(plain) / during(held));
  assert.ok(down > 3 && down < 20, `${down} dB`);
  const idle = changeSettings(ducked.song, ducked.id, "compressor", { over: 0, ratio: 1 });
  const same = play(idle, { thing: bass }, hit, 1);
  same.left.forEach((value, i) => assert.ok(Math.abs(value - plain.left[i]!) < 1e-4));
});

Deno.test("by itself, the bass still makes room for a kick you can't hear", () => {
  const { made } = play(ducked.song, { thing: bass }, 0, 0.01);
  const silent = made.tracks.filter(({ out }) => out === null);
  assert.ok(silent.length);
  assert.ok(silent.every(({ sound }) => sound === kit));
  assert.ok(
    made.cues.filter(({ track }) => made.tracks[track]!.out === null).every(({ piece }) => piece === 0),
  );
  // It starts where the bass does, and not at a kick that only pushes it.
  for (let step = 0; step < made.steps; step += STEPS_PER_BAR) {
    const [pushed, plain] = [ducked.song, fivefold].map((song) => soonest(song, { thing: bass }, step));
    assert.equal(pushed, plain, `from ${step}`);
  }
  // Without anything pushing, only the bass is there at all.
  assert.ok(plan(fivefold, { thing: bass }).tracks.every(({ out }) => out !== null));
});

Deno.test("a compressor lets go no faster than you set it to, even once nothing is playing", () => {
  const { song, id } = addEffect(fivefold, [{ strip: stripFor(fivefold, kick)!.id }], duck(kick));
  const slow = { over: -40, ratio: 20, attack: 0.001, release: 1 };
  const own = changeSettings(pushedBy(song, id, null), id, "compressor", slow);
  const held: number[] = [];
  play(
    own,
    { thing: named(fivefold, "Four on the Floor") },
    0,
    4,
    (engine) => held.push(engine.meters().pressed[1]!),
  );
  const most = Math.max(...held), slowest = Math.exp(-128 / RATE / slow.release);
  assert.ok(most > 10, `${most} dB`);
  held.forEach((now, i) =>
    i && assert.ok(now > held[i - 1]! * slowest - 0.01, `${held[i - 1]} to ${now} dB`)
  );
  assert.ok(held.at(-1)! < most / 2);
});

Deno.test("a kick turned all the way down still pushes", () => {
  const strip = stripFor(ducked.song, kick)!;
  const ghost = changeSettings(ducked.song, strip.id, "strip", { level: 0 });
  let held = 0;
  const { made, engine } = play(ghost, "song", hit, 0.2, (engine) => {
    held = Math.max(held, engine.meters().pressed[1]!);
  });
  assert.equal(made.compressors[0], ducked.id);
  assert.ok(held > 3, `${held} dB`);
  assert.ok(engine.meters().pressed.every((each) => each === 0), "it starts again once it's asked");
});

Deno.test("a compressor comes, goes and changes what it goes by without a click", () => {
  const versions = [ducked.song, pushedBy(ducked.song, ducked.id, null), ducked.song, fivefold];
  let block = 0, at = 0;
  const steepest = (samples: Float32Array) =>
    samples.reduce((most, value, i) => i ? Math.max(most, Math.abs(value - samples[i - 1]!)) : 0, 0);
  const steady = play(fivefold, { thing: bass }, hit, 2);
  const changed = play(fivefold, { thing: bass }, hit, 2, (engine) => {
    if (++block % 150) return;
    engine.send(follow(plan(versions[at++ % versions.length]!, { thing: bass })));
  });
  assert.ok(at >= 4 && steepest(steady.left) > 0.001);
  assert.ok(steepest(changed.left) < steepest(steady.left) * 1.5);
});

Deno.test("both sides are held down together", () => {
  const { song, id } = addEffect(
    changeSettings(fivefold, bass, "strip", { side: 0 }),
    [{ strip: bass }],
    duck(kick),
  );
  assert.ok(id);
  const { left, right } = play(song, { thing: bass }, hit, 2);
  assert.ok(loudness(left) > 0.001);
  left.forEach((value, i) => assert.ok(Math.abs(value - right[i]!) < 1e-6));
});

Deno.test("what pushes a compressor is out in the open, with a line to it", () => {
  assert.equal(keepers(fivefold).get(kick), kit);
  assert.equal(keepers(ducked.song).get(kick), undefined);
  assert.ok(orbits(ducked.song).places.has(kick));
  assert.ok(
    wires(ducked.song).some(({ from, to, verb }) => from === kick && to === ducked.id && verb === "pushes"),
  );
  // It isn't something the kick is part of.
  assert.deepEqual(users(ducked.song, kick), users(fivefold, kick));
  assert.deepEqual(read(write(ducked.song)), ducked.song);
});

Deno.test("without what pushed it, a compressor goes by what goes through it", () => {
  const compressor = get(ducked.song, ducked.id, "compressor");
  assert.equal(compressor.by, kick);
  const alone = get(pushedBy(ducked.song, ducked.id, null), ducked.id, "compressor");
  assert.ok(!("by" in alone));
  const lead = named(fivefold, "Refracted Air", "sound");
  const pushed = pushedBy(ducked.song, ducked.id, lead);
  assert.equal(get(pushed, ducked.id, "compressor").by, lead);
  assert.equal(plan(pushedBy(ducked.song, ducked.id, kit), "song").ears[0]!.hears.length, 4);
  const off = takeOff(ducked.song, ducked.id, [{ strip: bass }]);
  assert.equal(find(off, ducked.id), undefined);
  assert.ok(find(off, kick));
});

Deno.test("every drum and sound that isn't going through it could push it, drums first", () => {
  const all = pushers(fivefold, [{ strip: bass }]);
  assert.equal(all[0], kick);
  assert.ok(!all.includes(get(fivefold, bass, "strip").hears[0]!));
  assert.equal(new Set(all).size, all.length);
  // What makes room keeps making room, whichever kind you change it to.
  for (const { song } of otherKinds(ducked.song, ducked.id)) {
    const { by, gain } = get(song, ducked.id, "compressor");
    assert.equal(by, kick);
    assert.equal(gain, 0);
  }
});
