import assert from "node:assert/strict";
import {
  addBeat,
  addChords,
  addPhrase,
  addSection,
  bringIn,
  emptySong,
  follow,
  setHit,
} from "../web/song/edit.ts";
import { addEffect, wherePlayed } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { read } from "../web/song/file.ts";
import { CORE, get, type Id, isMaterial, needs, type Song, STEPS_PER_BAR } from "../web/song/model.ts";
import { plan } from "../web/song/plan.ts";
import { heads } from "../web/song/playing.ts";
import { levelAt } from "../web/song/shape.ts";
import { addShape } from "../web/song/shaping.ts";
import { type Trigger, triggers } from "../web/song/triggers.ts";

const fivefold = read(Deno.readTextFileSync(new URL("fivefold.aster.json", import.meta.url)));
const songs = [firstLight(), { ...fivefold, swing: 0.25 }];
/** A melody or beat by its name. Its sound can have the same one. */
const named = (song: Song, name: string) =>
  song.things.find((thing) => isMaterial(thing) && thing.name === name)!.id;
/** What sets off one thing from another. */
const on = (all: readonly Trigger[], from: string, to: string) =>
  all.filter((each) => each.from === from && each.to === to);
/** A bar ahead, and a step behind. */
const near = { back: 1, on: STEPS_PER_BAR };
/** Only what begins right now. */
const now = { back: 1e-6, on: 1e-6 };

/** Whether one thing points at another: it's made from it, plays it or moves it. */
function pointsAt(song: Song, from: Id, to: Id): boolean {
  const thing = get(song, from);
  return needs(song, from).includes(to) || thing.kind === "shape" && thing.moves.some(({ of }) => of === to);
}

Deno.test("everything only sets off what it points at, so lights always go outwards", () => {
  for (const song of songs) {
    const { steps } = plan(song, "song");
    for (let step = 0; step < steps; step += 3.7) {
      const begins = triggers(song, "song", { position: step, steps, loop: true, played: Infinity }, near);
      for (const { from, to, visit, due } of begins) {
        if (from === CORE) assert.equal(song.visits[visit!]!.section, to);
        else assert.ok(pointsAt(song, from, to), `${from} doesn't point at ${to}`);
        assert.ok(due >= -near.back && due <= near.on);
      }
    }
  }
});

Deno.test("a sound is set off exactly when you hear each note, swing and all", () => {
  for (const song of songs) {
    const { steps, cues, tracks } = plan(song, "song");
    for (const [i, cue] of cues.entries()) {
      if (i % 7) continue;
      const begins = triggers(song, "song", { position: cue.at, steps, loop: true, played: Infinity }, now);
      assert.ok(begins.some(({ to }) => to === tracks[cue.track]!.sound), `nothing begins at ${cue.at}`);
    }
  }
});

Deno.test("a sound that has no note then isn't set off", () => {
  for (const song of songs) {
    const { steps, cues, tracks } = plan(song, "song");
    const key = (at: number, sound: string) => `${Math.round(at * 1e4)} ${sound}`;
    const heard = new Set(cues.map(({ at, track }) => key(at, tracks[track]!.sound)));
    const sounds = new Set(tracks.map(({ sound }) => sound));
    for (let step = 1; step < steps; step += 5.3) {
      for (
        const { to, due } of triggers(
          song,
          "song",
          { position: step, steps, loop: false, played: Infinity },
          near,
        )
      ) {
        if (sounds.has(to)) assert.ok(heard.has(key(step + due, to)), `${to} at ${step + due}`);
      }
    }
  }
});

Deno.test("sections and what they play are set off just as each begins, and never before", () => {
  for (const song of songs) {
    const { steps } = plan(song, "song"), kinds = new Set<string>(), moment = 1e-3;
    for (let step = 0; step < steps; step += STEPS_PER_BAR) {
      for (
        const { to, due } of triggers(
          song,
          "song",
          { position: step, steps, loop: true, played: Infinity },
          near,
        )
      ) {
        const thing = get(song, to), begins = step + due;
        if (due < 0 || thing.kind !== "section" && !isMaterial(thing)) continue;
        const head = heads(song, "song", (begins + moment) % steps).all.get(to);
        assert.ok(
          head !== undefined && head < 2 * moment,
          `${to} is at ${head}, and was set off at ${begins}`,
        );
        kinds.add(thing.kind);
      }
    }
    for (const kind of ["section", "follow", "phrase", "chords", "beat"]) {
      assert.ok(kinds.has(kind), `no ${kind} was set off`);
    }
  }
});

