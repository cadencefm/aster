import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { changePart, removePart, resize, visit } from "../web/song/edit.ts";
import { addEffect, characters } from "../web/song/effects.ts";
import { find, get, playedBy, type Song } from "../web/song/model.ts";
import type { Patch, Stage } from "../web/song/patch.ts";
import { strips } from "../web/song/mixing.ts";
import { type Plan, plan } from "../web/song/play.ts";
import { kit, presets } from "../web/song/sounds.ts";
import { put } from "../web/song/things.ts";
import { Engine, kits } from "../web/sound/engine.ts";
import { Tables } from "../web/sound/tables.ts";
import { Voice } from "../web/sound/voice.ts";
import { same } from "./recordings.ts";

const rate = 48000;
const perStep = (song: Song) => rate * 60 / (song.tempo * 4);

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
  engine.send({ kits: kits(song), plan: plan(song, "song"), loop, play: 0 });
  return engine;
}

/** Somewhere for things to come out, just as they are. */
const out = { id: "out", level: 1, side: 0, through: [], direct: true, sends: [], moved: false };

function touching(patch: Patch, pitch: number, seconds: number): Engine {
  const engine = new Engine(rate);
  engine.send({
    kits: { s: [patch] },
    plan: {
      steps: 16,
      tempo: 120,
      level: 1,
      lanes: [{ ...out, level: 0.7 }],
      tracks: [],
      cues: [],
      rides: [],
      compressors: [],
      ears: [],
    },
  });
  engine.send({
    touch: { sound: "s", piece: 0, pitches: [pitch], force: 0.7, seconds, out: "out", through: [] },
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
  of: "s",
  rings: false,
  stages: [
    { kind: "envelope", rise: 0.005, fall: 1, hold: 1, tail: 0.1 },
    { kind: "wave", of: "w", shape: wave, ratio: 1, cents: 0, level: 0.5 },
    { kind: "level", hears: [1], by: 0, level: 1 },
  ],
});

Deno.test("a layer that is a sound fades by itself, and the note ends when everything in it has", () => {
  const life = (fall: number, hold = 0) =>
    ({ kind: "envelope", rise: 0.001, fall, hold, tail: 0.05 }) as const;
  const tone = (ratio: number) =>
    ({ kind: "wave", of: "w", shape: "sine", ratio, cents: 0, level: 0.5 }) as const;
  const drum = (fall: number): Patch => ({
    of: "s",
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
  engine.send({ pause: true });
  const { left } = render(engine, rate * 9);
  const level = (from: number) => loudest(left.subarray(from, from + 2048));
  assert.ok(level(0) > 0.01);
  assert.ok(level(rate * 1.2) > 1e-4, "the tail is still there after a second");
  assert.ok(level(rate * 8) < 1e-5, "and it ends");
  assert.equal(engine.voices, 0);
});

Deno.test("what you were trying stops at once, echoes and all, without a click", () => {
  const song = firstLight(), engine = playing(song);
  render(engine, rate * 6);
  const before = render(engine, 4800);
  engine.send({ pause: true, cut: "all" });
  assert.equal(engine.voices, 0);
  const after = render(engine, 4800);
  assert.ok(loudest(before.left) > 0.05);
  assert.ok(Math.abs(after.left[0]! - before.left.at(-1)!) < 0.02 * loudest(before.left));
  assert.ok(loudest(after.left.subarray(rate * 0.02)) < 1e-4, "still sounding after 20 ms");
  // What comes next sounds just as it would have from quiet.
  engine.send({ play: 0 });
  const [again, fresh] = [engine, playing(song)].map((each) => render(each, rate).left);
  assert.ok(again!.every((value, i) => Math.abs(value - fresh![i]!) < 1e-3));
});

Deno.test("while music plays, trying something else cuts only the notes it takes away", () => {
  const song = firstLight(), before = plan(song, "song");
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
    const all = engine.voices;
    engine.send({ plan: plan(next, "song"), ...(cuts ? { cut: "gone" } : {}) });
    return all - engine.voices;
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
    engine.send({ kits: { s: [{ ...pure(), rings }] }, plan: onePart([first]), play: 0 });
    render(engine, Math.round(step * when));
    engine.send({ plan: { ...onePart([first]), ...then }, ...(cut ? { cut: "gone" } : {}) });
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
  assert.deepEqual(sounds(long, { tempo: 60 }, 8, [18, 22]), [true, false], "slower");
});

Deno.test("a note you've let go of makes room once it has died away, even if it got longer meanwhile", () => {
  const step = rate / 8, short = { at: 2, pitch: 69, length: 4 }, engine = new Engine(rate);
  engine.send({ kits: { s: [pure(0.005, 0.5)] }, plan: onePart([short]), play: 0 });
  render(engine, step * 7);
  assert.equal(engine.voices, 1, "its tail");
  engine.send({ plan: onePart([{ ...short, length: 50 }]) });
  render(engine, step * 20);
  assert.equal(engine.voices, 0);
});

Deno.test("trying something else also stops what you played by hand, and nothing that's still in the song", () => {
  const engine = new Engine(rate), song = onePart([{ at: 0, pitch: 69 }]), touch = { sound: "s", piece: 0 };
  engine.send({ kits: { s: [pure()] }, plan: song, play: 0 });
  render(engine, rate / 8);
  engine.send({ touch: { ...touch, pitches: [72], force: 0.7, seconds: 2, out: "out", through: [] } });
  render(engine, rate / 8);
  assert.equal(engine.voices, 2);
  engine.send({ plan: { ...song }, cut: "gone" });
  assert.equal(engine.voices, 1);
});

Deno.test("a note still held from the last time round gets longer from when it started", () => {
  const step = rate / 8, short = { at: 60, pitch: 69, length: 8 };
  const engine = new Engine(rate);
  engine.send({ kits: { s: [pure()] }, plan: onePart([short]), loop: true, play: 56 });
  render(engine, step * 10);
  assert.ok(engine.position < 4, "the song has come round");
  engine.send({ plan: onePart([{ ...short, length: 16 }]) });
  const { left } = render(engine, step * 16);
  const at = (each: number) => loudest(left.subarray((each - 2) * step, (each - 1.5) * step)) > 1e-3;
  assert.deepEqual([3, 6, 10, 14].map(at), [true, true, true, false]);
});

Deno.test("an edit while playing keeps the place and every sounding note", () => {
  const song = firstLight();
  const steady = playing(song), edited = playing(song);
  render(steady, rate * 3);
  render(edited, rate * 3);
  edited.send({
    plan: plan({ ...song }, "song"),
    kits: kits(song),
  });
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
    for (const [index, patch] of kits(preset)[preset.things[0]!.id]!.entries()) {
      const name = `${preset.name} ${index + 1}`;
      const engine = touching(patch, 57, 0.4);
      const { left } = render(engine, rate * 4);
      assert.equal(engine.voices, 0, `${name} ends`);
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
  const engine = new Engine(rate), tempo = 120, step = rate * 60 / (tempo * 4), late = 7 + 77 / step;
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
    of: "s",
    rings: false,
    stages: [
      { kind: "envelope", rise: 0.5, fall: 1, hold: 1, tail: 0.1 },
      { kind: "wave", of: "w", shape: "sine", ratio: 1, cents: 0, level: 0.5 },
      { kind: "level", hears: [1], by: 0, level: 0.02 },
    ],
  };
  const track = { key: "a", visits: ["a"], sound: "s", out: 0, level: 1, through: [] };
  engine.send({
    kits: { s: [soft] },
    plan: {
      steps: 64,
      tempo,
      level: 1,
      lanes: [out],
      tracks: [track],
      cues,
      rides: [],
      compressors: [],
      ears: [],
    },
    play: 0,
  });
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
  of: "s",
  rings: false,
  stages: [
    { kind: "envelope", rise, fall: 1, hold: 1, tail },
    { kind: "wave", of: "w", shape: "sine", ratio: 1, cents: 0, level: 0.5 },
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
    tempo,
    level: 1,
    lanes: [out],
    tracks: [{ key: "a", visits: ["a"], sound: "s", out: 0, level: 1, through: [] }],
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
  engine.send({ kits: { s: [patch] }, plan: onePart(notes), play: 0 });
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
  of: "s",
  rings: false,
  stages: [
    { kind: "envelope", rise: 0.005, fall: 1, hold: 1, tail: 0.1 },
    { kind: "envelope", rise: 0.5, fall: 1, hold: 1, tail: 0.1 },
    { kind: "wave", of: "w", shape: "sine", ratio: 1, cents: 0, level: 0.5 },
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
        ...{ kind: "filter", of: "f", pass: "low", cutoff: 500, peak: 0, track: 0, touch: 0, hears: [2] },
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
      const frames = Math.round(rate * 60 / (tempo * 4) * 11);
      const [steady, busy] = [new Engine(rate), new Engine(rate)];
      for (const engine of [steady, busy]) engine.send({ kits, plan: sent, loop, play: 0 });
      const left = new Float32Array(frames), right = new Float32Array(frames);
      for (let at = 0; at < frames; at++) {
        busy.send({ plan: sent });
        busy.render(left.subarray(at, at + 1), right.subarray(at, at + 1));
      }
      same(left, render(steady, frames, 1).left);
      assert.equal(busy.playing, loop);
    }
  }
});

/** The small song's chords on their own and dry, in a section that comes round twice, and the part that plays them. */
function chordsAlone(): { song: Song; section: string; part: string } {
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
    const perStep = rate * 60 / (tempo * 4);
    for (const { at } of turn) {
      for (const off of [-1, 0, 1]) {
        const engine = new Engine(rate), until = Math.round((steps + at) * perStep) + off;
        engine.send({ kits, plan: long, loop: true, play: 0 });
        render(engine, until);
        engine.send({ plan: short });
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
    const perStep = rate * 60 / (tempo * 4);
    for (const off of [-1, 0, 1]) {
      const engine = new Engine(rate);
      engine.send({ kits, plan: { ...onePart(notes, tempo), steps }, loop: true, play: 0 });
      render(engine, Math.round(steps * perStep) + off);
      engine.send({ plan: { ...onePart(notes, 40), steps } });
      assert.ok(loudest(render(engine, 500).left) > 0.002, `at ${tempo}, ${off} from the end`);
    }
  }
});

Deno.test("silencing a part lets go of its whole chord, the way pausing does", () => {
  const { song, section, part } = chordsAlone();
  const after = (change: (engine: Engine) => void) => {
    const engine = playing(song);
    render(engine, perStep(song) * 4);
    assert.ok(engine.voices > 2, "a chord is sounding");
    change(engine);
    return render(engine, rate).left;
  };
  const paused = after((engine) => engine.send({ pause: true }));
  for (const visit of [undefined, 0]) {
    const silenced = changePart(song, section, part, { silent: true }, visit);
    same(after((engine) => engine.send({ plan: plan(silenced, "song") })), paused);
  }
});

Deno.test("turning a part up on one visit reaches the chord that's sounding", () => {
  const { song, section, part } = chordsAlone(), engine = playing(song);
  render(engine, perStep(song) * 4);
  const before = power(render(engine, perStep(song)).left);
  const { level } = get(song, section, "section").parts[0]!;
  engine.send({ plan: plan(changePart(song, section, part, { level: level * 2 }, 0), "song") });
  render(engine, perStep(song));
  assert.ok(power(render(engine, perStep(song)).left) > before + 4);

  // Undo reaches it too, and from then on it's as if nothing had happened.
  const steady = playing(song);
  render(steady, perStep(song) * 7);
  engine.send({ plan: plan(song, "song") });
  render(engine, perStep(song));
  render(steady, perStep(song));
  const after = render(engine, rate * 2).left, never = render(steady, rate * 2).left;
  assert.ok(after.every((value, i) => Math.abs(value - never[i]!) < 1e-4));
});

Deno.test("turning a part up on one visit leaves the others as they were", () => {
  const { song, section, part } = chordsAlone(), engine = playing(song), steady = playing(song);
  render(engine, perStep(song) * 4);
  render(steady, perStep(song) * 4);
  engine.send({ plan: plan(changePart(song, section, part, { level: 2 }, 1), "song") });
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
  const sounding = engine.voices;
  render(steady, start);
  engine.send({ plan: plan(changePart(song, section, part, { level: level * 2 }, 1), "song") });
  assert.ok(engine.voices === sounding && sounding > 4, "both visits are sounding");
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
