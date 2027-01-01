import assert from "node:assert/strict";
import type { ByHand, Press } from "../web/song/byhand.ts";
import { firstLight } from "../web/song/example.ts";
import { changePart, emptySong, removePart, resize, visit } from "../web/song/edit.ts";
import { addEffect, characters } from "../web/song/effects.ts";
import { addSound } from "../web/song/making.ts";
import {
  type Effect,
  find,
  get,
  type Id,
  type PartId,
  playedBy,
  type Song,
  speedOf,
} from "../web/song/model.ts";
import { kits, type Patch, type Stage } from "../web/song/patch.ts";
import { strips } from "../web/song/mixing.ts";
import { type Plan, plan } from "../web/song/plan.ts";
import { kit, presets } from "../web/song/sounds.ts";
import { put } from "../web/song/things.ts";
import { Engine } from "../web/sound/engine.ts";
import type { Command, Ending } from "../web/sound/messages.ts";
import { Tables } from "../web/sound/tables.ts";
import { Voice } from "../web/sound/voice.ts";
import { same } from "./recordings.ts";
import { begin, follow } from "./commands.ts";
import { thingId } from "./ids.ts";

const rate = 48000;
const perStep = (song: Song) => rate / speedOf(song);

function render(engine: Engine, frames: number, block = 128): { left: Float32Array; right: Float32Array } {
  const left = new Float32Array(frames), right = new Float32Array(frames);
  for (let at = 0; at < frames; at += block) {
    const end = Math.min(frames, at + block);
    engine.render(left.subarray(at, end), right.subarray(at, end));
  }
  return { left, right };
}

function playing(song: Song, loop = true): Engine {
  const engine = new Engine(rate);
  engine.send(...begin(kits(song), plan(song, "song"), { loop }));
  return engine;
}

/** Somewhere for things to come out, just as they are. */
const out = { id: thingId("out"), level: 1, side: 0, through: [], direct: true, sends: [], moved: false };

function touching(patch: Patch, pitch: number, seconds: number): Engine {
  const engine = new Engine(rate);
  engine.send(
    { do: "tune", kits: { s: [patch] } },
    follow({
      steps: 16,
      speed: 8,
      level: 1,
      lanes: [{ ...out, level: 0.7 }],
      tracks: [],
      cues: [],
      rides: [],
      compressors: [],
      ears: [],
    }),
  );
  engine.send({
    do: "byHand",
    notes: { sound: thingId("s"), piece: 0, pitches: [pitch], force: 0.7, seconds, out: out.id, through: [] },
  });
  return engine;
}

const loudest = (samples: Float32Array) =>
  samples.reduce((most, value) => Math.max(most, Math.abs(value)), 0);

/** How much of one frequency is in some samples, in dB. */
function amount(samples: Float32Array, hz: number): number {
  let real = 0, imaginary = 0;
  for (let i = 0; i < samples.length; i++) {
    const window = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / samples.length);
    real += samples[i]! * window * Math.cos(2 * Math.PI * hz * i / rate);
    imaginary += samples[i]! * window * Math.sin(2 * Math.PI * hz * i / rate);
  }
  return 20 * Math.log10(4 * Math.hypot(real, imaginary) / samples.length + 1e-12);
}

const plain = (wave: "saw" | "square" | "triangle"): Patch => ({
  of: thingId("s"),
  rings: false,
  stages: [
    { kind: "envelope", rise: 0.005, fall: 1, hold: 1, tail: 0.1 },
    { kind: "wave", of: thingId("w"), shape: wave, ratio: 1, cents: 0, level: 0.5 },
    { kind: "level", hears: [1], by: 0, level: 1 },
  ],
});

Deno.test("a layer that is a sound fades by itself, and the note ends when everything in it has", () => {
  const life = (fall: number, hold = 0) =>
    ({ kind: "envelope", rise: 0.001, fall, hold, tail: 0.05 }) as const;
  const tone = (ratio: number) =>
    ({ kind: "wave", of: thingId("w"), shape: "sine", ratio, cents: 0, level: 0.5 }) as const;
  const drum = (fall: number): Patch => ({
    of: thingId("s"),
    rings: true,
    stages: [
      life(fall, 1),
      life(1),
      tone(1),
      { kind: "level", hears: [2], by: 1, level: 1 },
      life(0.05),
      tone(8),
      { kind: "level", hears: [5], by: 4, level: 0.5 },
      { kind: "level", hears: [3, 6], by: 0, level: 1 },
    ],
  });
  /** The note by itself, with no room or echo, until it's over. */
  const dry = (patch: Patch) => {
    const voice = new Voice(rate, new Tables(rate), 1), out: number[] = [];
    voice.start(patch, 57, 0.7, rate * 0.1);
    while (voice.active && out.length < rate * 5) {
      voice.render(128);
      out.push(...voice.out);
    }
    return Float32Array.from(out);
  };
  const left = dry(drum(2)), part = (from: number) => left.subarray(from * rate, (from + 0.04) * rate);
  assert.ok(amount(part(0), 1760) > -45, "it starts with the click");
  assert.ok(amount(part(0.06), 1760) < -75, "which has soon gone");
  assert.ok(amount(part(0.06), 220) > -25, "and the body goes on");
  const lasts = (patch: Patch) => dry(patch).length / rate;
  assert.ok(
    lasts(drum(2)) > 1 && lasts(drum(2)) < 1.5,
    "it's over once both have faded, before its own time is up",
  );
  assert.ok(lasts(drum(0.3)) < 0.4, "one that holds lets go by itself");
});

Deno.test("a high note is in tune and adds nothing between its harmonics", () => {
  for (const wave of ["saw", "square", "triangle"] as const) {
    const hz = 440 * 2 ** ((98 - 69) / 12);
    const { left } = render(touching(plain(wave), 98, 2), 16384 + 8192);
    const steady = left.subarray(8192);
    const root = amount(steady, hz);
    assert.ok(root > -30, `${wave} sounds at its pitch`);
    for (let n = 0.5; hz * n < 20000; n++) {
      assert.ok(amount(steady, hz * n) < root - 60, `${wave} is clean at ${Math.round(hz * n)} Hz`);
    }
  }
});

Deno.test("the size of the audio block never changes the music", () => {
  const song = firstLight();
  const a = render(playing(song), rate * 6), b = render(playing(song), rate * 6, 441);
  let most = 0;
  for (let i = 0; i < a.left.length; i++) most = Math.max(most, Math.abs(a.left[i]! - b.left[i]!));
  assert.ok(most < 0.002, `differs by ${most}`);
});

Deno.test("pausing lets notes ring out", () => {
  const song = firstLight();
  const engine = playing(song);
  render(engine, rate * 4);
  engine.send({ do: "pause" });
  const { left } = render(engine, rate * 9);
  const level = (from: number) => loudest(left.subarray(from, from + 2048));
  assert.ok(level(0) > 0.01);
  assert.ok(level(rate * 1.2) > 1e-4, "the tail is still there after a second");
  assert.ok(level(rate * 8) < 1e-5, "and it ends");
  assert.equal(engine.sounding().length, 0);
});

Deno.test("what you were trying stops at once, echoes and all, without a click", () => {
  const song = firstLight(), engine = playing(song);
  render(engine, rate * 6);
  const before = render(engine, 4800);
  engine.send({ do: "pause" }, follow(plan(song, "song"), "cut"));
  assert.equal(engine.sounding().length, 0);
  const after = render(engine, 4800);
  assert.ok(loudest(before.left) > 0.05);
  assert.ok(Math.abs(after.left[0]! - before.left.at(-1)!) < 0.02 * loudest(before.left));
  assert.ok(loudest(after.left.subarray(rate * 0.02)) < 1e-4, "still sounding after 20 ms");
  // What comes next sounds just as it would have from quiet.
  engine.send({ do: "play", from: 0 });
  const [again, fresh] = [engine, playing(song)].map((each) => render(each, rate).left);
  assert.ok(again!.every((value, i) => Math.abs(value - fresh![i]!) < 1e-3));
});

