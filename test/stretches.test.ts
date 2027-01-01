import assert from "node:assert/strict";
import { join } from "../web/sky/join.ts";
import { band, edgeAt, on, slotAt } from "../web/sky/ring.ts";
import {
  addBeat,
  addChords,
  addNote,
  addPhrase,
  addSection,
  another,
  bringIn,
  changePart,
  emptySong,
  moveStretch,
  playFrom,
  remove,
  removeStretch,
  resize,
  setHit,
  visit,
} from "../web/song/edit.ts";
import { read, write } from "../web/song/file.ts";
import {
  get,
  type Id,
  needs,
  partOn,
  playedBy,
  type Song,
  STEPS_PER_BAR,
  stretchAt,
} from "../web/song/model.ts";
import { heads, type Playing } from "../web/song/playing.ts";
import { partStrikes } from "../web/song/strikes.ts";
import { plan } from "../web/song/plan.ts";

/** A section of eight bars with one part. Each beat hits its own drum on its first step. */
function eight() {
  let song = emptySong();
  const beats: Id[] = [];
  for (const piece of [0, 1, 2]) {
    const made = addBeat(song);
    song = setHit(made.song, made.id, piece, 0, true);
    beats.push(made.id);
  }
  const made = addSection(song), [a, b, c] = beats as [Id, Id, Id];
  song = bringIn(resize(made.song, made.id, 8), made.id, a);
  const part = get(song, made.id, "section").parts[0]!.id;
  /** The drum you hear in each bar. A dot is a rest. */
  const bars = (song: Song) => {
    const section = get(song, made.id, "section"), out = Array(section.bars).fill(".");
    for (const strike of partStrikes(song, section, section.parts[0]!)) {
      assert.equal(strike.at % STEPS_PER_BAR, 0);
      out[strike.at / STEPS_PER_BAR] = "abc"[strike.piece]!;
    }
    return out.join("");
  };
  const from = (song: Song, bar: number, plays: Id | null) =>
    playFrom(song, { section: made.id, part }, bar, plays);
  return { song, section: made.id, part, a, b, c, bars, from };
}

Deno.test("a part can play one thing after another, with rests between", () => {
  const { song, a, b, c, bars, from } = eight();
  assert.equal(bars(song), "aaaaaaaa");
  const row = from(from(from(song, 4, b), 6, null), 7, c);
  assert.equal(bars(row), "aaaabb.c");
  assert.equal(bars(from(row, 5, a)), "aaaaba.c", "it lasts until the next stretch");
  assert.equal(bars(from(row, 4, c)), "aaaacc.c", "from where one starts, it takes its place");
  assert.equal(from(row, 4, b), row);
  assert.deepEqual(read(write(row)), row);
});

Deno.test("each stretch starts what it plays from the beginning", () => {
  const { song, section, part, b, from } = eight();
  const long = setHit(resize(song, b, 48), b, 2, 16, true);
  const row = from(from(long, 1, b), 6, b), own = get(row, section, "section");
  const hits = partStrikes(row, own, own.parts[0]!).filter((strike) => strike.piece === 2);
  assert.deepEqual(hits.map((strike) => strike.at / STEPS_PER_BAR), [2, 5, 7]);
  assert.equal(heads(row, { thing: section }, 6.5 * STEPS_PER_BAR).all.get(b), STEPS_PER_BAR / 2);
  assert.ok(!heads(from(row, 6, null), { thing: section }, 6.5 * STEPS_PER_BAR).all.has(b), part);
});

