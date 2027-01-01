import assert from "node:assert/strict";
import { join } from "../web/sky/join.ts";
import {
  addBeat,
  addPhrase,
  addSection,
  another,
  bringIn,
  emptySong,
  playThrough,
  remove,
  setHit,
} from "../web/song/edit.ts";
import {
  addEffect,
  addReturn,
  alongOne,
  beads,
  ownEffect,
  putThrough,
  slide,
  takeOff,
  wherePlayed,
} from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import {
  comeOutAlone,
  heardOn,
  needsStrip,
  removeStrip,
  returns,
  sendTo,
  stopSending,
  stripFor,
  stripOf,
  strips,
} from "../web/song/mixing.ts";
import { get, type Id, isPlayed, type Song, soundOf } from "../web/song/model.ts";
import { byItself, type Playing } from "../web/song/playing.ts";
import { plan, soonest } from "../web/song/plan.ts";
import { strikes } from "../web/song/strikes.ts";
import { rename } from "../web/song/things.ts";
import { kits } from "../web/song/patch.ts";
import { changeSettings } from "../web/song/settings.ts";
import { Engine } from "../web/sound/engine.ts";
import { begin } from "./commands.ts";
import { thingId } from "./ids.ts";

const rate = 48000, block = 128;
const soundOn = (song: Song, id: Id) => soundOf(song, get(song, id, isPlayed));

Deno.test("each instrument has one strip however many things play it, and it goes when they do", () => {
  const one = addPhrase(emptySong()), sound = soundOn(one.song, one.id);
  const two = another(one.song, one.id), strip = stripFor(two.song, sound)!;
  assert.equal(soundOn(two.song, two.id), sound);
  assert.deepEqual(heardOn(two.song, strip.id).toSorted(), [one.id, two.id].toSorted());
  assert.equal(strips(two.song).filter(({ hears }) => hears.length).length, 1);
  assert.equal(stripFor(remove(two.song, one.id), sound)?.id, strip.id);
  assert.deepEqual(remove(remove(two.song, one.id), two.id).things, []);
});

Deno.test("strips come before what they send to, and nothing can be sent round in a circle", () => {
  const song = firstLight(),
    [echo, room] = ["Echo", "Room"].map((name) => returns(song).find((each) => each.name === name)!);
  const order = strips(song).map(({ id }) => id);
  for (const { id, sends } of strips(song)) {
    for (const { to } of sends) assert.ok(order.indexOf(id) < order.indexOf(to));
  }
  assert.throws(() => sendTo(song, room!.id, echo!.id, 0.2), /circle/);
  assert.throws(() => sendTo(song, room!.id, room!.id, 0.2), /circle/);
  assert.deepEqual(read(write(song)), song);
});

Deno.test("a send turned all the way down is still there, and a return leaves with the last of them", () => {
  const { song, id } = addPhrase(emptySong(), "bass"), strip = stripFor(song, soundOn(song, id))!;
  const [room] = returns(song), down = sendTo(song, strip.id, room!.id, 0);
  assert.deepEqual(get(down, strip.id, "strip").sends, [{ to: room!.id, level: 0 }]);
  const none = stopSending(down, strip.id, room!.id);
  assert.deepEqual(returns(none), []);
  assert.ok(!none.things.some((each) => each.kind === "room"));
});

Deno.test("one drum can have a strip to itself, and the rest of the kit stays together", () => {
  const { song, id } = addBeat(emptySong()), kit = soundOn(song, id);
  const [kick, snare] = get(song, kit, "kit").sounds;
  const hit = setHit(setHit(song, id, 0, 0, true), id, 1, 4, true);
  assert.equal(plan(hit, { thing: id }).tracks.length, 1);
  const alone = comeOutAlone(hit, kick!);
  assert.equal(stripOf(alone.song, kit, 0)!.id, alone.id);
  assert.equal(stripOf(alone.song, kit, 1)!.id, stripFor(song, kit)!.id);
  assert.equal(stripFor(alone.song, snare!), undefined);
  const { tracks, lanes, cues } = plan(alone.song, { thing: id });
  assert.deepEqual(cues.map(({ track }) => lanes[tracks[track]!.out!]!.id), [
    alone.id,
    stripFor(song, kit)!.id,
  ]);
  assert.deepEqual(comeOutAlone(alone.song, kick!), alone);
  assert.deepEqual(read(write(alone.song)), alone.song);
});