Deno.test("while music plays, trying something else cuts only the notes it takes away", () => {
  const song = firstLight();
  const section = song.things.find((each) => each.kind === "section")!;
  const bass = section.parts.findIndex(({ stretches }) =>
    song.things.find(({ id }) => id === stretches[0]!.plays)?.name.startsWith("Bass")
  );
  assert.ok(bass >= 0);
  const without = {
    ...song,
    things: song.things.map((each) =>
      each === section ? { ...section, parts: section.parts.filter((_, i) => i !== bass) } : each
    ),
  };
  const left = (next: Song, cuts: boolean) => {
    const engine = playing(song);
    render(engine, Math.round(perStep(song) * 1.5));
    const all = engine.sounding().length;
    engine.send(follow(plan(next, "song"), cuts ? "cut" : "ring"));
    return all - engine.sounding().length;
  };
  assert.equal(left(without, false), 0);
  assert.equal(left(without, true), 1, "only the bass stops");
  assert.equal(left({ ...song, level: 0.5 }, true), 0);
});

Deno.test("a note that's sounding ends where the song says it does now", () => {
  const step = rate / 8, held = { at: 2, pitch: 69 };
  /** Whether it's sounding at each of these steps, if its length changes on the way. */
  const sounds = (
    first: Held,
    then: Partial<Plan>,
    when: number,
    at: number[],
    { cut = false, rings = false } = {},
  ) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [{ ...pure(), rings }] }, onePart([first])));
    render(engine, Math.round(step * when));
    engine.send(follow({ ...onePart([first]), ...then }, cut ? "cut" : "ring"));
    const { left } = render(engine, step * 40);
    return at.map((each) => {
      const from = Math.round((each - when) * step);
      return loudest(left.subarray(from, from + step / 2)) > 1e-3;
    });
  };
  const notes = (...all: Held[]) => ({ cues: onePart(all).cues });
  const short = { ...held, length: 4 }, long = { ...held, length: 12 };
  assert.deepEqual(sounds(short, notes(short), 4, [5, 8, 13]), [true, false, false]);
  assert.deepEqual(sounds(short, notes(long), 4, [5, 8, 13, 16]), [true, true, true, false], "longer");
  assert.deepEqual(sounds(long, notes(short), 4, [5, 8, 13]), [true, false, false], "shorter");
  assert.deepEqual(sounds(long, notes(short), 9, [11, 13]), [false, false], "already past its end");
  // Once you've let go it can't be taken back.
  assert.deepEqual(sounds(short, notes(long), 8, [10, 13]), [false, false], "over before it got longer");
  // Something later in the same part changes, and this goes on through it.
  const later = { at: 20, pitch: 72, length: 4 };
  assert.deepEqual(sounds(long, notes(long, later), 4, [5, 13, 21], { cut: true }), [true, true, true]);
  assert.deepEqual(
    sounds(long, notes(later), 4, [5, 13, 21], { cut: true }),
    [false, false, true],
    "taken away",
  );
  // A bell rings for as long as it rings, whatever you wrote.
  assert.deepEqual(sounds(long, notes(short), 4, [5, 9]), [true, false]);
  assert.deepEqual(sounds(long, notes(short), 4, [5, 9], { rings: true }), [true, true], "rings by itself");
  // At half the speed, what's left of it lasts twice as long.
  assert.deepEqual(sounds(long, { speed: 4 }, 8, [18, 22]), [true, false], "slower");
});

/** How many notes are sounding at each of these steps, while the song changes on the way. */
function counts(
  first: Plan,
  changes: readonly (readonly [step: number, plan: Plan, ending?: Ending])[],
  steps: readonly number[],
  patch = pure(0.002, 0.01),
): number[] {
  const engine = new Engine(rate), found = new Map<number, number>();
  engine.send(...begin({ s: [patch] }, first));
  let now = 0;
  const until = (step: number) => {
    render(engine, Math.round(step * rate / 8) - Math.round(now * rate / 8));
    now = step;
  };
  for (const at of [...changes.map(([at]) => at), ...steps].toSorted((a, b) => a - b)) {
    until(at);
    if (steps.includes(at)) found.set(at, engine.sounding().length);
    for (const [when, plan, ending] of changes) if (when === at) engine.send(follow(plan, ending));
  }
  return steps.map((step) => found.get(step)!);
}

Deno.test("a note you take away is let go, whatever else its melody plays, and putting it back won't start it", () => {
  const long = { at: 2, pitch: 69, length: 12 }, later = { at: 20, pitch: 72, length: 4 };
  for (const rest of [[], [later]]) {
    const all = onePart([long, ...rest]), without = onePart(rest);
    assert.deepEqual(counts(all, [[4, without]], [3, 5]), [1, 0]);
    assert.deepEqual(counts(all, [[4, without], [4.5, all]], [3, 5, 8]), [1, 0, 0]);
  }
});

Deno.test("what you tried and turned down stops when you try something else, even if you looked away between", () => {
  const [kept, tried, next] = [69, 72, 76].map((pitch) => onePart([{ at: 2, pitch, length: 12 }]));
  const ringing = pure(0.002, 2), looks = [[1, tried!, "cut"], [3, kept!]] as const;
  assert.deepEqual(counts(kept!, looks, [2.5, 5], ringing), [1, 1], "it rings out");
  assert.deepEqual(counts(kept!, [...looks, [4, next!, "cut"]], [2.5, 5], ringing), [1, 0]);
});

Deno.test("a note longer than its loop ends on time every round, however often the song changes", () => {
  const loop = (length: number, tempo = 120) => ({
    ...onePart([{ at: 0, pitch: 69, length }], tempo),
    steps: 16,
  });
  // It's still going from the last time round until four steps into each one.
  assert.deepEqual(counts(loop(20), [], [15, 18, 19.5, 20.5, 35, 37]), [1, 2, 2, 1, 2, 1]);
  assert.deepEqual(counts(loop(20), [[18.5, loop(18)]], [18, 18.7, 31, 33]), [2, 1, 1, 2]);
  const turning = Array.from({ length: 60 }, (_, i) => [i + 0.5, loop(20, 120 + i % 2 / 100)] as const);
  assert.deepEqual(counts(loop(20), turning, [15, 18, 20.5, 35, 37, 53]), [1, 2, 1, 2, 1, 1]);
});

Deno.test("when two notes are on the same place, each ends by itself", () => {
  const short = { at: 0, pitch: 69, length: 3 }, long = { ...short, length: 12 };
  const both = onePart([short, long]);
  assert.deepEqual(counts(both, [], [1, 5, 13]), [2, 1, 0]);
  assert.deepEqual(counts(both, [[1, onePart([long])]], [0.5, 2, 5, 13]), [2, 1, 1, 0], "the short one goes");
  assert.deepEqual(counts(both, [[1, onePart([short])]], [0.5, 2, 5]), [2, 1, 0], "the long one goes");
  // They're the same but for how hard they're played, so that says which one is left.
  const loud = (...changes: Plan[]) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [pure()] }, onePart([{ ...short, force: 1 }, { ...long, force: 0.2 }])));
    render(engine, rate / 8);
    engine.send(...changes.map((each) => follow(each, "cut")));
    render(engine, rate / 10);
    return loudest(render(engine, rate / 10).left);
  };
  const [soft, hard] = [long, short].map((each) => loud(onePart([each])));
  assert.ok(hard! > 5 * soft!, `${hard} and ${soft}`);
});

Deno.test("a note goes on while the song still has it where you are, though it begins somewhere else", () => {
  const at = (at: number, length = 8) => onePart([{ at, pitch: 69, length }]);
  assert.deepEqual(counts(at(4), [[6, at(2)]], [5, 7, 9, 11]), [1, 1, 1, 0], "it began sooner");
  assert.deepEqual(counts(at(4), [[6, at(5.5)]], [5, 7, 13, 14]), [1, 1, 1, 0], "it began later");
  assert.deepEqual(counts(at(4), [[6, at(10)]], [5, 7, 11, 19]), [1, 0, 1, 0], "it hasn't begun yet");
  const waits = onePart([{ at: 10, pitch: 69, length: 8 }]),
    two = onePart([2, 4].map((at) => (
      { at, pitch: 69, length: at === 2 ? 20 : 8 }
    )));
  assert.deepEqual(counts(at(4), [[6, waits, "cut"]], [5, 7], pure(0.002, 2)), [1, 0], "so it makes way");
  assert.deepEqual(counts(at(4), [[6, two]], [5, 7, 11, 13]), [1, 1, 1, 0], "it's still the one it was");
  // Held from the last time round, which was 64 steps.
  const over = counts(at(60), [[66, at(62)]], [65, 67, 69, 71]);
  assert.deepEqual(over, [1, 1, 1, 0]);
});

