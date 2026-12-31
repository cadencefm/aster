import assert from "node:assert/strict";
import { addPhrase, addSection, bringIn, changePart, emptySong, remove } from "../web/song/edit.ts";
import { copySound } from "../web/song/making.ts";
import { read, write } from "../web/song/file.ts";
import { find, get, type Shape, type Song } from "../web/song/model.ts";
import { heads, plan } from "../web/song/play.ts";
import { drawTo, levelAt, lifts, moveCorner, removeCorner, settle, turned } from "../web/song/shape.ts";
import { addShape, couldBeMovedBy, couldMove, outlet, setMove, wireTo } from "../web/song/shaping.ts";
import { Engine, kits } from "../web/sound/engine.ts";

const near = (a: number, b: number, off: number) =>
  assert(Math.abs(a - b) <= off, `${a} is not within ${off} of ${b}`);

/** One long low note a bar, bright at its source, through a filter that's nearly shut. */
function held(): { song: Song; section: string; filter: string; wave: string; sound: string } {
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
  engine.send({ plan: plan(song, "song"), kits: kits(song), play: 0 });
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
  const made = addShape(song, filter), shaped = setMove(made.song, made.id, filter, 5);
  assert(get(shaped, section, "section").parts.some((part) => part.stretches[0]!.plays === made.id));
  const plain = hear(song, 4), open = hear(shaped, 4);
  // At 120 beats a minute, four bars take eight seconds, so the shape is highest after four.
  near(bright(open, 0, 0.1), bright(plain, 0, 0.1), 0.01);
  assert(bright(open, 3, 3.9) > bright(plain, 3, 3.9) * 2);
  assert(bright(open, 1, 1.9) < bright(open, 3, 3.9));
  const part = get(shaped, section, "section").parts.at(-1)!;
  assert.deepEqual(hear(changePart(shaped, section, part.id, { silent: true }), 2), hear(song, 2));
});

Deno.test("a shape that doesn't move anything changes nothing", () => {
  const { song, filter } = held(), made = addShape(song, filter);
  assert.deepEqual(hear(setMove(made.song, made.id, filter, 0), 2), hear(song, 2));
});

Deno.test("a shape can bend a wave's pitch without a click", () => {
  const { song, wave } = held(), made = addShape(song, wave);
  const bent = hear(setMove(made.song, made.id, wave, 12), 4), plain = hear(song, 4);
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
  const { song, filter } = held(), made = addShape(song, filter);
  const at = (step: number) => lifts(made.song, heads(made.song, "song", step).all).get(filter);
  assert.deepEqual([0, 16, 32].map(at), [0, 1.5, 3]);
});

Deno.test("a shape and what it moves can each go without the other", () => {
  const { song, filter, sound } = held(), made = addShape(song, filter);
  const gone = remove(made.song, filter);
  assert.deepEqual(find(gone, filter), undefined);
  assert.deepEqual(get(gone, made.id, "shape").moves, []);
  assert.deepEqual(find(remove(made.song, made.id), sound)?.id, sound);
});

Deno.test("a copy of a sound is moved by the same shape", () => {
  const { song, filter, sound } = held(), made = addShape(song, filter);
  const copy = copySound(made.song, sound), { through } = get(copy.song, copy.id, "sound");
  assert.deepEqual(get(copy.song, made.id, "shape").moves.map((each) => each.of), [filter, through.at(-1)!]);
});

Deno.test("a song with a shape opens as it was saved", () => {
  const { song, filter, wave } = held(), made = addShape(song, filter);
  const both = wireTo(made.song, made.id, wave);
  assert.deepEqual(read(write(both)), both);
});

Deno.test("a shape offers the rest of its own sound first, then one piece of each sound beside it", () => {
  const { song, section, filter, wave, sound } = held();
  const other = addPhrase(song, "bass"), beside = get(other.song, other.id, "phrase").sound;
  const away = addPhrase(other.song, "bass");
  const made = addShape(bringIn(away.song, section, other.id), filter);
  const waves = get(song, sound, "sound").hears.map(({ of }) => of);
  assert.deepEqual(couldMove(made.song, made.id), [...waves, outlet(made.song, beside)]);
  assert.deepEqual(couldBeMovedBy(made.song, wave).map(({ id }) => id), [made.id]);
  assert.deepEqual(couldBeMovedBy(made.song, filter), []);
  assert.equal(outlet(made.song, sound), filter);
});