Deno.test("a long chord is let go where its stretch ends, and a note that swings lasts up to the line", () => {
  const held = (song: Song, playing: Playing = "song") =>
    plan(song, playing).cues.filter(({ length }) => length > 1).map(({ at, length }) => [at, at + length]);
  const made = addChords(emptySong()), bar = STEPS_PER_BAR;
  const long = resize(made.song, made.id, 4 * bar), two = addSection(long);
  const first = bringIn(resize(two.song, two.id, 2), two.id, made.id);
  const song = addSection(first).song, part = get(song, two.id, "section").parts[0]!.id;
  const notes = 3, each = (from: number, to: number) => Array(notes).fill([from, to]);
  assert.deepEqual(held(song), each(0, 2 * bar), "the next section begins without it");
  assert.deepEqual(held(song, { thing: two.id }), each(0, 2 * bar));
  const where = { section: two.id, part };
  assert.deepEqual(held(playFrom(song, where, 1, null)), each(0, bar), "so does a rest");
  assert.deepEqual(held(resize(song, two.id, 6)), [...each(0, 4 * bar), ...each(4 * bar, 6 * bar)]);
  assert.deepEqual(
    held(song, { thing: made.id }),
    each(0, 4 * bar),
    "by itself it's as long as you wrote it",
  );

  // The last step of a bar comes late when it swings, and the note on it is let go at the line.
  const tune = addPhrase({ ...emptySong(), swing: 0.5 });
  const note = (at: number, length: number) => ({ at, length, degree: 0, force: 0.8 });
  const last = addNote(addNote(tune.song, tune.id, note(13, 1)).song, tune.id, note(15, 3)).song;
  const sung = addSection(last);
  const swung = plan(bringIn(resize(sung.song, sung.id, 1), sung.id, tune.id), { thing: sung.id }).cues;
  assert.deepEqual(swung.map(({ at, length }) => [at, at + length]), [[13.5, 14], [15.5, 16]]);
});

Deno.test("moving a stretch covers what it goes over, and moved to the end it's gone", () => {
  const { song, section, part, b, c, bars, from } = eight();
  const row = from(from(song, 3, b), 5, c);
  const moved = (index: number, bar: number) => bars(moveStretch(row, { section, part }, index, bar));
  assert.equal(bars(row), "aaabbccc");
  assert.equal(moved(1, 1), "abbbbccc");
  assert.equal(moved(1, 4), "aaaabccc");
  assert.equal(moved(1, 6), "aaaaaabb");
  assert.equal(moved(1, 0), "bbbbbccc");
  assert.equal(moved(2, 2), "aacccccc");
  assert.equal(moved(2, 8), "aaabbbbb");
  assert.equal(moved(2, 99), "aaabbbbb");
  assert.equal(moveStretch(row, { section, part }, 1, 3), row);
});

Deno.test("what came before a stretch plays on when you take it out", () => {
  const { song, section, part, b, c, bars, from } = eight();
  const row = from(from(song, 3, b), 5, c);
  const without = (index: number) => removeStretch(row, { section, part }, index);
  assert.equal(bars(without(1)), "aaaaaccc");
  assert.equal(bars(without(0)), "bbbbbccc");
  assert.equal(get(removeStretch(song, { section, part }, 0), section, "section").parts.length, 0);
  assert.equal(get(from(song, 0, null), section, "section").parts.length, 0, "a part has to play something");
});

Deno.test("removing a beat leaves a rest, so nothing after it moves", () => {
  const { song, section, a, b, c, bars, from } = eight();
  const row = from(from(song, 3, b), 5, c);
  assert.equal(bars(remove(row, b)), "aaa..ccc");
  assert.equal(get(remove(remove(remove(row, b), a), c), section, "section").parts.length, 0);
});

Deno.test("a shorter section keeps what no longer fits for when it's longer again", () => {
  const { song, section, b, bars, from } = eight();
  const row = from(song, 5, b), short = resize(row, section, 4);
  assert.equal(bars(short), "aaaa");
  assert.equal(bars(resize(short, section, 8)), "aaaaabbb");
});

Deno.test("two sounds in one part each have a channel, and share the part's mix and its visits", () => {
  const { song, section, part, b, from } = eight();
  const tune = addPhrase(song);
  const { song: sung } = addNote(tune.song, tune.id, { at: 0, degree: 0, length: 4, force: 0.7 });
  const row = visit(visit(from(from(sung, 2, b), 4, tune.id), section, 0), section, 0);
  const { tracks, cues } = plan(row, "song");
  // Each beat was made with a kit of its own.
  assert.equal(tracks.length, 3);
  assert.equal(new Set(tracks.map((track) => track.level)).size, 1);
  assert.ok(cues.every((cue) => tracks[cue.track]));
  const quiet = changePart(row, section, part, { silent: true }, 0);
  assert.equal(plan(quiet, "song").cues.length, cues.length * (row.visits.length - 1) / row.visits.length);
  const own = get(row, section, "section").parts[0]!;
  assert.equal(partOn(own, row.visits[1]), own, "a visit without changes plays the part itself");
});