Deno.test("taking a drum or a visit away leaves another that plays at the same time", () => {
  const hit = { at: 0, pitch: 69, length: 12 }, one = onePart([hit]), [cue] = one.cues, [track] = one.tracks;
  const high: Patch = {
    ...pure(),
    stages: pure().stages.map((each) => each.kind === "wave" ? { ...each, ratio: 2 } : each),
  };
  const left = (first: Partial<Plan>, then: Partial<Plan>) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [pure(), high] }, { ...one, ...first }));
    render(engine, rate / 4);
    engine.send(follow({ ...one, ...first, ...then }, "cut"));
    assert.equal(engine.sounding().length, 1);
    render(engine, rate / 10);
    const { left } = render(engine, rate / 4);
    return [440, 880].map((hz) => amount(left, hz));
  };
  const [low, top] = left({ cues: [cue!, { ...cue!, piece: 1 }] }, { cues: [{ ...cue!, piece: 1 }] });
  assert.ok(top! > low! + 30, "the other drum");
  const tracks = [track!, { ...track!, key: "b", visits: ["b"], level: 0.1 }];
  const [both] = left({ tracks, cues: [cue!, { ...cue!, track: 1 }] }, { cues: [{ ...cue!, track: 1 }] });
  const [alone] = left({ tracks, cues: [cue!, { ...cue!, track: 1 }] }, { cues: [cue!] });
  assert.ok(Math.abs(alone! - both! - 20) < 1, "the quiet visit, and not the loud one");
});

Deno.test("a sound that stops ringing by itself lets go when it would have if you'd played it that way", () => {
  const sound = (rings: boolean, hold: number): Patch => {
    const { stages } = pure(0.002, 0.01);
    return {
      of: thingId("s"),
      rings,
      stages: stages.map((each) => each.kind === "envelope" ? { ...each, hold, fall: 1 } : each),
    };
  };
  /** A note three steps long. Each step is an eighth of a second, and the sound falls for one second. */
  const ends = (first: Patch, then: Patch) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [first] }, onePart([{ at: 0, pitch: 69, length: 3 }]), { loop: false }));
    render(engine, rate / 8);
    engine.send({ do: "tune", kits: { s: [then] } });
    return [2, 4, 7, 9].map((step) => {
      render(engine, Math.round(step * rate / 8 - engine.position * rate / 8));
      return engine.sounding().length;
    });
  };
  assert.deepEqual(ends(sound(true, 0), sound(true, 0.5)), [1, 1, 1, 0], "once it has risen and fallen");
  assert.deepEqual(ends(sound(true, 0.5), sound(false, 0.5)), [1, 0, 0, 0], "at the end of the note");
  assert.deepEqual(ends(sound(false, 0.5), sound(true, 0.5)), [1, 1, 1, 0], "past the end of the note");
});

Deno.test("a note you've let go of makes room once it has died away, even if it got longer meanwhile", () => {
  const step = rate / 8, short = { at: 2, pitch: 69, length: 4 }, engine = new Engine(rate);
  engine.send(...begin({ s: [pure(0.005, 0.5)] }, onePart([short])));
  render(engine, step * 7);
  assert.equal(engine.sounding().length, 1, "its tail");
  engine.send(follow(onePart([{ ...short, length: 50 }])));
  render(engine, step * 20);
  assert.equal(engine.sounding().length, 0);
});

Deno.test("trying something else also stops what you played by hand, and nothing that's still in the song", () => {
  const engine = new Engine(rate),
    song = onePart([{ at: 0, pitch: 69 }]),
    touch = { sound: thingId("s"), piece: 0 };
  engine.send(...begin({ s: [pure()] }, song));
  render(engine, rate / 8);
  engine.send({
    do: "byHand",
    notes: { ...touch, pitches: [72], force: 0.7, seconds: 2, out: out.id, through: [] },
  });
  render(engine, rate / 8);
  assert.equal(engine.sounding().length, 2);
  engine.send(follow({ ...song }, "cut"));
  assert.equal(engine.sounding().length, 1);
});

/** A key held down. */
const key = (pitch: number, like: Partial<Press> = {}) => ({
  do: "press",
  key: String(pitch),
  notes: { sound: thingId("s"), piece: 0, pitches: [pitch], force: 0.7, out: out.id, through: [], ...like },
} as const);

Deno.test("each key you hold sounds until you let go of it, whatever else you play or stop", () => {
  const engine = new Engine(rate);
  const down = () => engine.sounding().filter(({ held }) => held === Infinity).length;
  engine.send({ do: "tune", kits: { s: [pure()] } }, follow(onePart([{ at: 0, pitch: 69, length: 12 }])));
  engine.send(key(60), key(64), key(67));
  const after = (...commands: Command[]) => {
    engine.send(...commands);
    return [down(), loudest(render(engine, rate / 2).left) > 0.01];
  };
  assert.deepEqual(after(), [3, true]);
  render(engine, rate * 30);
  assert.deepEqual(after(), [3, true], "however long that is");
  assert.deepEqual(after({ do: "release", key: "64" }), [2, true]);
  assert.deepEqual(after({ do: "byHand", notes: { ...key(60).notes, seconds: 0.1 } }), [2, true], "a tap");
  assert.deepEqual(after({ do: "play", from: 0 }), [2, true]);
  assert.deepEqual(after({ do: "pause" }), [2, true]);
  assert.deepEqual(after(key(60)), [2, true], "the same key again");
  assert.deepEqual(
    after({ do: "release", key: "60" }, { do: "release", key: "67" }),
    [0, true],
    "its tail",
  );
  render(engine, rate * 5);
  assert.deepEqual(after(), [0, false]);
  // A note of the song's isn't any key's, even where there was one before.
  engine.send({ do: "play", from: 0 });
  render(engine, rate / 8);
  engine.send({ do: "release", key: "60" });
  render(engine, rate / 8);
  assert.deepEqual(engine.sounding().map(({ held }) => held), [1.5]);
  engine.send({ do: "pause" });
  engine.send(key(60), { do: "leave" });
  assert.equal(down(), 0, "another song");
});

Deno.test("a drum you tap rings as long as it does in the song, and hitting it again doesn't stop it", () => {
  const drum: Patch = { ...pure(0.002, 0.3), rings: true };
  const hit = (pitch: number, up: number | null, before = 0) => {
    const engine = new Engine(rate), left = new Float32Array(rate);
    engine.send({ do: "tune", kits: { s: [drum] } }, follow(onePart([])));
    const times = new Map<number, Command[]>([[before, [key(pitch)]]]);
    if (up !== null) times.set(before + up, [{ do: "release", key: String(pitch) }]);
    for (let at = 0; at < 100; at++) {
      engine.send(...times.get(at) ?? []);
      left.set(render(engine, rate / 100).left, at * rate / 100);
    }
    return left;
  };
  const held = hit(45, null);
  assert.ok(loudest(held.subarray(rate / 5)) > 1e-3, "it's still ringing after a fifth of a second");
  same(hit(45, 2), held);
  const engine = new Engine(rate), again = hit(45, null, 10);
  engine.send({ do: "tune", kits: { s: [drum] } }, follow(onePart([])), key(45));
  render(engine, rate / 10);
  engine.send(key(45));
  const both = render(engine, rate / 2).left;
  assert.ok(
    loudest(both.map((value, i) => value - held[i + rate / 10]! - again[i + rate / 10]!)) < 1e-6,
    "you hear both",
  );
});