Deno.test("a strip has the name of what comes out on it", () => {
  const { song, id } = addPhrase(emptySong()), sound = soundOn(song, id);
  assert.equal(stripFor(song, sound)!.name, get(song, sound, "sound").name);
  assert.equal(stripFor(rename(song, sound, "Lantern"), sound)!.name, "Lantern");
});

Deno.test("a file whose sound has nowhere to come out, or that sends in a circle, says so", () => {
  const song = firstLight(),
    broken = (change: (strips: { hears: Id[]; sends: unknown[]; id: Id }[]) => void) => {
      const written = JSON.parse(write(song));
      change(written.things.filter((each: { kind: string }) => each.kind === "strip"));
      return () => read(JSON.stringify(written));
    };
  assert.throws(broken((all) => all.forEach((each) => each.hears = [])), /doesn't come out anywhere/);
  assert.throws(
    broken((all) => all.forEach((each) => each.sends = [{ to: each.id, level: 1 }])),
    /sends to itself/,
  );
});

Deno.test("strips that send on to each other in every way they can are still quick to follow", () => {
  let { song } = addPhrase(emptySong());
  const [room] = returns(song), ids = Array.from({ length: 60 }, (_, i) => thingId(`line${i}`));
  const sends = (from: number) => [...ids.slice(from, from + 12), room!.id].map((to) => ({ to, level: 0.1 }));
  const first = strips(song)[0]!;
  const lines = ids.map((id, i) => ({ ...room!, id, name: id, through: [], sends: sends(i + 1) }));
  song = {
    ...song,
    things: [...song.things.map((each) => each === first ? { ...first, sends: sends(0) } : each), ...lines],
  };
  // There are more ways through these than anything could count.
  assert.deepEqual(read(write(song)), song);
  assert.throws(() => sendTo(song, room!.id, ids[0]!), /circle/);
  assert.equal(
    plan(song, { thing: ids.at(-1)! }).lanes.filter(({ direct }) => !direct).length,
    strips(song).length - 3,
  );
  assert.deepEqual(heardOn(song, ids.at(-1)!), song.things.filter(isPlayed).map(({ id }) => id));
});

Deno.test("a beat from a bigger kit plays the drums its new kit has", () => {
  const { song, id } = addBeat(emptySong()), kit = get(song, soundOn(song, id), "kit");
  const last = kit.sounds.length - 1;
  const hit = setHit(setHit(song, id, 0, 0, true), id, last, 4, true);
  const smaller: Song = {
    ...hit,
    things: hit.things.map((each) => each === kit ? { ...kit, sounds: kit.sounds.slice(0, last) } : each),
  };
  assert.deepEqual(plan(smaller, { thing: id }).cues.map(({ piece }) => piece), [0]);
  // You never see one you can't hear, and it's back when there's a drum for it.
  assert.deepEqual(strikes(smaller, id).map(({ piece }) => piece), [0]);
  assert.deepEqual(strikes(hit, id).map(({ piece, note }) => [piece, note]), [[0, 0], [last, 1]]);
  // The same when every drum it has comes out by itself.
  const each = kit.sounds.slice(0, last).reduce((next, drum) => comeOutAlone(next, drum).song, smaller);
  const apart = removeStrip(each, stripFor(each, kit.id)!.id);
  assert.equal(stripFor(apart, kit.id), undefined);
  assert.deepEqual(plan(apart, { thing: id }).cues.map(({ piece }) => piece), [0]);
  assert.deepEqual(read(write(apart)), apart);
});

function heard(engine: Engine, frames: number): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(frames), right = new Float32Array(frames);
  for (let at = 0; at < frames; at += block) {
    engine.render(left.subarray(at, at + block), right.subarray(at, at + block));
  }
  return { left, right };
}
function playing(song: Song): Engine {
  const engine = new Engine(rate);
  engine.send(...begin(kits(song), plan(song, "song")));
  return engine;
}

