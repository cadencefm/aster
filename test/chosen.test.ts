import assert from "node:assert/strict";
import {
  addBeat,
  addChord,
  addChords,
  addNote,
  addPhrase,
  again,
  alter,
  apartFrom,
  emptySong,
  follow,
  removeChord,
  setHit,
  shift,
  takeOut,
} from "../web/song/edit.ts";
import { CORE, get, type Id, limits, type Song } from "../web/song/model.ts";
import { firstLight } from "../web/song/example.ts";
import { blank, keepUp, type Look } from "../web/sky/look.ts";
import { strikes } from "../web/song/strikes.ts";
import { choose, chosenAfter, handled, inSlice, leading, nothing } from "../web/sky/chosen.ts";
import { spanOf } from "../web/sky/ring.ts";

type Row = readonly [at: number, degree: number, length?: number];

function tune(...rows: Row[]): { song: Song; id: Id } {
  let { song, id } = addPhrase(emptySong());
  for (const [at, degree, length = 1] of rows) {
    song = addNote(song, id, { at, degree, length, force: 0.7 }).song;
  }
  return { song, id };
}
function drums(...rows: (readonly [at: number, piece: number])[]): { song: Song; id: Id } {
  let { song, id } = addBeat(emptySong());
  for (const [at, piece] of rows) song = setHit(song, id, piece, at, true);
  return { song, id };
}
const notes = (song: Song, id: Id) => get(song, id, "phrase").notes.map(({ at, degree }) => [at, degree]);
const hits = (song: Song, id: Id) => get(song, id, "beat").hits.map(({ at, piece }) => [at, piece]);

Deno.test("chosen notes move together, go round past the top and leave the rest alone", () => {
  const { song, id } = tune([0, 0], [4, 2], [14, 4]);
  assert.deepEqual(notes(shift(song, id, [1, 2], { steps: 3, up: 1 }).song, id), [[0, 0], [7, 3], [1, 5]]);
  assert.deepEqual(notes(shift(song, id, [0], { steps: -1 }).song, id), [[15, 0], [4, 2], [14, 4]]);
});

Deno.test("chosen notes keep their shape at the top and bottom of the range", () => {
  const top = limits.degree[1];
  const { song, id } = tune([0, top - 1], [4, top - 5]);
  assert.deepEqual(notes(shift(song, id, [0, 1], { up: 9 }).song, id), [[0, top], [4, top - 4]]);
  const kit = drums([0, 1], [4, 2]);
  assert.deepEqual(hits(shift(kit.song, kit.id, [0, 1], { up: 5 }).song, kit.id), [[0, 1], [4, 2]]);
});

Deno.test("putting notes back where they began is no change at all", () => {
  const { song, id } = tune([0, 0], [4, 2]);
  assert.equal(shift(song, id, [0, 1], { steps: 0, up: 0 }).song, song);
  const kit = drums([0, 0]);
  assert.equal(shift(kit.song, kit.id, [0], { up: -2 }).song, kit.song);
});

Deno.test("a hit takes the place of the one it lands on, and stays chosen", () => {
  const { song, id } = drums([0, 0], [4, 0], [8, 1]);
  const moved = shift(song, id, [1], { steps: -4 });
  assert.deepEqual(hits(moved.song, id), [[0, 0], [8, 1]]);
  assert.deepEqual(moved.notes.map((index) => hits(moved.song, id)[index]), [[0, 0]]);
  // Two that are both chosen never take each other's place.
  assert.equal(hits(shift(song, id, [0, 1], { steps: 4 }).song, id).length, 3);
});

Deno.test("length and loudness change by the same amount and stay in range", () => {
  const { song, id } = tune([0, 0, 1], [4, 2, 4]);
  const { notes: changed } = get(
    shift(song, id, [0, 1], { longer: -2, louder: 0.5 }).song,
    id,
    "phrase",
  );
  assert.deepEqual(changed.map((note) => [note.length, note.force]), [[1, 1], [2, 1]]);
});

Deno.test("again repeats whole beats straight after, and the copy can go again", () => {
  const { song, id } = tune([0, 0], [3, 2], [8, 4]);
  const once = again(song, id, [0, 1])!;
  assert.deepEqual(notes(once.song, id), [[0, 0], [3, 2], [8, 4], [4, 0], [7, 2]]);
  assert.deepEqual(once.notes, [3, 4]);
  const twice = again(once.song, id, once.notes)!;
  assert.deepEqual(notes(twice.song, id).slice(5), [[8, 0], [11, 2]]);
  assert.equal(get(twice.song, id, "phrase").steps, 16);
});

Deno.test("again doubles the round only when everything is chosen", () => {
  const { song, id } = tune([0, 0], [12, 2, 4]);
  assert.equal(again(song, id, [1]), null);
  const all = again(song, id, [0, 1])!;
  assert.equal(get(all.song, id, "phrase").steps, 32);
  assert.deepEqual(notes(all.song, id).slice(2), [[16, 0], [28, 2]]);
});

Deno.test("again never writes the same hit twice", () => {
  const { song, id } = drums([0, 0], [4, 0], [2, 1]);
  const next = again(song, id, [0, 2])!;
  assert.deepEqual(hits(next.song, id), [[0, 0], [4, 0], [2, 1], [6, 1]]);
  assert.deepEqual(next.notes, [1, 3]);
});

Deno.test("chosen notes can become a melody of their own, in the same places and through the same chords", () => {
  const { song, id } = tune([0, 0], [4, 2], [8, 4]);
  const chords = addChords(song), heard = follow(chords.song, id, chords.id);
  const made = apartFrom(heard.song, heard.id, [1, 2]);
  const copy = get(made.song, made.id, "follow");
  assert.equal(copy.chords, chords.id);
  assert.deepEqual(notes(made.song, copy.phrase), [[4, 2], [8, 4]]);
  assert.deepEqual(notes(made.song, id), notes(song, id));
});