Deno.test("each key you hold goes its own way as the song changes, even if they went the same way before", () => {
  const warm: Effect = { ...characters.drive[0]!, id: thingId("warm") }, other = thingId("other");
  const song = { ...onePart([]), lanes: [{ ...out, level: 0.9 }, { ...out, id: other, level: 0.1 }] };
  type Key = ReturnType<typeof key>;
  /** What you hear once it has settled, holding these from the start and sending them another way in the middle. */
  const hear = (start: readonly Key[], then: readonly Key[] = []) => {
    const engine = new Engine(rate);
    engine.send({ do: "tune", kits: { s: [plain("saw")], t: [plain("saw")] } }, follow(song), ...start);
    render(engine, rate / 4);
    engine.send({ do: "steer", ways: new Map(then.map(({ key, notes }) => [key, notes])) });
    render(engine, rate / 4);
    return render(engine, rate / 4).left;
  };
  const off = (a: Float32Array, b: Float32Array) => loudest(a.map((value, i) => value - b[i]!));
  /** Two keys that have nothing to do with each other. */
  const apart = (one: Key, two: Key) => {
    const [a, b] = [hear([one]), hear([two])];
    return a.map((value, i) => value + b[i]!);
  };
  const low = key(45), high = key(64), elsewhere = key(64, { sound: thingId("t") });
  const changes: [string, Partial<Press>][] = [["a quieter strip", { out: other }], ["a drive", {
    through: [warm],
  }]];
  for (const [name, change] of changes) {
    const lower = key(45, change), higher = key(64, change);
    assert.ok(off(hear([low, high]), apart(low, higher)) > 0.01, `you can hear ${name}`);
    assert.ok(off(hear([low, high], [low, higher]), apart(low, higher)) < 1e-4, `${name}, for one of them`);
    assert.ok(off(hear([low, high], [lower, higher]), hear([lower, higher])) < 1e-4, `${name}, for both`);
    assert.ok(
      off(hear([low, elsewhere], [lower, elsewhere]), apart(lower, elsewhere)) < 1e-4,
      `${name}, for one of two sounds`,
    );
  }
});

Deno.test("what you hold goes on while you try one thing after another, and goes without a compressor that's gone", () => {
  const press: Effect = { ...characters.compressor.at(-1)!, id: thingId("e") };
  for (const playing of [false, true]) {
    const engine = new Engine(rate), song = { ...onePart([]), compressors: [press.id] };
    const down = key(57, { through: [press] }), tap = { ...key(69).notes, seconds: 5 };
    engine.send({ do: "tune", kits: { s: [plain("saw")] } }, follow(song));
    if (playing) engine.send({ do: "play", from: 0 });
    engine.send(down, { do: "byHand", notes: tap });
    render(engine, rate / 4);
    assert.equal(engine.sounding().length, 2);
    engine.send(follow({ ...song, compressors: [] }, "cut"), {
      do: "steer",
      ways: new Map([[down.key, key(57).notes]]),
    });
    render(engine, rate / 4);
    assert.deepEqual(engine.sounding().map(({ held }) => held), [Infinity], "and what you tapped is cut");
    const plainly = new Engine(rate);
    plainly.send({ do: "tune", kits: { s: [plain("saw")] } }, follow(song), key(57));
    render(plainly, rate / 2);
    const [now, wanted] = [engine, plainly].map((each) => render(each, rate / 4).left);
    assert.ok(loudest(now!.map((value, i) => value - wanted![i]!)) < 1e-4);
    engine.send({ do: "release", key: down.key });
    render(engine, rate / 100);
    assert.equal(engine.sounding().length, 1, "it's dying away");
    engine.send(follow(song, "cut"));
    assert.equal(engine.sounding().length, 0, "and you aren't holding it now");
  }
});

Deno.test("a key you hold begins again when its sound is made another way, and not when it's only turned", () => {
  const hear = (from: Patch, to: Patch, held = true) => {
    const engine = new Engine(rate), notes = { ...key(57).notes, seconds: 9 };
    engine.send(
      { do: "tune", kits: { s: [from] } },
      follow(onePart([])),
      held ? key(57) : { do: "byHand", notes },
    );
    render(engine, rate / 4);
    engine.send({ do: "tune", kits: { s: [to] } });
    render(engine, rate / 4);
    return { age: engine.sounding()[0]!.age, left: render(engine, rate / 4).left };
  };
  const saw = plain("saw"), [envelope, wave, level] = saw.stages;
  const second: Stage = { ...wave as Extract<Stage, { kind: "wave" }>, of: thingId("x"), ratio: 2 };
  const fuller: Patch = {
    ...saw,
    stages: [envelope!, wave!, second, { ...level as Extract<Stage, { kind: "level" }>, hears: [1, 2] }],
  };
  const moved = hear(saw, plain("square")), again = hear(saw, fuller);
  assert.ok(Math.abs(moved.age - 0.5) < 0.01);
  assert.ok(Math.abs(again.age - 0.25) < 0.01);
  const alone = hear(fuller, fuller).left;
  assert.ok(Math.abs(loudest(again.left) - loudest(alone)) < 0.02 * loudest(alone), "it's only the new one");
  assert.ok(Math.abs(hear(saw, fuller, false).age - 0.5) < 0.01, "a tap goes on as it was");
});

Deno.test("what you press next leaves the last thing you pressed to ring out where it was", () => {
  const warm: Effect = { ...characters.drive[0]!, id: thingId("warm") };
  const song = {
    ...onePart([]),
    lanes: [{ ...out, level: 0.9 }, { ...out, id: thingId("other"), level: 0.2 }],
  };
  const first = {
    sound: thingId("s"),
    piece: 0,
    pitches: [57],
    force: 0.9,
    seconds: 1,
    out: out.id,
    through: [warm],
  };
  const next = { ...first, pitches: [76], out: thingId("other"), through: [] },
    nothing = { ...first, pitches: [] };
  const hear = (...presses: ByHand[]) => {
    const engine = new Engine(rate);
    engine.send({ do: "tune", kits: { s: [plain("saw")] } }, follow(song));
    return presses.map((notes) => {
      engine.send({ do: "byHand", notes });
      return render(engine, rate / 8).left;
    })[1]!;
  };
  const both = hear(first, next), rung = hear(first, nothing), alone = hear(nothing, next);
  assert.ok(Math.min(...[rung, alone].map(loudest)) > 0.001, "you can hear both");
  assert.ok(loudest(both.map((value, i) => value - rung[i]! - alone[i]!)) < 1e-6);
  const clean = hear({ ...first, through: [] }, nothing);
  assert.ok(loudest(rung.map((value, i) => value - clean[i]!)) > 0.001, "and through what it was given");
});

Deno.test("pressing something again and again sounds the way it does in the song, whatever it goes through", () => {
  const ways = [...characters.drive, ...characters.compressor];
  // Soon enough that the last is still dying away, and so late that there has been silence in between.
  for (const [steps, like] of [2, 4].flatMap((steps) => ways.map((like) => [steps, like] as const))) {
    const through = [{ ...like, id: thingId("e") }], presses = [0, 1, 2, 3];
    const song = {
      ...onePart(presses.map((i) => ({ at: i * steps, pitch: 57, length: 1, force: 0.9 }))),
      compressors: like.kind === "compressor" ? [thingId("e")] : [],
    };
    const notes = {
      sound: thingId("s"),
      piece: 0,
      pitches: [57],
      force: 0.9,
      seconds: 1 / 8,
      out: out.id,
      through,
    };
    const engines = [new Engine(rate), new Engine(rate)], [hand, inSong] = engines;
    inSong!.send(
      ...begin({ s: [plain("square")] }, { ...song, tracks: [{ ...song.tracks[0]!, through }] }),
    );
    hand!.send({ do: "tune", kits: { s: [plain("square")] } });
    for (const i of presses) {
      // You may have changed something else in the song since the last one.
      hand!.send(follow({ ...song, cues: [] }), { do: "byHand", notes });
      const [pressed, played] = engines.map((each) => render(each, steps * rate / 8).left);
      const off = loudest(pressed!.map((value, n) => value - played![n]!));
      assert.ok(
        off < 1e-3 * loudest(played!),
        `${like.name}, press ${i + 1} every ${steps} steps: ${off} out`,
      );
    }
  }
});

/** A press of a square wave through some effects, and how it comes out. */
const pressed = (through: readonly Effect[], way: Partial<ByHand> = {}): Command => ({
  do: "byHand",
  notes: {
    sound: thingId("s"),
    piece: 0,
    pitches: [57],
    force: 0.9,
    seconds: 1 / 8,
    out: out.id,
    through,
    ...way,
  },
});
const quiet = () => follow({ ...onePart([]), cues: [] });