Deno.test("turning a strip down turns down what it sends, and the meters follow it", () => {
  const { song: empty, id } = addBeat(emptySong()), song = setHit(empty, id, 0, 0, true);
  const strip = stripFor(song, soundOn(song, id))!,
    at = strips(song).findIndex((each) => each.id === strip.id);
  const level = (song: Song) => {
    const engine = playing(song);
    heard(engine, 9600);
    return engine.meters().loud;
  };
  const before = level(song),
    after = level(changeSettings(song, strip.id, "strip", { level: strip.level / 2 }));
  for (const [i, each] of before.entries()) assert.ok(Math.abs(after[i]! - each / 2) < 1e-6, `strip ${i}`);
  const engine = playing(song);
  heard(engine, 9600);
  const { strips: names, loud, left } = engine.meters();
  assert.ok(left > 0.01);
  assert.deepEqual(names.filter((_, i) => loud[2 * i]! > 0.05), [strip.id]);
  const again = engine.meters();
  assert.ok(again.left === 0 && again.loud.every((each) => each === 0), "it starts again once it's asked");
  // In the middle, it's as loud on both sides.
  assert.ok(before[2 * at]! > 0.05 && before[2 * at] === before[2 * at + 1]);
});

Deno.test("what a song rings with is over in its own time, however long that is", () => {
  const { song: empty, id } = addBeat(emptySong()), song = setHit(empty, id, 0, 0, true);
  const walls = song.things.find((each) => each.kind === "room")!;
  for (const seconds of [0.5, 3]) {
    const engine = playing(changeSettings(song, walls.id, "room", { seconds }));
    heard(engine, 4800);
    engine.send({ do: "pause" });
    const { left } = heard(engine, rate * 12), last = left.findLastIndex((each) => Math.abs(each) > 0) / rate;
    assert.ok(last > seconds && last < seconds * 2 + 1.5, `${seconds} s of room lasts ${last} s`);
  }
});

Deno.test("an effect on a strip is on the line from its sound, and all of it goes through together", () => {
  const { song, id } = addPhrase(emptySong(), "bass"),
    sound = soundOn(song, id),
    strip = stripFor(song, sound)!;
  const routes = [{ strip: strip.id }], one = addEffect(song, routes), two = addEffect(one.song, routes);
  assert.deepEqual(get(two.song, strip.id, "strip").through, [one.id, two.id]);
  assert.deepEqual(
    beads(two.song).map(({ effect, from, to, place, of }) => ({ effect, from, to, place, of })),
    [
      { effect: one.id, from: sound, to: strip.id, place: 0, of: 2 },
      { effect: two.id, from: sound, to: strip.id, place: 1, of: 2 },
    ],
  );
  assert.ok(alongOne(two.song).has(one.id));
  assert.deepEqual(get(slide(two.song, one.id, routes, 1), strip.id, "strip").through, [two.id, one.id]);
  assert.deepEqual(takeOff(one.song, one.id, routes), song);
  assert.deepEqual(remove(one.song, one.id), song);
  assert.deepEqual(read(write(two.song)), two.song);
  const { lanes, tracks } = plan(two.song, { thing: id });
  assert.deepEqual(lanes.find((lane) => lane.id === strip.id)!.through.map((each) => each.id), [
    one.id,
    two.id,
  ]);
  assert.ok(tracks.every(({ through }) => !through.length));
});

Deno.test("two strips can share an effect, and one of them can have its own", () => {
  const { song, id } = addBeat(emptySong()), [kick, snare] = get(song, soundOn(song, id), "kit").sounds;
  const first = comeOutAlone(song, kick!), second = comeOutAlone(first.song, snare!);
  const made = addEffect(second.song, [{ strip: first.id }]);
  const shared = putThrough(made.song, made.id, [{ strip: second.id }]);
  assert.ok(!alongOne(shared).has(made.id));
  const own = ownEffect(shared, made.id, second.id);
  assert.deepEqual([first.id, second.id].map((id) => get(own.song, id, "strip").through), [[made.id], [
    own.id,
  ]]);
});

Deno.test("a drum's strip can go, a return can go, and an instrument has to come out somewhere", () => {
  const { song, id } = addBeat(emptySong()), kit = soundOn(song, id), [kick] = get(song, kit, "kit").sounds;
  const alone = comeOutAlone(song, kick!), whole = stripFor(song, kit)!;
  assert.deepEqual(remove(alone.song, alone.id), song);
  assert.ok(needsStrip(song, whole));
  assert.throws(() => remove(song, whole.id), /has to come out somewhere/);
  const back = addReturn(song, { kind: "echo", name: "Quarters", steps: 4, again: 0.5 });
  const sent = sendTo(back.song, whole.id, back.id, 0.3);
  assert.deepEqual(remove(sent, back.id), song);
});

