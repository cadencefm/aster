import { put } from "../web/song/things.ts";
import assert from "node:assert/strict";
import { Layout } from "../web/sky/layout.ts";
import { neighbours } from "../web/sky/seats.ts";
import {
  addEffect,
  alongOne,
  beads,
  beadsOn,
  goingThrough,
  ownEffect,
  putThrough,
  slide,
  takeOff,
  wherePlayed,
} from "../web/song/effects.ts";
import {
  addBeat,
  addNote,
  addPhrase,
  addSection,
  andThen,
  bringIn,
  changePart,
  emptySong,
  remove,
  setHit,
  visit,
} from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import {
  CORE,
  type Drive,
  type Effect,
  find,
  get,
  type Id,
  keepers,
  limits,
  type Part,
  type PartId,
  type Song,
} from "../web/song/model.ts";
import { type Kits, kits, type Stage } from "../web/song/patch.ts";
import { type Plan, plan } from "../web/song/plan.ts";
import { changeSettings } from "../web/song/settings.ts";
import { Driven } from "../web/sound/drive.ts";
import { Engine } from "../web/sound/engine.ts";
import { begin, follow } from "./commands.ts";
import { partId, thingId } from "./ids.ts";

const rate = 48000, block = 128;
const warm: Drive = { kind: "drive", id: thingId("d"), name: "Warm", push: 22, edge: 0.35, level: 0.26 };

/** A tune and a beat in one section, heard twice. */
function start(): { song: Song; tune: Id; beat: Id; section: Id } {
  const tune = addPhrase(emptySong()), beat = addBeat(tune.song), section = addSection(beat.song);
  const { song: sung } = addNote(section.song, tune.id, { at: 0, degree: 0, length: 4, force: 0.7 });
  let song = bringIn(bringIn(setHit(sung, beat.id, 0, 0, true), section.id, tune.id), section.id, beat.id);
  song = visit(visit(song, section.id, 0), section.id, 1);
  return { song, tune: tune.id, beat: beat.id, section: section.id };
}
const through = (song: Song, section: Id) =>
  get(song, section, "section").parts.map((part) =>
    part.through.map((id) => find(song, id)!.name).join(" > ")
  );

Deno.test("a drive goes on everything you ask for, in order, and is gone once nothing goes through it", () => {
  const { song, tune, section } = start(), all = wherePlayed(song, tune);
  const first = addEffect(song, all), second = addEffect(first.song, all, { ...warm, name: "Fuzz" });
  assert.deepEqual(through(second.song, section), ["Warm > Fuzz", ""]);
  const slid = slide(second.song, first.id, all, 1);
  assert.deepEqual(through(slid, section), ["Fuzz > Warm", ""]);
  const off = takeOff(slid, second.id, all);
  assert.deepEqual(through(off, section), ["Warm", ""]);
  assert.equal(find(off, second.id), undefined);
  assert.deepEqual(through(remove(slid, first.id), section), ["Fuzz", ""]);
  assert.deepEqual(read(write(slid)), slid);
});