Deno.test("something you pressed long ago sounds the same when you press it again, whatever has changed since", () => {
  for (const like of [...characters.drive, ...characters.compressor]) {
    const press = pressed([{ ...like, id: thingId("e") }]), engine = new Engine(rate);
    engine.send({ do: "tune", kits: { s: [plain("square")] } }, quiet(), press);
    const first = render(engine, rate / 4).left;
    render(engine, 10 * rate);
    engine.send(quiet());
    render(engine, rate);
    engine.send(press);
    const again = render(engine, rate / 4).left, off = loudest(again.map((value, n) => value - first[n]!));
    assert.ok(loudest(first) > 0.01 && off < 0.01 * loudest(first), `${like.name}: ${off} out`);
  }
});

Deno.test("pressing it another way leaves what's still ringing to go the way it went", () => {
  const [drive, press] = [characters.drive[0]!, characters.compressor.at(-1)!].map((like, i) => ({
    ...like,
    id: thingId(`e${i}`),
  }));
  const ring = (then: readonly Effect[], way: Partial<ByHand> = {}) => {
    const engine = new Engine(rate);
    engine.send({ do: "tune", kits: { s: [plain("square")] } }, quiet(), pressed([drive!]));
    render(engine, rate / 16);
    // No notes, so all you hear is what was there.
    engine.send(pressed(then, { pitches: [], ...way }));
    return render(engine, rate / 8).left;
  };
  const same = ring([drive!]);
  assert.ok(loudest(same) > 0.01);
  for (const other of [ring([]), ring([press!]), ring([drive!, press!]), ring([], { out: null })]) {
    assert.ok(loudest(other.map((value, n) => value - same[n]!)) < 1e-6);
  }
});

Deno.test("another song leaves what was ringing as it was, and starts with nothing left over", () => {
  const through = [{ ...characters.compressor.at(-1)!, id: thingId("e") }];
  const kits = { s: [plain("saw")] }, others = { s: [plain("square")] };
  const first = onePart([{ at: 0, pitch: 57 }]), [track] = first.tracks;
  const one = { ...first, lanes: [{ ...out, level: 0.5 }] };
  const other = {
    ...first,
    lanes: [{ ...out, level: 0.05, side: 1 }],
    tracks: [{ ...track!, level: 0.3, through }],
  };
  const ring = (...then: Command[]) => {
    const engine = new Engine(rate);
    engine.send(...begin(kits, one));
    render(engine, rate / 4);
    engine.send({ do: "pause" }, ...then, { do: "move", to: 0 });
    return { engine, lit: engine.sounding().length, tail: render(engine, rate / 4).left };
  };
  const open: Command[] = [{ do: "leave" }, { do: "tune", kits: others }, follow(other)];
  const { engine, tail, lit } = ring(...open), left = ring();
  assert.ok(loudest(left.tail) > 0.01);
  same(tail, left.tail);
  assert.deepEqual([left.lit, lit], [1, 0], "nothing in this song is what you're hearing");
  render(engine, 4 * rate);
  const fresh = new Engine(rate), play = { do: "play", from: 0 } as const;
  fresh.send({ do: "tune", kits: others }, follow(other), play);
  engine.send(play);
  const [now, clean] = [engine, fresh].map((each) => render(each, rate / 2).right);
  assert.ok(loudest(clean!) > 1e-3);
  assert.ok(loudest(now!.map((value, i) => value - clean![i]!)) < 1e-5);
});

Deno.test("something new takes nothing over from what's gone, even if it gets the same id", () => {
  const first = onePart([{ at: 0, pitch: 57 }]), without = { ...first, cues: [], tracks: [], lanes: [] };
  const ring = (...then: Command[]) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [plain("saw")] }, first));
    render(engine, rate / 4);
    engine.send({ do: "pause" }, { do: "tune", kits: {} }, follow(without));
    render(engine, rate / 100);
    engine.send(...then);
    engine.meters();
    const lit = engine.sounding().length, tail = render(engine, rate / 4).left;
    return { lit, tail, loud: engine.meters().loud[0] };
  };
  const strip = { ...first, cues: [], lanes: [{ ...out, level: 0.05, side: 1 }] };
  const { lit, tail, loud } = ring({ do: "tune", kits: { s: [plain("square")] } }, follow(strip)),
    left = ring();
  assert.ok(loudest(left.tail) > 0.01);
  same(tail, left.tail);
  assert.equal(lit, 0, "the new sound has made no sound yet");
  assert.equal(loud, 0, "nothing has come out on the new strip");
});

Deno.test("taking a sound away while it's held lets go of it, and the next one lights up as usual", () => {
  const song = onePart([{ at: 0, pitch: 57 }]), kits: Command = { do: "tune", kits: { s: [plain("saw")] } };
  for (const start of [{ do: "play", from: 0 }, pressed([], { seconds: 8 })] as const) {
    const engine = new Engine(rate);
    engine.send(kits, follow(song), start);
    assert.ok(loudest(render(engine, rate / 4).left) > 0.01);
    engine.send({ do: "tune", kits: {} }, follow({ ...song, cues: [], tracks: [], lanes: [] }));
    render(engine, rate);
    assert.ok(loudest(render(engine, rate / 4).left) < 1e-4, start.do);
    engine.send({ do: "pause" }, kits, follow(song), { do: "play", from: 0 });
    render(engine, rate / 4);
    assert.equal(engine.sounding().length, 1);
  }
});

Deno.test("a new compressor does nothing for what's left of one that's gone, even if it gets the same id", () => {
  const id = thingId("e"), sound = thingId("s"), one = onePart([{ at: 0, pitch: 57, force: 1 }]);
  const how: Effect = { ...characters.compressor.at(-1)!, id }, pushed: Effect = { ...how, by: sound };
  const song = { ...one, compressors: [id] }, play: Command = { do: "play", from: 0 };
  const ears = [{ by: sound, hears: [sound] }];
  const kits: Command = { do: "tune", kits: { s: [plain("saw")] } }, none: Command = { do: "tune", kits: {} };
  const empty: Partial<Plan> = { cues: [], tracks: [], lanes: [] };
  // What's playing, and what goes: the sound with everything it goes through, or only the compressor.
  const ways: readonly [string, Plan, Command, Command][] = [
    ["a part", { ...song, tracks: [{ ...one.tracks[0]!, through: [how] }] }, play, none],
    ["a strip", { ...song, lanes: [{ ...out, through: [how] }] }, play, none],
    ["a strip another sound pushes", { ...song, lanes: [{ ...out, through: [pushed] }], ears }, play, none],
    ["something you pressed", song, pressed([how], { seconds: 1 }), none],
    ["something you pressed, and only the compressor goes", song, pressed([how], { seconds: 1 }), kits],
  ];
  for (const [name, plan, start, left] of ways) {
    const engine = new Engine(rate);
    engine.send(kits, follow(plan), start);
    render(engine, rate / 4);
    assert.ok(engine.meters().pressed[1]! > 1, `${name}: it's held down`);
    engine.send({ do: "pause" }, left, follow({ ...one, ...empty, compressors: [] }));
    assert.ok(loudest(render(engine, rate / 100).left) > 1e-3, `${name}: it's still ringing`);
    // Nothing has come out yet on the strip the new one is on.
    const next = { ...out, id: thingId("next"), through: plan.ears.length ? [pushed] : [how] };
    engine.send(kits, follow({ ...plan, ...empty, lanes: [next] }));
    engine.meters();
    render(engine, rate / 20);
    assert.deepEqual([...engine.meters().pressed], [0, 0], name);
  }
});

Deno.test("what you cut leaves nothing behind in what a part goes through, or in how loud it is", () => {
  const loud = onePart([{ at: 0, pitch: 57, force: 1 }]), [track] = loud.tracks;
  for (
    const like of Object.values(characters).flat().filter(({ kind }) =>
      kind === "drive" || kind === "compressor"
    )
  ) {
    const quiet = { ...loud, tracks: [{ ...track!, level: 0.2, through: [{ ...like, id: thingId("e") }] }] };
    const hear = (...before: Command[]) => {
      const engine = new Engine(rate);
      engine.send({ do: "tune", kits: { s: [plain("square")] } }, ...before);
      if (before.length) render(engine, rate / 4);
      engine.send({ do: "pause" }, follow(quiet, "cut"), { do: "play", from: 0 });
      // What was cut is gone after a hundredth of a second.
      return render(engine, rate / 4).left.subarray(rate / 50);
    };
    const clean = hear();
    for (const was of [{ ...quiet, tracks: [{ ...quiet.tracks[0]!, level: 1 }] }, quiet]) {
      const heard = hear(follow(was), { do: "play", from: 0 });
      assert.ok(loudest(heard.map((value, i) => value - clean[i]!)) < 1e-3 * loudest(clean), like.name);
    }
  }
});