Deno.test("taking out chosen hits leaves the others", () => {
  const { song, id } = drums([0, 0], [4, 0], [8, 1]);
  assert.deepEqual(hits(takeOut(song, id, [0, 2]), id), [[4, 0]]);
});

Deno.test("a slice takes in what starts inside it, across the top too", () => {
  const { song, id } = tune([0, 0], [4, 2], [8, 4], [14, 1]);
  const all = strikes(song, id);
  assert.deepEqual(inSlice(all, 16, 0, 8).map((strike) => strike.at), [0, 4]);
  assert.deepEqual(inSlice(all, 16, 12, 6).map((strike) => strike.at), [14, 0]);
  assert.equal(inSlice(all, 16, 3, 16).length, 4);
});

Deno.test("every chosen note shows its handles while there's room, and one always does", () => {
  const { song, id } = tune([0, 0], [1, 0], [8, 4]);
  const phrase = get(song, id, "phrase"), all = strikes(song, id), span = spanOf(song, phrase, null);
  const ring = (r: number) => ({ x: 0, y: 0, r });
  const chosen = choose(song, phrase, all);
  assert.equal(handled(ring(900), song, phrase, span, chosen).length, 3);
  assert.deepEqual(handled(ring(160), song, phrase, span, chosen).map((strike) => strike.at), [0]);
  assert.deepEqual(handled(ring(900), song, phrase, span, nothing), []);
});

Deno.test("a note you chose over a later chord is the one over that chord, before and after you change it", () => {
  const { song, id } = tune([0, 0], [4, 2]), chords = addChords(song);
  const two = addChord(chords.song, chords.id, 0, 3), made = follow(two, id, chords.id);
  const thing = get(made.song, made.id, "follow"), all = strikes(made.song, made.id);
  const later = all.find(({ note, at }) => note === 0 && at === 16)!, first = all[0]!;
  assert.notEqual(later.pitch, first.pitch);
  const chosen = choose(made.song, thing, [later]);
  assert.deepEqual(leading(made.song, thing, chosen), later);
  const sharp = alter(made.song, id, chosen.notes, 1);
  assert.deepEqual(leading(sharp, thing, chosen), { ...later, alter: 1, pitch: later.pitch + 1 });
  // With one chord there's only one time round.
  const short = removeChord(made.song, chords.id, 1);
  assert.equal(leading(short, thing, chosen)?.at, 0);
  assert.equal(leading(made.song, thing, nothing), undefined);
});

Deno.test("the note you chose stays the one that leads when you drag it over another chord", () => {
  const { song, id } = tune([13, 0], [4, 2]), chords = addChords(song);
  const made = follow(addChord(chords.song, chords.id, 0, 3), id, chords.id);
  const thing = get(made.song, made.id, "follow"), steps = 32;
  const [first] = strikes(made.song, thing.id).filter(({ note }) => note === 0);
  const chosen = choose(made.song, thing, [first!]);
  for (const later of [5, -14, 32, 40]) {
    const moved = shift(made.song, id, chosen.notes, { steps: later });
    const at = (((13 + later) % steps) + steps) % steps;
    assert.equal(
      leading(moved.song, thing, chosenAfter(made.song, thing, chosen, moved, later))?.at,
      at,
      `${later} steps later`,
    );
  }
});

Deno.test("when a hit you drag takes another's place, the one that leads is still one you chose", () => {
  const { song, id } = drums([6, 0], [4, 0], [5, 0], [12, 0]), beat = get(song, id, "beat");
  const two = strikes(song, id).filter(({ at }) => at === 4 || at === 5);
  for (const picked of [two, two.toReversed()]) {
    const chosen = choose(song, beat, picked), moved = shift(song, id, chosen.notes, { steps: 1 });
    const after = chosenAfter(song, beat, chosen, moved, 1);
    assert.equal(leading(moved.song, get(moved.song, id, "beat"), after)?.at, picked[0]!.at + 1);
  }
});

Deno.test("when the song changes, you let go of whatever that took away", () => {
  const song = firstLight(), look = blank(), chosen = { notes: [1], lead: null, slice: null };
  const melody = song.things.find(({ kind }) => kind === "phrase")!.id;
  const keep = (at: Partial<Look>, next: Song, before = song) => {
    Object.assign(look, blank(), at);
    keepUp(look, next, before);
    return look;
  };
  const louder = { ...song, level: 0.5 };
  assert.equal(keep({ near: melody, chosen }, louder).chosen, chosen);
  assert.deepEqual(keep({ near: melody, chosen }, takeOut(song, melody, [0])).chosen, nothing);

  const [visit] = song.visits, last = song.visits.length - 1;
  assert.equal(keep({ near: visit!.section, visit: 0, item: 0, bar: 1 }, louder).visit, 0);
  const shorter = keep({ near: visit!.section, visit: 0, item: 50, bar: 99 }, { ...song, visits: [] });
  assert.deepEqual([shorter.visit, shorter.item], [null, null]);
  assert.equal(shorter.bar, get(song, visit!.section, "section").bars - 1);
  assert.equal(keep({ near: CORE, item: last }, { ...song, visits: song.visits.slice(1) }).item, null);

  const empty = emptySong(), spot = { x: 5, y: 5 };
  assert.ok(keep({}, empty).spot, "an empty sky offers you a start");
  assert.equal(keep({ spot }, song, empty).spot, null);
  assert.equal(keep({ spot }, louder).spot, spot, "a spot you pressed waits for you");
});