Deno.test("a part only has room for so many drives, and says so", () => {
  const { song, tune } = start();
  let next = song;
  for (let i = 0; i < limits.through; i++) next = addEffect(next, wherePlayed(next, tune)).song;
  assert.throws(() => addEffect(next, wherePlayed(next, tune)), /can't go through any more/);
});

Deno.test("two parts can share a drive, so changing it changes both, and one section can have its own", () => {
  const { song, tune, beat, section } = start(), later = andThen(song, section);
  const made = addEffect(later.song, wherePlayed(later.song, tune));
  const shared = putThrough(made.song, made.id, wherePlayed(made.song, beat));
  assert.deepEqual(goingThrough(shared, made.id).toSorted(), [tune, beat].toSorted());
  assert.equal(beads(shared).length, 4);
  const own = ownEffect(shared, made.id, later.id),
    pushed = changeSettings(own.song, own.id, "drive", { push: 40 });
  assert.equal(get(pushed, made.id, "drive").push, get(shared, made.id, "drive").push);
  assert.ok(get(pushed, later.id, "section").parts.every((part) => part.through[0] === own.id));
  assert.ok(get(pushed, section, "section").parts.every((part) => part.through[0] === made.id));
});

Deno.test("one visit can go through a drive the others don't, and stops being different once it's off", () => {
  const { song, tune, section } = start(), [at] = wherePlayed(song, tune), there = { ...at!, visit: 1 };
  const made = addEffect(song, [there]);
  assert.deepEqual(through(made.song, section), ["", ""]);
  assert.deepEqual(beadsOn(made.song, 0), []);
  assert.deepEqual(beadsOn(made.song, 1).map(({ all }) => all), [[there]]);
  const { tracks } = plan(made.song, "song");
  assert.deepEqual(tracks.filter((track) => track.through.length).map((track) => track.through.length), [1]);
  assert.deepEqual(takeOff(made.song, made.id, [there]), song);
  assert.deepEqual(remove(made.song, made.id), song);
});

Deno.test("a melody brought into another section goes through what it already does", () => {
  const { song, tune } = start(),
    made = addEffect(song, wherePlayed(song, tune)),
    next = addSection(made.song);
  const brought = bringIn(next.song, next.id, tune);
  assert.deepEqual(get(brought, next.id, "section").parts[0]!.through, [made.id]);
  assert.deepEqual(
    plan(made.song, { thing: tune }).tracks[0]!.through,
    plan(brought, { thing: made.id }).tracks[0]!.through,
  );
});

Deno.test("a drive on one line sits on it, and a shared one has a place of its own", () => {
  const { song, tune, beat, section } = start(), made = addEffect(song, wherePlayed(song, tune));
  const shared = putThrough(made.song, made.id, wherePlayed(made.song, beat));
  assert.ok(alongOne(made.song).has(made.id) && !alongOne(shared).has(made.id));
  assert.equal(keepers(made.song).get(made.id), section);
  const layout = new Layout({ matches: true });
  layout.resize({ width: 1200, height: 900, top: 64, bottom: 112, under: 112, side: 0, lined: false });
  const go = (song: Song, id: Id | null) => {
    while (!layout.advance(song, null, 1));
    layout.go(id);
    while (!layout.advance(song, null, 1));
  };
  for (const near of [null, section, tune]) {
    go(made.song, near);
    const [bead] = layout.beads, ring = layout.ring(made.id)!;
    assert.ok(bead!.itself && Math.hypot(ring.x - bead!.x, ring.y - bead!.y) < 0.01, `at ${near}`);
    const from = layout.ring(tune)!, to = layout.ring(section)!;
    if (near === null) continue;
    const [a, b] = [from, to].map((end) => Math.hypot(end.x - ring.x, end.y - ring.y) - end.r - ring.r);
    assert.ok(a! > 0 && b! > 0, "it's in the gap between the two");
  }
  go(made.song, made.id);
  assert.ok(layout.ring(made.id)!.r > 100);
  assert.ok(!neighbours(made.song, section).includes(made.id));
  assert.deepEqual(neighbours(made.song, made.id).toSorted(), [section, tune].toSorted());
  go(shared, section);
  assert.equal(layout.beads.length, 2);
  assert.ok(neighbours(shared, section).includes(made.id) && layout.ring(CORE));
});

// ---- How it sounds ----------------------------------------------------------

function loudness(samples: Float32Array, hz: number): number {
  let real = 0, imaginary = 0;
  for (let i = 0; i < samples.length; i++) {
    const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / samples.length);
    real += samples[i]! * window * Math.cos(2 * Math.PI * hz * i / rate);
    imaginary += samples[i]! * window * Math.sin(2 * Math.PI * hz * i / rate);
  }
  return 20 * Math.log10(4 * Math.hypot(real, imaginary) / samples.length + 1e-12);
}
function driven(drives: readonly Drive[], input: (i: number) => number, frames: number): Float32Array {
  const chain = drives.map((drive) => new Driven(drive, 1)), out = new Float32Array(frames);
  for (let at = 0; at < frames; at += block) {
    const strip = Float32Array.from({ length: block }, (_, i) => input(at + i));
    for (const each of chain) each.run([strip], block, 0.2, { lifts: new Map() });
    out.set(strip.subarray(0, Math.min(block, frames - at)), at);
  }
  return out;
}
const sine = (hz: number, level: number) => (i: number) => level * Math.sin(2 * Math.PI * hz * i / rate);