Deno.test("a part's effects have let go by the next note, if there's time enough between", () => {
  for (const like of characters.compressor) {
    const song = onePart([0, 48].map((at) => ({ at, pitch: 57, length: 2, force: 1 }))),
      [track] = song.tracks;
    const engine = new Engine(rate), through = [{ ...like, id: thingId("e") }];
    engine.send(...begin({ s: [plain("square")] }, { ...song, tracks: [{ ...track!, through }] }));
    const all = render(engine, 7 * rate).left,
      [first, next] = [0, 6].map((at) => all.subarray(at * rate, (at + 1) * rate));
    assert.ok(loudest(first!) > 0.01);
    assert.ok(loudest(first!.map((value, i) => value - next![i]!)) < 1e-3, like.name);
  }
});

Deno.test("taking away somewhere you send to never clicks, whatever it goes through or sends to", () => {
  const steepest = (samples: Float32Array) =>
    samples.reduce((most, value, i) => i ? Math.max(most, Math.abs(value - samples[i - 1]!)) : 0, 0);
  const alone = onePart([{ at: 0, pitch: 57 }]),
    [back, next] = ["back", "next"].map((id) => ({ ...out, id: thingId(id) }));
  const send = (to: number) => [{ to, level: 1, dial: "send" }];
  const through = (like?: Partial<Effect>) => like ? [{ ...like, id: thingId("e") } as Effect] : [];
  for (const like of [undefined, characters.drive[0], characters.compressor.at(-1)]) {
    const all = {
      ...alone,
      lanes: [{ ...out, sends: send(1) }, { ...back!, through: through(like), sends: send(2) }, next!],
    };
    for (const lanes of [[out], [out, next!], [next!, out]]) {
      const fewer = { ...alone, lanes, tracks: [{ ...alone.tracks[0]!, out: lanes.indexOf(out) }] };
      // Anywhere in the wave, as some places hide a jump.
      for (let more = 0; more < 110; more += 10) {
        const engine = new Engine(rate);
        engine.send(...begin({ s: [pure()] }, all));
        const before = render(engine, 9600 + more).left;
        engine.send(follow(fewer));
        const after = render(engine, 4800).left, joined = Float32Array.of(before.at(-1)!, ...after);
        assert.ok(
          steepest(joined) < 1.15 * steepest(before.subarray(4800)),
          `${like?.kind}, ${lanes.length} left`,
        );
      }
    }
  }
});

Deno.test("a song that ends lets go of every note it's holding", () => {
  const engine = new Engine(rate);
  engine.send(...begin({ s: [pure()] }, onePart([{ at: 60, pitch: 69 }]), { from: 60, loop: false }));
  render(engine, rate);
  assert.equal(engine.playing, false);
  render(engine, rate);
  assert.equal(engine.sounding().length, 0);
});

Deno.test("what you press is heard even when the song changes straight after, and the next press lets it go", () => {
  const notes = {
    sound: thingId("s"),
    piece: 0,
    pitches: [57],
    force: 0.9,
    seconds: 9,
    out: out.id,
    through: [],
  };
  const engine = new Engine(rate), song = onePart([]), press = { do: "byHand", notes } as const;
  engine.send({ do: "tune", kits: { s: [pure()] } }, follow(song));
  engine.send(press, follow({ ...song }));
  assert.ok(loudest(render(engine, rate / 8).left) > 0.001);
  engine.send(press);
  render(engine, rate / 2);
  assert.equal(engine.sounding().length, 1);
});

Deno.test("a note still held from the last time round gets longer from when it started", () => {
  const step = rate / 8, short = { at: 60, pitch: 69, length: 8 };
  const engine = new Engine(rate);
  engine.send(...begin({ s: [pure()] }, onePart([short]), { from: 56 }));
  render(engine, step * 10);
  assert.ok(engine.position < 4, "the song has come round");
  engine.send(follow(onePart([{ ...short, length: 16 }])));
  const { left } = render(engine, step * 16);
  const at = (each: number) => loudest(left.subarray((each - 2) * step, (each - 1.5) * step)) > 1e-3;
  assert.deepEqual([3, 6, 10, 14].map(at), [true, true, true, false]);
});

Deno.test("an edit while playing keeps the place and every sounding note", () => {
  const song = firstLight();
  const steady = playing(song), edited = playing(song);
  render(steady, rate * 3);
  render(edited, rate * 3);
  edited.send({ do: "tune", kits: kits(song) }, follow(plan({ ...song }, "song")));
  assert.equal(edited.position, steady.position);
  same(render(edited, rate).left, render(steady, rate).left);
});

Deno.test("a round starts over exactly on time", () => {
  const song = { ...firstLight(), tempo: 97 };
  const engine = playing({ ...song, visits: song.visits.slice(0, 1) });
  const turn = 64 * perStep(song);
  render(engine, Math.round(turn * 20));
  const off = Math.min(engine.position, 64 - engine.position);
  assert.ok(off * perStep(song) < 1, `${off} steps out after twenty turns`);
});

Deno.test("a song that doesn't loop ends, rings out and goes quiet", () => {
  const song = firstLight();
  const engine = playing(song, false);
  render(engine, Math.ceil(12 * 16 * perStep(song)) + 256);
  assert.equal(engine.playing, false);
  assert.ok(loudest(render(engine, 4096).left) > 1e-3);
  render(engine, rate * 30);
  assert.equal(loudest(render(engine, 4096).left), 0);
});

Deno.test("no starting sound clicks, drifts off centre or gets stuck", () => {
  for (const preset of [...presets, kit]) {
    const { song, id } = addSound(emptySong(), preset);
    for (const [index, patch] of kits(song)[id]!.entries()) {
      const name = `${preset.name} ${index + 1}`;
      const engine = touching(patch, 57, 0.4);
      const { left } = render(engine, rate * 4);
      assert.equal(engine.sounding().length, 0, `${name} ends`);
      const peak = loudest(left);
      assert.ok(peak > 0.05 && peak < 0.5, `${name} peaks at ${peak}`);
      const centre = left.reduce((sum, value) => sum + value, 0) / left.length;
      assert.ok(Math.abs(centre) < peak / 200, `${name} sits at ${centre}`);
      assert.ok(Math.abs(left[0]!) < 0.02, `${name} starts from silence`);
    }
  }
});

Deno.test("a note that makes room for another fades from where it was", () => {
  // Sixty-four slow notes fill every voice, and the next one starts part of the way through a block.
  const engine = new Engine(rate), tempo = 120, step = rate / speedOf({ tempo }), late = 7 + 77 / step;
  const cue = (at: number, pitch: number) => ({
    at,
    length: 64,
    pitch,
    force: 0.7,
    piece: 0,
    track: 0,
    visit: 0,
  });
  const cues = [...Array.from({ length: 64 }, (_, i) => cue(0, 40 + i % 5)), cue(late, 100)];
  const soft: Patch = {
    of: thingId("s"),
    rings: false,
    stages: [
      { kind: "envelope", rise: 0.5, fall: 1, hold: 1, tail: 0.1 },
      { kind: "wave", of: thingId("w"), shape: "sine", ratio: 1, cents: 0, level: 0.5 },
      { kind: "level", hears: [1], by: 0, level: 0.02 },
    ],
  };
  const track = { key: "a", visits: ["a"], sound: thingId("s"), out: 0, level: 1, through: [] };
  engine.send(...begin({ s: [soft] }, {
    steps: 64,
    speed: speedOf({ tempo }),
    level: 1,
    lanes: [out],
    tracks: [track],
    cues,
    rides: [],
    compressors: [],
    ears: [],
  }));
  const { left } = render(engine, Math.round(step * 8)), at = Math.round(late * step);
  const jump = (from: number, to: number) => {
    let most = 0;
    for (let i = from; i < to; i++) most = Math.max(most, Math.abs(left[i]! - left[i - 1]!));
    return most;
  };
  const before = jump(at - 2000, at - 1), then = jump(at - 1, at + 64);
  assert.ok(then < before * 1.5, `jumps by ${then}, and by ${before} before`);
});