Deno.test("a shape says how high it is at every step, until its part stops", () => {
  const made = addPhrase(emptySong()), sounding = get(made.song, needs(made.song, made.id)[0]!, "sound");
  const section = addSection(made.song), drawn = addShape(section.song, { of: sounding.through[0]! });
  const song = bringIn(drawn.song, section.id, drawn.id), shape = get(song, drawn.id, "shape");
  const playing = { thing: section.id }, { steps } = plan(song, playing);
  const all = triggers(song, playing, { position: 0, steps, loop: false, played: Infinity }, {
    back: 0,
    on: 10 * steps,
  });
  const heights = on(all, shape.id, sounding.through[0]!);
  assert.deepEqual(heights.map(({ due }) => due), Array.from({ length: steps }, (_, step) => step));
  for (const { due, force } of heights) assert.equal(force, levelAt(shape, due % shape.steps));
});

Deno.test("chords that are only followed are read, and set nothing off", () => {
  const tune = addPhrase(emptySong()), chords = addChords(tune.song);
  const { song, id } = follow(chords.song, tune.id, chords.id);
  const [voice] = needs(song, chords.id), { steps } = plan(song, { thing: id });
  let read = 0;
  for (let step = 0; step < steps; step += 0.5) {
    const begins = triggers(
      song,
      { thing: id },
      { position: step, steps, loop: true, played: Infinity },
      near,
    );
    const { all, struck } = heads(song, { thing: id }, step);
    read += on(begins, id, chords.id).length;
    assert.deepEqual(on(begins, chords.id, voice!), []);
    assert.ok(all.has(chords.id) && !struck.has(chords.id));
  }
  assert.ok(read > 0);
});

Deno.test("as a loop ends, every time round that's coming is already known, however short it is", () => {
  const made = addBeat(emptySong()), { id } = made, song = setHit(made.song, id, 0, 0, true);
  const { steps } = plan(song, { thing: id }), position = steps - 0.5, kit = needs(song, id)[0]!;
  const due = (loop: boolean) =>
    on(
      triggers(song, { thing: id }, { position, steps, loop, played: Infinity }, { back: 0, on: 3 * steps }),
      id,
      kit,
    )
      .map((each) => each.due);
  assert.deepEqual(due(true), [0.5, 0.5 + steps, 0.5 + 2 * steps]);
  assert.deepEqual(due(false), [], "nothing comes next without a loop");
});

Deno.test("what goes through a drive says so all the way to its sound", () => {
  const cell = named(fivefold, "Five-step Cell"), where = wherePlayed(fivefold, cell).slice(0, 1);
  const { song, id } = addEffect(fivefold, where), { steps, cues, tracks } = plan(song, "song");
  const sound = needs(song, cell)[0]!;
  for (const cue of cues.filter((each) => tracks[each.track]!.sound === sound)) {
    const driven = tracks[cue.track]!.through.length > 0;
    const begins = on(
      triggers(song, "song", { position: cue.at, steps, loop: true, played: Infinity }, now),
      cell,
      sound,
    );
    assert.ok(begins.some(({ through }) => through.includes(id) === driven));
  }
});

Deno.test("what follows chords goes through its effect with the tune, and the chords only say what they are", () => {
  const song = firstLight(),
    { id: follow, phrase, chords } = song.things.find((each) => each.kind === "follow")!;
  const made = addEffect(song, wherePlayed(song, follow)), { steps } = plan(made.song, "song");
  const all = triggers(made.song, "song", { position: 0, steps, loop: false, played: 0 }, {
    back: 0,
    on: steps,
  });
  const tunes = on(all, follow, phrase), harmony = on(all, follow, chords);
  assert.ok(tunes.length && harmony.length);
  assert.ok(tunes.every(({ through }) => through.includes(made.id)));
  assert.ok(harmony.every(({ through }) => !through.length));
});

Deno.test("what began just before the loop came round is still known, unless you never heard it", () => {
  const made = addBeat(emptySong()), { id } = made, last = 15, kit = needs(made.song, id)[0]!;
  const song = { ...setHit(made.song, id, 0, last, true), swing: 0.5 }, { steps } = plan(song, { thing: id });
  assert.equal(steps, last + 1);
  const due = (played: number, loop = true) =>
    on(triggers(song, { thing: id }, { position: 0.01, steps, loop, played }, { back: 1, on: 0 }), id, kit)
      .map((each) => each.due);
  const [before] = due(steps);
  assert.ok(before && Math.abs(before + 0.51) < 1e-9, `${before}`);
  assert.deepEqual(due(0.01), [], "you've only just pressed play");
  assert.deepEqual(due(steps, false), [], "without a loop it was never there");
});