Deno.test("a drive adds harmonics and next to nothing that isn't one", () => {
  const hz = 3322.4;
  for (const [push, most] of [[22, -90], [34, -58], [48, -50]] as const) {
    const out = driven([{ ...warm, push, edge: push / 48 }], sine(hz, 0.5), 36864).subarray(4096);
    const root = loudness(out, hz);
    assert.ok(loudness(out, 3 * hz) > root - 16, "it's driven");
    for (let n = 9; n < 120; n += 2) {
      const around = n * hz % rate, folded = Math.min(around, rate - around);
      if (folded > 16000 || folded < 200) continue;
      const stray = loudness(out, folded) - root;
      assert.ok(stray < most, `pushed ${push} dB, ${folded.toFixed(0)} Hz is ${stray.toFixed(0)} dB`);
    }
  }
});

Deno.test("quiet things go through a drive unchanged, only louder, and silence stays silent", () => {
  const gain = 10 ** (12 / 20) * 0.5;
  const out = driven([{ ...warm, push: 12, edge: 1, level: 0.5 }], sine(440, 0.01), 24576).subarray(4096);
  assert.ok(Math.abs(loudness(out, 440) - 20 * Math.log10(0.01 * gain)) < 0.02);
  assert.ok(driven([warm], () => 0, 4096).every((each) => each === 0));
});

Deno.test("a hard drive leaves everything under its ceiling alone, and a soft one never does", () => {
  const [soft, hard] = [0, 1].map((edge) =>
    driven([{ ...warm, push: 0, edge, level: 1 }], sine(100, 0.9), rate / 10)
  );
  const top = (samples: Float32Array) => Math.max(...samples.subarray(rate / 20));
  assert.ok(Math.abs(top(hard!) - 0.9) < 0.01, `${top(hard!)}`);
  assert.ok(top(soft!) < 0.75, `${top(soft!)}`);
});

Deno.test("the order of two drives is something you can hear", () => {
  const soft = { ...warm, edge: 0, push: 20, level: 0.9 }, hard = { ...warm, edge: 1, push: 12, level: 0.3 };
  const [a, b] = [[soft, hard], [hard, soft]].map((each) =>
    driven(each, sine(220, 0.4), 24576).subarray(4096)
  );
  assert.ok(Math.abs(loudness(a!, 660) - loudness(b!, 660)) > 1);
});

function sounding(song: Song): Engine {
  const engine = new Engine(rate);
  engine.send(...begin(kits(song), plan(song, "song")));
  return engine;
}
function render(engine: Engine, frames: number): Float32Array {
  const left = new Float32Array(frames), right = new Float32Array(frames);
  for (let at = 0; at < frames; at += block) {
    engine.render(left.subarray(at, at + block), right.subarray(at, at + block));
  }
  return left;
}

/** A plain note that stays as loud for as long as it's held. */
const held: Kits = {
  s: [{
    of: thingId("s"),
    rings: false,
    stages: [
      { kind: "envelope", rise: 0.05, fall: 1, hold: 1, tail: 0.1 },
      { kind: "wave", of: thingId("w"), shape: "sine", ratio: 1, cents: 0, level: 0.3 },
      { kind: "level", hears: [1], by: 0, level: 1 },
    ],
  }],
};