/** A sine that rises, then holds for as long as the note does. */
const pure = (rise = 0.005, tail = 0.1): Patch => ({
  of: thingId("s"),
  rings: false,
  stages: [
    { kind: "envelope", rise, fall: 1, hold: 1, tail },
    { kind: "wave", of: thingId("w"), shape: "sine", ratio: 1, cents: 0, level: 0.5 },
    { kind: "level", hears: [1], by: 0, level: 0.02 },
  ],
});
interface Held {
  readonly at: number;
  readonly pitch: number;
  readonly length?: number;
  readonly force?: number;
}
/** Notes on one plain part, with nothing else in the song. */
function onePart(notes: readonly Held[], tempo = 120): Plan {
  return {
    steps: 64,
    speed: speedOf({ tempo }),
    level: 1,
    lanes: [out],
    tracks: [{ key: "a", visits: ["a"], sound: thingId("s"), out: 0, level: 1, through: [] }],
    cues: notes.map(({ at, pitch, length = 64, force = 0.7 }) => (
      { at, length, pitch, force, piece: 0, track: 0, visit: 0 }
    )),
    rides: [],
    compressors: [],
    ears: [],
  };
}
/** How loud a pitch is, `seconds` after a step. */
function crowd(
  patch: Patch,
  notes: readonly Held[],
): (pitch: number, step: number, seconds?: number) => number {
  const engine = new Engine(rate), step = rate / 8;
  engine.send(...begin({ s: [patch] }, onePart(notes)));
  const { left } = render(engine, step * 24);
  return (pitch, at, seconds = 0.1) => {
    const from = Math.round(at * step + seconds * rate);
    return amount(left.subarray(from, from + rate / 2), 440 * 2 ** ((pitch - 69) / 12));
  };
}
const many = (count: number, pitch = 40): Held[] => Array.from({ length: count }, () => ({ at: 0, pitch }));

Deno.test("a chord sounds whole however many notes are already held", () => {
  const chord = [64, 68, 71, 75, 78, 82];
  const alone = crowd(pure(), chord.map((pitch) => ({ at: 8, pitch })));
  const among = crowd(pure(), [...many(64), ...chord.map((pitch) => ({ at: 8, pitch }))]);
  for (const pitch of chord) assert.ok(Math.abs(among(pitch, 8) - alone(pitch, 8)) < 1, `${pitch} is there`);
});

/** A sine that starts at once, with something inside it that takes half a second. */
const within = (slow: Stage[]): Patch => ({
  of: thingId("s"),
  rings: false,
  stages: [
    { kind: "envelope", rise: 0.005, fall: 1, hold: 1, tail: 0.1 },
    { kind: "envelope", rise: 0.5, fall: 1, hold: 1, tail: 0.1 },
    { kind: "wave", of: thingId("w"), shape: "sine", ratio: 1, cents: 0, level: 0.5 },
    ...slow,
    { kind: "level", hears: [3], by: 0, level: 0.02 },
  ],
});

Deno.test("a chord that rises slowly isn't cut short by the next one", () => {
  const first = [64, 68, 71, 75, 78, 82], second = [66, 70, 73, 77, 80, 84];
  const notes = [...first.map((pitch) => ({ at: 8, pitch })), ...second.map((pitch) => ({ at: 9, pitch }))];
  const sounds: [string, Patch][] = [
    ["all of it rises slowly", pure(0.5)],
    ["a sound inside it does", within([{ kind: "level", hears: [2], by: 1, level: 1 }])],
    [
      "a filter opens slowly",
      within([{
        ...{
          kind: "filter",
          of: thingId("f"),
          pass: "low",
          cutoff: 500,
          peak: 0,
          track: 0,
          touch: 0,
          hears: [2],
        },
        sweep: { by: 1, octaves: 3 },
      }]),
    ],
  ];
  for (const [which, patch] of sounds) {
    const alone = crowd(patch, notes), among = crowd(patch, [...many(64), ...notes]);
    for (const { pitch } of notes) {
      assert.ok(Math.abs(among(pitch, 9, 0.5) - alone(pitch, 9, 0.5)) < 1, `${which}: ${pitch} is there`);
    }
  }
});

Deno.test("a level you change while nothing plays is there from the start of the next note", () => {
  const before = onePart([{ at: 0, pitch: 69, length: 2 }, { at: 16, pitch: 69 }]), [track] = before.tracks;
  const back = { ...out, id: thingId("return") }, sending = { to: 1, level: 0.9, dial: "send" };
  const first: Plan = { ...before, lanes: [{ ...out, sends: [sending] }, back] };
  const changes: Partial<Plan>[] = [
    { lanes: [{ ...first.lanes[0]!, level: 0.1 }, back] },
    { lanes: [{ ...first.lanes[0]!, side: -1 }, back] },
    { lanes: [{ ...first.lanes[0]!, direct: false }, back] },
    { lanes: [{ ...first.lanes[0]!, sends: [{ ...sending, level: 0.1 }] }, back] },
    { tracks: [{ ...track!, level: 0.1 }] },
  ];
  const perStep = rate / before.speed, at = Math.ceil(10 * perStep / 128) * 128;
  const play = (plan: Plan, then?: Plan) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [pure()] }, plan));
    render(engine, at);
    if (then) engine.send(follow(then));
    return render(engine, 10 * perStep).left;
  };
  const apart = (a: Float32Array, b: Float32Array) => loudest(a.map((value, i) => value - b[i]!));
  for (const change of changes) {
    const then = { ...first, ...change }, name = JSON.stringify(change);
    assert.ok(apart(play(first, then), play(then)) < 1e-5, name);
    assert.ok(apart(play(first), play(then)) > 1e-3, name);
  }
});

Deno.test("with the song stopped, a choice that sets a level starts out at that level, whatever you were hearing before", () => {
  const first = onePart([{ at: 0, pitch: 69 }]),
    quiet = { ...first, lanes: [{ ...out, level: 0.1 }], cues: [] };
  const press: Command = {
    do: "byHand",
    notes: { sound: thingId("s"), piece: 0, pitches: [69], force: 0.7, seconds: 1, out: out.id, through: [] },
  };
  const after = (plan: Plan) => {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [pure()] }, plan));
    render(engine, 9600);
    engine.send({ do: "pause" }, follow(quiet, "cut"), press);
    // What was cut is gone after a hundredth of a second.
    return render(engine, 2400).left.subarray(480);
  };
  const clean = after(quiet), heard = after(first);
  assert.ok(loudest(clean) > 1e-4);
  assert.ok(loudest(heard) < 1.1 * loudest(clean), `${loudest(heard)}, not ${loudest(clean)}`);
});

Deno.test("what you start sending from a strip that's playing comes up from nothing", () => {
  const alone = onePart([{ at: 0, pitch: 69 }]), back = { ...out, id: thingId("return") };
  const sent = { ...alone, lanes: [{ ...out, sends: [{ to: 1, level: 1, dial: "send" }] }, back] };
  const steepest = (samples: Float32Array) =>
    samples.reduce((most, value, i) => i ? Math.max(most, Math.abs(value - samples[i - 1]!)) : 0, 0);
  // Anywhere in the wave, as some places hide a jump.
  for (let more = 0; more < 110; more += 10) {
    const engine = new Engine(rate);
    engine.send(...begin({ s: [pure()] }, alone));
    const before = render(engine, 9600 + more).left;
    engine.send(follow(sent));
    const after = render(engine, 9600).left, last = before.at(-1)!;
    assert.ok(Math.abs(after[0]! - last) < 1.1 * steepest(before.subarray(4800)), `${last} to ${after[0]}`);
    assert.ok(loudest(after.subarray(4800)) > 1.9 * loudest(before.subarray(4800)), "and it gets there");
  }
});

