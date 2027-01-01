import assert from "node:assert/strict";
import {
  addBeat,
  addPhrase,
  addSection,
  another,
  bringIn,
  changePart,
  emptySong,
  remove,
  resize,
  visit,
} from "../web/song/edit.ts";
import { copySound } from "../web/song/making.ts";
import { read, write } from "../web/song/file.ts";
import {
  type Compressor,
  type Drive,
  find,
  get,
  type Id,
  playedBy,
  type Shape,
  type Song,
  speedOf,
  type Target,
} from "../web/song/model.ts";
import { liftsAt, plan } from "../web/song/plan.ts";
import {
  dialOf,
  dials,
  drawTo,
  levelAt,
  moveCorner,
  removeCorner,
  settle,
  turned,
} from "../web/song/shape.ts";
import { addShape, couldBeMovedBy, couldMove, outlet, setMove, wireTo } from "../web/song/shaping.ts";
import { addEffect, addReturn, characters } from "../web/song/effects.ts";
import { join } from "../web/sky/join.ts";
import { put } from "../web/song/things.ts";
import {
  comeOutAlone,
  removeStrip,
  returns,
  sendTo,
  stopSending,
  stripFor,
  strips,
} from "../web/song/mixing.ts";
import { kits } from "../web/song/patch.ts";
import { changeSettings } from "../web/song/settings.ts";
import { Engine } from "../web/sound/engine.ts";
import { same } from "./recordings.ts";
import { sampleOf } from "../web/song/byhand.ts";
import type { Command } from "../web/sound/messages.ts";
import { begin, follow } from "./commands.ts";

const near = (a: number, b: number, off: number) =>
  assert(Math.abs(a - b) <= off, `${a} is not within ${off} of ${b}`);

/** One long low note a bar, bright at its source, through a filter that's nearly shut. */
function held(): { song: Song; section: Id; filter: Id; wave: Id; sound: Id } {
  const made = addPhrase(emptySong(), "bass"), phrase = get(made.song, made.id, "phrase");
  const sound = get(made.song, phrase.sound, "sound"), filter = sound.through.at(-1)!;
  const first = sound.hears[0]!.of;
  const things = made.song.things.map((thing) =>
    thing.id === first
      ? { ...get(made.song, first, "wave"), shape: "saw" as const }
      : thing.id === phrase.id
      ? { ...phrase, notes: [{ at: 0, degree: 0, length: 16, force: 0.7 }] }
      : thing.id === filter
      ? {
        ...get(made.song, filter, "filter"),
        cutoff: 200,
        peak: 0,
        sweep: { by: sound.loudness, octaves: 0 },
      }
      : thing.id === sound.loudness
      ? { ...get(made.song, sound.loudness, "envelope"), hold: 1 }
      : thing
  );
  const placed = addSection({ ...made.song, tempo: 120, things });
  const song = bringIn(placed.song, placed.id, phrase.id);
  return { song, section: placed.id, filter, wave: first, sound: sound.id };
}

function hear(song: Song, seconds: number): Float32Array {
  const engine = new Engine(48000), left = new Float32Array(48000 * seconds);
  engine.send(...begin(kits(song), plan(song, "song")));
  engine.render(left, new Float32Array(left.length));
  return left;
}
/** How much of a stretch changes from one sample to the next, against how loud it is. */
function bright(all: Float32Array, from: number, to: number): number {
  let change = 0, sum = 0;
  for (let i = Math.round(from * 48000) + 1; i < to * 48000; i++) {
    change += (all[i]! - all[i - 1]!) ** 2;
    sum += all[i]! ** 2;
  }
  return Math.sqrt(change / sum);
}
const flat = (steps: number, corners: Shape["corners"]) => ({ steps, corners });

Deno.test("a shape is straight between its corners and comes back round to its start", () => {
  const hill = flat(16, [{ at: 4, height: 0 }, { at: 8, height: 1 }]);
  assert.deepEqual([4, 6, 8].map((step) => levelAt(hill, step)), [0, 0.5, 1]);
  near(levelAt(hill, 14), 0.5, 1e-9);
  near(levelAt(hill, 15.999), levelAt(hill, 0), 0.001);
  assert.deepEqual(levelAt(flat(16, [{ at: 3, height: 0.4 }]), 9), 0.4);
});