Deno.test("one visit can play its own row, and what it needs is wired to the section", () => {
  const { song, section, part, a, b, c, bars, from } = eight();
  const twice = visit(from(song, 4, b), section, 1), second = { section, part, visit: 1 };
  const fill = playFrom(twice, second, 7, c);
  const row = (song: Song, index: number) => {
    const own = get(song, section, "section").parts[0]!;
    return bars({
      ...song,
      things: song.things.map((each) =>
        each.id === section
          ? { ...get(song, section, "section"), parts: [partOn(own, song.visits[index])] }
          : each
      ),
    });
  };
  assert.deepEqual([0, 1].map((index) => row(fill, index)), ["aaaabbbb", "aaaabbbc"]);
  assert.ok(needs(fill, section).includes(c));
  assert.deepEqual(read(write(fill)), fill);
  assert.equal(plan(fill, "song").cues.filter((cue) => cue.piece === 2).length, 1);
  const lit = (bar: number) => [b, c].filter((id) => heads(fill, "song", bar * 16).all.has(id));
  assert.deepEqual([lit(7), lit(15)], [[b], [c]], "what lights up is what's playing");
  assert.deepEqual(removeStretch(fill, second, 2), twice, "the same as everywhere is no change at all");
  assert.equal(row(remove(fill, c), 1), "aaaabbb.");
  assert.equal(row(remove(fill, a), 0), "....bbbb");
  assert.equal(row(removeStretch(removeStretch(fill, second, 1), second, 1), 1), "aaaaaaaa");
  const quiet = playFrom(twice, second, 0, null), rest = playFrom(quiet, second, 4, null);
  assert.equal(get(rest, section, "section").parts.length, 1, "it still plays the other time");
  assert.equal(plan(rest, "song").cues.length, plan(twice, "song").cues.length / 2);
});

Deno.test("removing what only one visit plays leaves that part silent there, with the section's own row under it", () => {
  const { song, a, b, section, part } = eight(), again = visit(song, section, 1);
  const own = playFrom(again, { section, part, visit: 1 }, 0, b), gone = remove(own, b);
  assert.deepEqual(gone.visits[1]!.changes, { [part]: { silent: true } });
  assert.deepEqual(playedBy(get(gone, section, "section").parts[0]!), [a]);
  assert.deepEqual(read(write(gone)), gone);
});

Deno.test("a copy of a section plays the same row", () => {
  const { song, section, b, bars, from } = eight();
  const row = from(song, 5, b), made = another(row, section);
  assert.deepEqual(
    get(made.song, made.id, "section").parts.map((part) => part.stretches),
    get(row, section, "section").parts.map((part) => part.stretches),
  );
  assert.equal(bars(made.song), "aaaaabbb");
});

Deno.test("a bar you can see is the bar you hold, all the way round", () => {
  const { song, section, part, b, from } = eight();
  const own = get(from(song, 3, b), section, "section"), ring = { x: 40, y: -20, r: 300 };
  const { inner, outer } = band(1, 0), middle = (inner + outer) / 2;
  for (let bar = 0; bar < own.bars; bar++) {
    const at = on(ring, (bar + 0.5) / own.bars, middle);
    assert.deepEqual(slotAt(ring, own, at), { part: 0, bar });
    assert.equal(stretchAt(own.parts[0]!, bar), bar < 3 ? 0 : 1);
    assert.equal(edgeAt(ring, own, 0, at), null);
  }
  assert.equal(edgeAt(ring, own, 0, on(ring, 3 / own.bars, middle)), 1);
  assert.equal(edgeAt(ring, own, 0, on(ring, 0, middle)), null, "the first begins at the top");
  assert.equal(slotAt(ring, own, on(ring, 0.5, 0.1)), null, part);
});

Deno.test("dropping a ring on a bar plays it from there", () => {
  const { song, section, a, b, bars } = eight();
  const plan = join(song, b, section, { part: 0, bar: 5 })!;
  assert.match(plan.verb, /from bar 6$/);
  assert.equal(bars(plan.run(song).song), "aaaaabbb");
  assert.equal(join(song, a, section, { part: 0, bar: 0 }), null, "it already plays there");
});

Deno.test("a file with stretches out of order says so instead of opening", () => {
  const { song, b, from } = eight();
  const text = write(from(song, 5, b));
  assert.throws(() => read(text.replace('"from": 0', '"from": 6')), /stretches should be in order/);
  assert.throws(() => read(text.replace(`"plays": "${b}"`, '"plays": "nowhere"')), /missing its phrase/);
});