function drones(onStrip: boolean): void {
  // One long low note, so anything sudden is a click.
  const drone = (all: readonly Drive[]) => ({
    steps: 256,
    speed: 8,
    level: 1,
    rides: [],
    compressors: [],
    ears: [],
    lanes: [{
      id: thingId("out"),
      level: 1,
      side: 0,
      through: onStrip ? all : [],
      direct: true,
      sends: [],
      moved: false,
    }],
    tracks: [{ key: "a", visits: ["a"], sound: thingId("s"), out: 0, level: 1, through: onStrip ? [] : all }],
    cues: [{ at: 0, length: 250, pitch: 40, force: 0.7, piece: 0, track: 0, visit: 0 }],
  });
  const engine = new Engine(rate);
  engine.send(...begin(held, drone([])));
  render(engine, 24064);
  const soft = { ...warm, id: thingId("a"), push: 6, edge: 0, level: 0.5 };
  const flat = { ...warm, id: thingId("b"), push: 9, edge: 0, level: 0.6 };
  const steepest = (samples: Float32Array) => {
    let most = 0;
    for (let i = 2; i < samples.length; i++) {
      most = Math.max(most, Math.abs(samples[i]! - 2 * samples[i - 1]! + samples[i - 2]!));
    }
    return most;
  };
  const harder = { ...flat, push: 12, edge: 1 };
  const steps = [[soft], [soft, flat], [flat, soft], [harder, soft], [harder], []];
  for (const [i, all] of steps.entries()) {
    engine.send(follow(drone(all)));
    const change = steepest(render(engine, 4096)), rest = steepest(render(engine, 8192));
    assert.ok(
      change < Math.max(rest * 4, 2e-4),
      `step ${i} bends by ${change}, and ${rest} once it's settled`,
    );
  }
}

/** Two long notes, each on a strip of its own. What the first goes through is up to you. */
function pair(through: readonly Effect[], onStrip: boolean): Plan {
  const lane = { level: 1, side: 0, direct: true, sends: [], moved: false };
  const track = { sound: thingId("s"), level: 1 },
    cue = { at: 0, length: 250, force: 0.7, piece: 0, visit: 0 };
  return {
    steps: 256,
    speed: 8,
    level: 1,
    rides: [],
    compressors: [],
    ears: [],
    lanes: [{ ...lane, id: thingId("one"), through: onStrip ? through : [] }, {
      ...lane,
      id: thingId("two"),
      through: [],
    }],
    tracks: [
      { ...track, key: "a", visits: ["a"], out: 0, through: onStrip ? [] : through },
      { ...track, key: "b", visits: ["b"], out: 1, through: [] },
    ],
    cues: [{ ...cue, pitch: 40, track: 0 }, { ...cue, pitch: 52, track: 1 }],
  };
}

Deno.test("another song can use the same id for another effect", () => {
  const room = { kind: "room", id: thingId("fx"), name: "Walls", seconds: 1 } as const;
  const play = (id: Id) => {
    const engine = new Engine(rate);
    engine.send(...begin(held, pair([{ ...warm, id }], true)));
    render(engine, 9600);
    engine.send(follow(pair([room], true)));
    return render(engine, 9600);
  };
  assert.deepEqual(play(thingId("fx")), play(thingId("another")));
});

Deno.test("a bad number costs one part a moment, and nothing else notices", () => {
  const levels = (engine: Engine) => {
    render(engine, 9600);
    const { loud } = engine.meters();
    return [loud[0]!, loud[2]!];
  };
  const bad = { ...warm, push: NaN };
  for (const onStrip of [false, true]) {
    const engine = new Engine(rate);
    engine.send(...begin(held, pair([warm], onStrip)));
    levels(engine);
    const before = levels(engine);
    engine.send(follow(pair([bad], onStrip)));
    const during = levels(engine);
    engine.send(follow(pair([warm], onStrip)));
    levels(engine);
    const after = levels(engine), near = (a: number, b: number) => Math.abs(a - b) < 0.001;
    assert.ok(during[0] === 0 && near(during[1]!, before[1]!), `${before} became ${during}`);
    assert.ok(near(after[0]!, before[0]!) && near(after[1]!, before[1]!), `${before} became ${after}`);
  }
  // One drum that goes wrong leaves the rest of its kit alone.
  const [good] = held.s!, broken = { ...good!, stages: good!.stages.slice() };
  broken.stages[1] = { ...broken.stages[1]!, ratio: NaN } as Stage;
  const both = pair([], true), cues = [...both.cues, { ...both.cues[0]!, piece: 1 }];
  const [alone, together] = [both, { ...both, cues }].map((plan) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [good!, broken] }, plan));
    return levels(engine);
  });
  assert.deepEqual(together, alone);
});