Deno.test("the quietest note makes room, and one you've let go of before one you're holding", () => {
  const held = many(62), next = { at: 8, pitch: 90 };
  const gone = (level: number) => level < -90;
  // Two notes stand out from the rest. Only one of them has to go.
  const soft = crowd(pure(), [...held, { at: 0, pitch: 64, force: 0.2 }, { at: 0, pitch: 76 }, next]);
  assert.ok(gone(soft(64, 8)) && !gone(soft(76, 8)) && !gone(soft(90, 8)), "the quiet one goes");
  const left = crowd(pure(0.005, 4), [
    ...held,
    { at: 0, pitch: 64, force: 0.4 },
    { at: 0, pitch: 76, length: 7 },
    next,
  ]);
  assert.ok(gone(left(76, 8)) && !gone(left(64, 8)) && !gone(left(90, 8)), "the one on its way out goes");
});

Deno.test("sending the song again before any sample never loses or repeats a note, or changes how it ends", () => {
  // Uneven times, so notes and the end fall a little before and a little after a sample.
  const notes = Array.from({ length: 21 }, (_, i) => ({ at: i * 0.217, pitch: 50 + i, length: 0.1 }));
  const kits = { s: [pure(0.001, 0.01)] };
  for (const loop of [true, false]) {
    for (const tempo of [71, 120, 133.7, 158]) {
      const sent = { ...onePart(notes, tempo), steps: 4.57 };
      const frames = Math.round(rate / speedOf({ tempo }) * 11);
      const [steady, busy] = [new Engine(rate), new Engine(rate)];
      for (const engine of [steady, busy]) engine.send(...begin(kits, sent, { loop }));
      const left = new Float32Array(frames), right = new Float32Array(frames);
      for (let at = 0; at < frames; at++) {
        busy.send(follow(sent));
        busy.render(left.subarray(at, at + 1), right.subarray(at, at + 1));
      }
      same(left, render(steady, frames, 1).left);
      assert.equal(busy.playing, loop);
    }
  }
});

/** The small song's chords on their own and dry, in a section that comes round twice, and the part that plays them. */
function chordsAlone(): { song: Song; section: Id; part: PartId } {
  let song: Song = firstLight();
  song = visit({ ...song, visits: song.visits.slice(0, 1) }, song.visits[0]!.section, 0);
  const section = song.visits[0]!.section, { parts } = get(song, section, "section");
  const pad = parts.find((part) => playedBy(part).some((id) => find(song, id)!.kind === "chords"))!;
  for (const { id } of parts) if (id !== pad.id) song = removePart(song, section, id);
  for (const strip of strips(song)) song = put(song, { ...strip, through: [], sends: [] });
  return { song, section, part: pad.id };
}
const power = (samples: Float32Array) =>
  10 * Math.log10(samples.reduce((sum, value) => sum + value * value, 0) / samples.length + 1e-12);

Deno.test("making the song shorter just as a note is due doesn't lose that note", () => {
  const turn = Array.from({ length: 21 }, (_, i) => ({ at: i * 0.217, pitch: 50 + i, length: 0.1 }));
  const kits = { s: [pure(0.001, 0.01)] }, steps = 4.57;
  for (const tempo of [71, 120, 133.7]) {
    const short = { ...onePart(turn, tempo), steps };
    const twice = [...turn, ...turn.map((note) => ({ ...note, at: note.at + steps }))];
    const long = { ...onePart(twice, tempo), steps: steps * 2 };
    const perStep = rate / speedOf({ tempo });
    for (const { at } of turn) {
      for (const off of [-1, 0, 1]) {
        const engine = new Engine(rate), until = Math.round((steps + at) * perStep) + off;
        engine.send(...begin(kits, long));
        render(engine, until);
        engine.send(follow(short));
        // Every note is short, so the next tenth of a step has this one in it or nothing at all.
        const { left } = render(engine, Math.round(perStep * 0.1));
        assert.ok(loudest(left) > 0.002, `the note at ${at}, at ${tempo}, ${off} from when it's due`);
      }
    }
  }
});

Deno.test("slowing right down just as the song comes round doesn't lose its first note", () => {
  const notes = [{ at: 0, pitch: 60, length: 0.1 }, { at: 2, pitch: 64, length: 0.1 }], steps = 4.57;
  const kits = { s: [pure(0.001, 0.01)] };
  // Enough tempos that in some of them the end falls just before a sample, and in some just after.
  for (let tempo = 200; tempo < 300; tempo += 7.3) {
    const perStep = rate / speedOf({ tempo });
    for (const off of [-1, 0, 1]) {
      const engine = new Engine(rate);
      engine.send(...begin(kits, { ...onePart(notes, tempo), steps }));
      render(engine, Math.round(steps * perStep) + off);
      engine.send(follow({ ...onePart(notes, 40), steps }));
      assert.ok(loudest(render(engine, 500).left) > 0.002, `at ${tempo}, ${off} from the end`);
    }
  }
});

Deno.test("silencing a part lets go of its whole chord, the way pausing does", () => {
  const { song, section, part } = chordsAlone();
  const after = (change: (engine: Engine) => void) => {
    const engine = playing(song);
    render(engine, perStep(song) * 4);
    assert.ok(engine.sounding().length > 2, "a chord is sounding");
    change(engine);
    return render(engine, rate).left;
  };
  const paused = after((engine) => engine.send({ do: "pause" }));
  for (const visit of [undefined, 0]) {
    const silenced = changePart(song, section, part, { silent: true }, visit);
    same(after((engine) => engine.send(follow(plan(silenced, "song")))), paused);
  }
});

Deno.test("turning a part up on one visit reaches the chord that's sounding", () => {
  const { song, section, part } = chordsAlone(), engine = playing(song);
  render(engine, perStep(song) * 4);
  const before = power(render(engine, perStep(song)).left);
  const { level } = get(song, section, "section").parts[0]!;
  engine.send(follow(plan(changePart(song, section, part, { level: level * 2 }, 0), "song")));
  render(engine, perStep(song));
  assert.ok(power(render(engine, perStep(song)).left) > before + 4);

  // Undo reaches it too, and from then on it's as if nothing had happened.
  const steady = playing(song);
  render(steady, perStep(song) * 7);
  engine.send(follow(plan(song, "song")));
  render(engine, perStep(song));
  render(steady, perStep(song));
  const after = render(engine, rate * 2).left, never = render(steady, rate * 2).left;
  assert.ok(after.every((value, i) => Math.abs(value - never[i]!) < 1e-4));
});

Deno.test("turning a part up on one visit leaves the others as they were", () => {
  const { song, section, part } = chordsAlone(), engine = playing(song), steady = playing(song);
  render(engine, perStep(song) * 4);
  render(steady, perStep(song) * 4);
  engine.send(follow(plan(changePart(song, section, part, { level: 2 }, 1), "song")));
  const bars = get(song, section, "section").bars, first = perStep(song) * (16 * bars - 5);
  same(render(engine, first).left, render(steady, first).left);
  render(engine, perStep(song) * 5);
  render(steady, perStep(song) * 5);
  assert.ok(
    power(render(engine, perStep(song)).left) > power(render(steady, perStep(song)).left) + 4,
  );
});

Deno.test("turning a part up on a visit that's just begun reaches it, though the last visit is still fading", () => {
  const { song, section, part } = chordsAlone(), engine = playing(song), steady = playing(song);
  const { level } = get(song, section, "section").parts[0]!, { bars } = get(song, section, "section");
  const start = perStep(song) * (16 * bars + 0.2);
  render(engine, start);
  const sounding = engine.sounding().length;
  render(steady, start);
  engine.send(follow(plan(changePart(song, section, part, { level: level * 2 }, 1), "song")));
  assert.ok(engine.sounding().length === sounding && sounding > 4, "both visits are sounding");
  const [up, before] = [engine, steady].map((each) => power(render(each, perStep(song) * 4).left));
  assert.ok(up! > before! + 4, `${up} dB, from ${before} dB`);
});

Deno.test("a part's compressor carries on from one visit to the next, as if they were one long section", () => {
  const { song, section, part } = chordsAlone();
  const { song: twice } = addEffect(song, [{ section, part }], characters.compressor[0]!);
  const { bars } = get(twice, section, "section");
  const once = resize({ ...twice, visits: twice.visits.slice(0, 1) }, section, 2 * bars);
  const [visits, long] = [twice, once].map((each) => render(playing(each), perStep(song) * 32 * bars).left);
  same(visits!, long!);
});