Deno.test("two corners on one step make a jump", () => {
  const gate = flat(8, [{ at: 0, height: 1 }, { at: 4, height: 1 }, { at: 4, height: 0 }, {
    at: 7,
    height: 0,
  }]);
  assert.deepEqual([3.99, 4, 6].map((step) => levelAt(gate, step)), [1, 0, 0]);
});

Deno.test("drawing replaces what was there and settles into the few corners it needs", () => {
  const made = addShape(emptySong()), at = (song: Song) => get(song, made.id, "shape");
  let song = drawTo(made.song, made.id, { at: 0, height: 1 }, { at: 0, height: 1 });
  for (let step = 1; step <= 48; step++) {
    const height = (n: number) => n < 32 ? 1 - n / 32 : 0;
    song = drawTo(song, made.id, { at: step - 1, height: height(step - 1) }, {
      at: step,
      height: height(step),
    });
  }
  song = settle(song, made.id);
  assert.deepEqual(at(song).corners.map((each) => each.at), [0, 32, 48]);
  near(levelAt(at(song), 16), 0.5, 0.02);
});

Deno.test("drawing past the top goes on from the start, and a fast hand leaves no gaps", () => {
  const made = addShape(emptySong());
  const song = drawTo(made.song, made.id, { at: 60, height: 0.5 }, { at: 4, height: 0.5 });
  const shape = get(song, made.id, "shape");
  assert.deepEqual([60, 62, 0, 2, 4].map((step) => levelAt(shape, step)), [0.5, 0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(levelAt(shape, 32), 1);
});

Deno.test("a corner stays between its neighbours, and a shape keeps its last one", () => {
  const made = addShape(emptySong());
  let song = moveCorner(made.song, made.id, 0, { at: 50, height: 2 });
  assert.deepEqual(get(song, made.id, "shape").corners, [{ at: 32, height: 1 }, { at: 32, height: 1 }]);
  song = removeCorner(removeCorner(song, made.id, 0), made.id, 0);
  assert.deepEqual(get(song, made.id, "shape").corners.length, 1);
});

Deno.test("in a shape made shorter, the last corner still can't go behind the one before it", () => {
  const made = addShape(emptySong());
  const close = drawTo(made.song, made.id, { at: 62, height: 0.2 }, { at: 63, height: 0.9 });
  const short = resize(close, made.id, 8), last = get(short, made.id, "shape").corners.length - 1;
  const song = moveCorner(short, made.id, last, { at: 0, height: 0.5 });
  const [before, after] = get(song, made.id, "shape").corners.slice(-2);
  assert.ok(before!.at <= after!.at);
  assert.equal(after!.height, 0.5);
  assert.deepEqual(read(write(song)), song);
});

Deno.test("turning a shape over or back twice leaves it as it was, and slower takes twice as long", () => {
  const made = addShape(emptySong()), start = get(made.song, made.id, "shape");
  for (const how of ["over", "back"] as const) {
    assert.deepEqual(turned(turned(made.song, made.id, how), made.id, how), made.song);
  }
  const slow = get(turned(made.song, made.id, "slower"), made.id, "shape");
  assert.deepEqual(slow.steps, 128);
  assert.deepEqual(levelAt(slow, 32), levelAt(start, 16));
});

Deno.test("a shape opens a filter over the music, and only while it plays", () => {
  const { song, filter, section } = held();
  const made = addShape(song, { of: filter }), shaped = setMove(made.song, made.id, { of: filter }, 5);
  assert(get(shaped, section, "section").parts.some((part) => part.stretches[0]!.plays === made.id));
  const plain = hear(song, 4), open = hear(shaped, 4);
  // At 120 beats a minute, four bars take eight seconds, so the shape is highest after four.
  near(bright(open, 0, 0.1), bright(plain, 0, 0.1), 0.01);
  assert(bright(open, 3, 3.9) > bright(plain, 3, 3.9) * 2);
  assert(bright(open, 1, 1.9) < bright(open, 3, 3.9));
  const part = get(shaped, section, "section").parts.at(-1)!;
  same(hear(changePart(shaped, section, part.id, { silent: true }), 2), hear(song, 2));
});

Deno.test("a shape that doesn't move anything changes nothing", () => {
  const { song, filter } = held(), made = addShape(song, { of: filter });
  same(hear(setMove(made.song, made.id, { of: filter }, 0), 2), hear(song, 2));
});

Deno.test("a shape can bend a wave's pitch without a click", () => {
  const { song, wave } = held(), made = addShape(song, { of: wave });
  const bent = hear(setMove(made.song, made.id, { of: wave }, 12), 4), plain = hear(song, 4);
  const crossings = (all: Float32Array, from: number, to: number) => {
    let count = 0;
    for (let i = from * 48000 + 1; i < to * 48000; i++) if (all[i - 1]! < 0 && all[i]! >= 0) count++;
    return count;
  };
  const jump = (all: Float32Array) =>
    all.reduce((most, each, i) => Math.max(most, Math.abs(each - (all[i - 1] ?? 0))), 0);
  assert(crossings(bent, 3, 4) > crossings(plain, 3, 4) * 1.6);
  assert(jump(bent) < jump(plain) * 2.2);
});

Deno.test("what you see a shape move is what you hear it move", () => {
  const { song, filter } = held(), made = addShape(song, { of: filter });
  const at = (step: number) => liftsAt(plan(made.song, "song"), step).get(filter);
  assert.deepEqual([0, 16, 32].map(at), [0, 1.5, 3]);
});

Deno.test("a shape and what it moves can each go without the other", () => {
  const { song, filter, sound } = held(), made = addShape(song, { of: filter });
  const gone = remove(made.song, filter);
  assert.deepEqual(find(gone, filter), undefined);
  assert.deepEqual(get(gone, made.id, "shape").moves, []);
  assert.deepEqual(find(remove(made.song, made.id), sound)?.id, sound);
});

Deno.test("a copy of a sound is moved by the same shape", () => {
  const { song, filter, sound } = held(), made = addShape(song, { of: filter });
  const copy = copySound(made.song, sound), { through } = get(copy.song, copy.id, "sound");
  assert.deepEqual(get(copy.song, made.id, "shape").moves.map((each) => each.of), [filter, through.at(-1)!]);
});

Deno.test("a song with a shape opens as it was saved", () => {
  const { song, filter, wave } = held(), made = addShape(song, { of: filter });
  const both = wireTo(made.song, made.id, { of: wave });
  assert.deepEqual(read(write(both)), both);
});

Deno.test("a shape offers the rest of its own sound first, then one piece of each sound beside it", () => {
  const { song, section, filter, wave, sound } = held();
  const other = addPhrase(song, "bass"), beside = get(other.song, other.id, "phrase").sound;
  const away = addPhrase(other.song, "bass");
  const made = addShape(bringIn(away.song, section, other.id), { of: filter });
  const waves = get(song, sound, "sound").hears.map(({ of }) => of);
  const could = couldMove(made.song, made.id), pieces = could.filter(({ dial }) => !dial).map(({ of }) => of);
  assert.deepEqual(pieces, [...waves, outlet(made.song, beside)]);
  // Then how loud each of them comes out, and the room they both send to.
  assert.deepEqual(could.slice(pieces.length), [
    ...[sound, beside].map((each): Target => ({ of: stripFor(made.song, each)!.id, dial: "level" })),
    { of: returns(made.song)[0]!.id, dial: "level" },
  ]);
  assert.deepEqual(couldBeMovedBy(made.song, { of: wave }).map(({ id }) => id), [made.id]);
  assert.deepEqual(couldBeMovedBy(made.song, { of: filter }), []);
  assert.equal(outlet(made.song, sound), filter);
});

/** A low note that never stops, on a strip of its own that sends to a room. */
function strung() {
  const { song, section, sound } = held(), strip = stripFor(song, sound)!;
  const dry = strip.sends.reduce((next, { to }) => stopSending(next, strip.id, to), song);
  const { song: made, id: room } = addReturn(dry, characters.room[0]!);
  const sent = sendTo(made, strip.id, room, 0.25);
  return {
    song: changeSettings(sent, strip.id, "strip", { level: 0.5, side: 0 }),
    section,
    strip: strip.id,
    room,
  };
}
const loudness = (all: Float32Array, from: number, to: number) => {
  const part = all.subarray(from * 48000, to * 48000);
  return Math.sqrt(part.reduce((sum, each) => sum + each * each, 0) / part.length);
};

Deno.test("a shape fades a strip smoothly, and two that move it add up", () => {
  const { song, strip } = strung(), level: Target = { of: strip, dial: "level" };
  const one = addShape(song, level), fading = setMove(one.song, one.id, level, -24);
  const [plain, faded] = [song, fading].map((each) => hear(sendTo(each, strip, returns(each)[0]!.id, 0), 5));
  // The shape is at the top two bars in, and halfway there after one.
  near(20 * Math.log10(loudness(faded!, 0, 0.1) / loudness(plain!, 0, 0.1)), 0, 1);
  near(20 * Math.log10(loudness(faded!, 1.95, 2.05) / loudness(plain!, 1.95, 2.05)), -12, 1);
  near(20 * Math.log10(loudness(faded!, 3.95, 4.05) / loudness(plain!, 3.95, 4.05)), -24, 1);
  const two = addShape(fading, level), both = setMove(two.song, two.id, level, 18);
  near(liftsAt(plan(both, "song"), 32).get(dialOf(level))!, -6, 0.001);
  const step = (all: Float32Array) =>
    all.reduce((most, each, i) => Math.max(most, Math.abs(each - (all[i - 1] ?? 0))), 0);
  assert(step(faded!) <= step(plain!) * 1.01);
});

/** One long note that fades out at the end of its song, with or without a shape that has it all the way down by then. */
function fading() {
  const { song: sent, strip, room } = strung(), level: Target = { of: strip, dial: "level" };
  // One long note that takes a while to go, and nowhere else for it to ring.
  const dry = sendTo(sent, strip, room, 0), phrase = dry.things.find((each) => each.kind === "phrase")!;
  const slow = dry.things.map((each) => each.kind === "envelope" ? { ...each, hold: 1, tail: 2 } : each);
  const notes = [{ ...phrase.notes[0]!, length: phrase.steps }];
  const song = put({ ...dry, things: slow }, { ...phrase, notes });
  const made = addShape(song, level), shape = get(made.song, made.id, "shape");
  const { steps } = plan(song, "song"), end = steps / speedOf(song);
  // It's all the way down as the song ends, which is halfway round it.
  const fall = { ...shape, steps: 2 * steps, corners: [{ at: 0, height: 0 }, { at: steps, height: 1 }] };
  return { song, faded: setMove(put(made.song, fall), made.id, level, -60), strip, steps, end };
}
/** How loud it is for a moment, `after` seconds into a song and then doing these. */
function then(song: Song, after: number, ...commands: Command[]): number {
  const engine = new Engine(48000),
    [left, right] = [after, 0.3].map((seconds) => new Float32Array(seconds * 48000));
  engine.send(...begin(kits(song), plan(song, "song"), { loop: false }));
  engine.render(left!, left!.slice());
  engine.send(...commands);
  engine.render(right!, right!.slice());
  return loudness(right!, 0.05, 0.15);
}

Deno.test("what a shape fades out at the end of a song stays faded while it dies away", () => {
  const { song, faded, end, strip, steps } = fading(), plans = plan(faded, "song");
  const without = { ...plans, lanes: [], tracks: [], cues: [], rides: [] };
  const cases: [string, number, ...Command[]][] = [
    ["it ends", end],
    ["it ends, and then you change something", end + 0.01, follow({ ...plans }), { do: "move", to: 0 }],
    ["you stop it", end - 0.1, { do: "pause" }],
    ["you stop it and go somewhere else", end - 0.1, { do: "pause" }, { do: "move", to: steps / 2 }],
    ["you stop it just after it ends", end + 0.01, { do: "pause" }, { do: "move", to: 0 }],
    ["another song opens", end - 0.1, { do: "leave" }, follow(plan(song, "song")), { do: "move", to: 0 }],
    ["you take its strip away", end - 0.1, follow(without)],
  ];
  for (const [what, after, ...commands] of cases) {
    const [loud, quiet] = [song, faded].map((each) => then(each, after, ...commands));
    assert(loud! > 1e-4, `there's something to hear when ${what}`);
    assert(quiet! < loud! / 50, `${quiet} of ${loud} when ${what}`);
  }
  // Play it again straight away, and it's as loud as if it had never faded.
  const play: Command = { do: "play", from: 0 };
  const [plain, again] = [song, faded].map((each) => then(each, end + 0.01, play));
  assert(again! > 0.9 * plain!, `${again} of ${plain}`);
  // What you press is as loud as it is where you are.
  const press: Command = { do: "byHand", notes: sampleOf(faded, strip)! };
  const [start, over] = [then(faded, 0, { do: "pause" }, press), then(faded, end + 5, press)];
  assert(start > 1e-3 && Math.abs(20 * Math.log10(over / start)) < 1, `${over}, not ${start}`);
});

Deno.test("a shape can pan a strip, or bring in a send that's off", () => {
  const { song, strip, room } = strung(), off = sendTo(song, strip, room, 0);
  const send: Target = { of: strip, dial: { sends: room } }, side: Target = { of: strip, dial: "side" };
  const sent = addShape(off, send), panned = addShape(off, side);
  const both = (song: Song) => {
    const engine = new Engine(48000),
      left = new Float32Array(48000 * 5),
      right = new Float32Array(left.length);
    engine.send(...begin(kits(song), plan(song, "song")));
    engine.render(left, right);
    return [left, right] as const;
  };
  const [dry] = both(off), [wet] = both(setMove(sent.song, sent.id, send, 40));
  const added = wet.map((each, i) => each - dry[i]!);
  // It comes up from the bottom of the fader, which is quiet but not silent.
  assert(loudness(added, 3.5, 4.5) > 1e-3);
  assert(loudness(added, 0, 0.2) < loudness(added, 3.5, 4.5) / 20);
  const [left, right] = both(setMove(panned.song, panned.id, side, 1));
  near(loudness(left, 0, 0.1) / loudness(right, 0, 0.1), 1, 0.1);
  assert(loudness(right, 3.95, 4.05) > loudness(left, 3.95, 4.05) * 10);
});

Deno.test("a strip under a shape opens as it was saved, and what's gone isn't moved any more", () => {
  const { song, strip, room } = strung();
  const targets: Target[] = [{ of: strip, dial: "level" }, { of: strip, dial: "side" }, {
    of: strip,
    dial: { sends: room },
  }];
  const made = addShape(song), all = targets.reduce((next, each) => wireTo(next, made.id, each), made.song);
  assert.deepEqual(read(write(all)), all);
  const moves = (song: Song) => get(song, made.id, "shape").moves.map(dialOf);
  assert.deepEqual(moves(all), targets.map(dialOf));
  assert.deepEqual(moves(stopSending(all, strip, room)), targets.slice(0, 2).map(dialOf));
  assert.deepEqual(moves(removeStrip(all, room)), targets.slice(0, 2).map(dialOf));
  const faded = wireTo(all, made.id, { of: room, dial: "level" });
  assert.deepEqual(moves(removeStrip(faded, room)), targets.slice(0, 2).map(dialOf));
});

Deno.test("a drum that gets a strip to itself is still faded, and stops being when it goes back", () => {
  const { song, id } = addBeat(emptySong()), kit = get(song, id, "beat").sound;
  const placed = addSection(song), whole = stripFor(song, kit)!, [kick] = get(song, kit, "kit").sounds;
  const made = addShape(bringIn(placed.song, placed.id, id), { of: whole.id, dial: "level" });
  const alone = comeOutAlone(made.song, kick!);
  assert.deepEqual(get(alone.song, made.id, "shape").moves.map(({ of }) => of), [whole.id, alone.id]);
  const back = removeStrip(alone.song, alone.id);
  assert.deepEqual(get(back, made.id, "shape").moves.map(({ of }) => of), [whole.id]);
  assert.deepEqual(read(write(back)), back);
});

Deno.test("a new fade goes in wherever you hear the strip, and turns what's loud down", () => {
  const { song, section, strip } = strung(), made = addShape(song, { of: strip, dial: "level" });
  assert(playedBy(get(made.song, section, "section").parts.at(-1)!).includes(made.id));
  assert.deepEqual(get(made.song, made.id, "shape").moves, [{ of: strip, dial: "level", by: -24 }]);
  assert.deepEqual(dials(get(song, strip, "strip")).length, 3);
  assert(
    !couldMove(made.song, made.id).some((each) => dialOf(each) === dialOf({ of: strip, dial: "level" })),
  );
});

Deno.test("a shape can push a drive that a strip goes through, and stops when the drive goes", () => {
  const { song, strip, room } = strung(), quiet = sendTo(song, strip, room, 0);
  const { song: driven, id: drive } = addEffect(quiet, [{ strip }], characters.drive[0]!);
  const plain = changeSettings(driven, drive, "drive", { push: 0, edge: 0, level: 1 });
  const made = addShape(plain, { of: drive }), pushed = setMove(made.song, made.id, { of: drive }, 30);
  const [before, after] = [plain, pushed].map((each) => hear(each, 5));
  near(loudness(after!, 0, 0.1) / loudness(before!, 0, 0.1), 1, 0.2);
  assert(loudness(after!, 3.5, 4.5) > loudness(before!, 3.5, 4.5) * 3);
  const level: Target = { of: drive, dial: "level" }, quieter = wireTo(pushed, made.id, level);
  near(
    loudness(hear(setMove(quieter, made.id, level, -20), 5), 3.95, 4.05) / loudness(after!, 3.95, 4.05),
    0.1,
    0.02,
  );
  assert.equal(join(addShape(plain).song, made.id, drive)?.verb, "Shape pushes Warm");
  assert.deepEqual(get(remove(quieter, drive), made.id, "shape").moves, []);
  assert.deepEqual(read(write(quieter)), quieter);
  const stray = { ...get(quieter, made.id, "shape"), moves: [{ of: drive, dial: "side" as const, by: 1 }] };
  assert.throws(() => read(write(put(quieter, stray))), /isn't there/);
});

Deno.test("a shape can loosen a compressor, and only what it moves", () => {
  const { song, strip, room } = strung(), quiet = sendTo(song, strip, room, 0);
  const made = addEffect(quiet, [{ strip }], characters.compressor.find(({ name }) => name === "Squash")!);
  const firm = changeSettings(made.song, made.id, "compressor", { over: -40, gain: 0 });
  const loose = addShape(firm, { of: made.id }), moved = setMove(loose.song, loose.id, { of: made.id }, 40);
  const [held, eased, free] = [firm, moved, quiet].map((each) => hear(each, 5));
  assert(loudness(held!, 3.95, 4.05) < loudness(free!, 3.95, 4.05) / 4);
  near(loudness(eased!, 3.95, 4.05) / loudness(free!, 3.95, 4.05), 1, 0.1);
  near(loudness(eased!, 0.1, 0.15) / loudness(held!, 0.1, 0.15), 1, 0.2);
});

Deno.test("a shape by itself is heard on everything that goes through what it moves", () => {
  const { song, section } = held(), part = get(song, section, "section").parts[0]!.id;
  const [note] = plan(song, { thing: section }).cues,
    strip = strips(song).find(({ hears }) => hears.length)!.id;
  for (const route of [{ section, part }, { strip }]) {
    for (const like of [characters.drive[0]!, characters.compressor[0]!]) {
      const { song: through, id } = addEffect(song, [route], like);
      for (const target of dials(get(through, id, like.kind) as Drive | Compressor)) {
        const shaped = addShape(through, target), { cues, rides } = plan(shaped.song, { thing: shaped.id });
        assert.equal(rides.length, 1);
        assert.equal(
          cues[0]?.pitch,
          note!.pitch,
          `a ${like.kind} on ${"strip" in route ? "a strip" : "a part"}`,
        );
      }
    }
  }
});

Deno.test("a shape by itself is heard through the effect it moves, wherever else the same music plays", () => {
  const { song, section } = held(), part = get(song, section, "section").parts[0]!.id;
  const again = visit(song, section, song.visits.length - 1), other = another(song, section);
  for (
    const [whole, at] of [
      // Only the second section that plays it goes through the drive, or only the second visit.
      [other.song, { section: other.id, part }],
      [again, { section, part, visit: 1 }],
    ] as const
  ) {
    const { song: driven, id } = addEffect(whole, [at], characters.drive[0]!);
    const shaped = addShape(driven, dials(get(driven, id, "drive"))[0]!);
    assert.deepEqual(
      plan(shaped.song, { thing: shaped.id }).tracks.map(({ through }) => through.map((each) => each.id)),
      [[id]],
    );
  }
});