Deno.test("sound turned up past what numbers can hold is never heard, and the rest plays on", () => {
  const plain = pair([], true), [one, two] = plain.lanes, huge = 1e42;
  const squeeze = (gain: number): Effect => (
    {
      kind: "compressor",
      id: thingId("loud"),
      name: "Loud",
      over: 0,
      ratio: 1,
      attack: 0.01,
      release: 0.1,
      gain,
    }
  );
  // Turned up on its own strip, for everything, or by what it's sent to, where a drive would remember it.
  const ways: ((side: number, up: boolean) => Plan)[] = [
    (side, up) => ({ ...plain, lanes: [{ ...one!, side, level: up ? huge : 1 }, two!] }),
    (side, up) => ({ ...plain, lanes: [{ ...one!, side }, { ...two!, side }], level: up ? huge : 1 }),
    (side, up) => ({
      ...plain,
      lanes: [
        { ...one!, side, direct: false, sends: [{ to: 2, level: 1, dial: "s" }] },
        two!,
        { ...two!, id: thingId("back"), through: [squeeze(up ? 900 : 0), warm] },
      ],
    }),
  ];
  for (const [i, way] of ways.entries()) {
    for (const side of [-1, 0, 1]) {
      const said = `${i} on ${side}`,
        [turned, left] = [true, false].map((ever) => {
          const engine = new Engine(rate);
          const play = (up: boolean) => {
            engine.send(follow(way(side, up && ever)));
            render(engine, 9600);
            engine.meters();
            const heard = render(engine, 9600), { loud, left, right } = engine.meters();
            assert.ok([...heard, ...loud, left, right].every(Number.isFinite), said);
            return { heard: heard.some((each) => Math.abs(each) > 0.01), loud: [...loud] };
          };
          engine.send(...begin(held, way(side, false)));
          const during = play(true);
          play(false);
          // It glides all the way back down, like any other level.
          render(engine, 2 * rate);
          return { during, after: play(false) };
        });
      if (i !== 1) assert.ok(turned!.during.heard, `${said} took the other strip with it`);
      turned!.after.loud.forEach((loud, n) => {
        assert.ok(Math.abs(loud - left!.after.loud[n]!) < 0.001, `${said} came back at ${loud}`);
      });
    }
  }
});

Deno.test("by itself, something goes through what it does in the first part that plays it", () => {
  const { song, tune, section } = start(), [at] = wherePlayed(song, tune);
  const made = addEffect(song, [at!]), whole = get(made.song, section, "section");
  const part = whole.parts.find(({ through }) => through.length)!;
  const through = (parts: readonly Part[]) =>
    plan(put(made.song, { ...whole, parts }), { thing: tune }).tracks.map(({ through }) =>
      through.map(({ id }) => id)
    );
  const plainly = { ...part, id: partId("plainly"), through: [] };
  assert.deepEqual(through([part, plainly]), [[made.id]]);
  assert.deepEqual(through([plainly, part]), [[]]);
});

Deno.test("putting a drive on, moving it and taking it off while you listen never clicks", () => {
  drones(false);
  drones(true);
});

Deno.test("two parts through one drive never mix inside it, and what stops is silent again", () => {
  const { song, tune, beat, section } = start(), [a, b] = [tune, beat].map((id) => wherePlayed(song, id));
  const both = [...a!, ...b!], one = addEffect(song, both);
  const [first, second] = get(song, section, "section").parts;
  const only = (part: PartId) => changePart(one.song, section, part, { silent: true });
  const together = render(sounding(one.song), 48128);
  const apart = [render(sounding(only(first!.id)), 48128), render(sounding(only(second!.id)), 48128)];
  together.forEach((each, i) => assert.ok(Math.abs(each - apart[0]![i]! - apart[1]![i]!) < 1e-5));

  const light = firstLight(), walls = light.things.find((each) => each.kind === "room")!;
  const quick = changeSettings(light, walls.id, "room", { seconds: 0.3 });
  const drums = quick.things.find((each) => each.kind === "beat")!;
  const engine = sounding(addEffect(quick, wherePlayed(quick, drums.id)).song);
  render(engine, 96000);
  engine.send({ do: "pause" });
  render(engine, 48000 * 25);
  assert.ok(render(engine, 4800).every((each) => each === 0));
});