Deno.test("a drum's strip has to stay while a melody plays through that drum", () => {
  const { song, id } = addBeat(emptySong()), [kick] = get(song, soundOn(song, id), "kit").sounds;
  const alone = comeOutAlone(song, kick!), bass = addPhrase(alone.song, "bass");
  const through = playThrough(bass.song, bass.id, kick!);
  assert.ok(needsStrip(through, get(through, alone.id, "strip")));
  for (const take of [remove, removeStrip]) {
    assert.throws(() => take(through, alone.id), /has to come out somewhere/);
  }
  plan(remove(remove(through, bass.id), alone.id), "song");
});

Deno.test("a room or an echo dropped on a melody has its sound sent there, and a part never goes through one", () => {
  const { song, id } = addPhrase(emptySong()), empty = addSection(song);
  const made = { song: bringIn(empty.song, empty.id, id), id: empty.id };
  const back = addReturn(made.song, { kind: "room", name: "Hall", seconds: 2.8 });
  const [hall] = get(back.song, back.id, "strip").through, strip = stripFor(song, soundOn(song, id))!;
  for (const [carried, onto] of [[hall!, id], [id, hall!], [strip.id, hall!]] as const) {
    const drop = join(back.song, carried, onto)!;
    assert.equal(drop.verb, `Send ${strip.name} to Hall`);
    const sent = drop.run(back.song).song;
    assert.deepEqual(get(sent, strip.id, "strip").sends.at(-1), { to: back.id, level: 0.25 });
    assert.equal(join(sent, carried, onto), null, "it's sent there already");
  }
  assert.equal(join(back.song, hall!, made.id, { part: 0, bar: 0 }), null);
  assert.throws(
    () => putThrough(back.song, hall!, wherePlayed(back.song, id)),
    /Send a part's sound to Hall/,
  );
});

Deno.test("one strip by itself is the song with nothing else in it, and a return is only what comes back", () => {
  const song = firstLight(), all = plan(song, "song");
  const named = (name: string) => strips(song).find((each) => each.name === name)!;
  for (const { id, hears } of strips(song)) {
    if (!hears.length) continue;
    const { steps, cues, lanes, tracks } = plan(song, { thing: id });
    assert.equal(steps, all.steps);
    assert.ok(cues.length && tracks.every(({ out }) => lanes[out!]!.id === id));
    assert.deepEqual(lanes, all.lanes);
  }
  const echo = named("Echo"), room = named("Room"), { lanes } = plan(song, { thing: echo.id });
  const direct = lanes.filter((lane) => lane.direct).map(({ id }) => id);
  assert.deepEqual(
    direct.toSorted(),
    strips(song).filter(({ id, sends }) => id === echo.id || !sends.some(({ to }) => to === echo.id)).map((
      { id },
    ) => id).toSorted(),
  );
  // What goes to the echo doesn't go to the room as well. What comes back from it still does.
  for (const { id, direct, sends } of lanes) {
    if (!direct) assert.deepEqual(sends.map(({ to }) => lanes[to]!.id), [echo.id], id);
  }
  assert.ok(lanes.find(({ id }) => id === echo.id)!.sends.some(({ to }) => lanes[to]!.id === room.id));
  // It starts where there's something to hear, unless that's about to come in anyway.
  for (const { id } of strips(song)) {
    const { cues, steps } = plan(song, { thing: id }), first = cues[0]!.at;
    assert.ok(first - soonest(song, { thing: id }, 0) < 16);
    assert.equal(soonest(song, { thing: id }, first), first);
    assert.ok(soonest(song, { thing: id }, steps - 1) < steps);
  }
  // An effect that's only on a strip is heard the same way.
  const [walls] = room.through;
  assert.equal(byItself(song, { thing: walls! }).strip?.id, room.id);
});

Deno.test("every strip by itself adds up to the whole song", () => {
  // The drums haven't come in yet. No two hits have the same noise in them.
  const song = firstLight(), frames = rate * 6;
  const alone = (what: Playing) => {
    const engine = new Engine(rate);
    engine.send(...begin(kits(song), plan(song, what)));
    return heard(engine, frames).left;
  };
  const whole = alone("song"), sum = new Float32Array(frames);
  // Each instrument brings what it sends with it, so the returns are already in here.
  for (const { id, hears } of strips(song)) {
    if (hears.length) alone({ thing: id }).forEach((each, i) => sum[i]! += each);
  }
  assert.ok(whole.some((each) => Math.abs(each) > 0.05));
  const most = whole.reduce((most, each, i) => Math.max(most, Math.abs(each - sum[i]!)), 0);
  // It isn't exact, because notes that start together cut a block up into shorter pieces.
  assert.ok(most < 1e-4, `${most}`);
});
