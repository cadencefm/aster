import assert from "node:assert/strict";
import { addBeat, addChords, addPhrase, emptySong, follow, setHit } from "../web/song/edit.ts";
import { addEffect, wherePlayed } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { read } from "../web/song/file.ts";
import { isMaterial, needs, type Song, STEPS_PER_BEAT } from "../web/song/model.ts";
import { heads } from "../web/song/playing.ts";
import { plan } from "../web/song/plan.ts";
import { LANDED, type Trigger, triggers } from "../web/song/triggers.ts";
import { spots } from "../web/song/visits.ts";

const fivefold = read(Deno.readTextFileSync(new URL("fivefold.aster.json", import.meta.url)));
/** A melody or beat by its name. Its sound can have the same one. */
const named = (song: Song, name: string) =>
  song.things.find((thing) => isMaterial(thing) && thing.name === name)!.id;
const about = (a: number, b: number) => Math.abs(a - b) < 1e-6;
/** The lights on a wire at one moment. */
const on = (all: readonly Trigger[], from: string | null, to: string) =>
  all.filter((each) => each.from === from && each.to === to);

/** It takes a third of a second to get from one ring to the next, whatever the tempo. This is that in steps. */
const hop = ({ tempo }: Song) => 0.32 * (tempo / 60) * STEPS_PER_BEAT;

Deno.test("everything only sets off what it points at, so lights always go outwards", () => {
  for (const song of [firstLight(), fivefold]) {
    const { steps } = plan(song, "song");
    for (let step = 0; step < steps; step += 3.7) {
      for (
        const { from, to, visit, along } of triggers(song, "song", { position: step, steps, loop: true })
      ) {
        if (from === null) assert.equal(song.visits[visit!]!.section, to);
        else assert.ok(needs(song, from).includes(to), `${from} doesn't point at ${to}`);
        assert.ok(along >= 0 && along <= 1 + LANDED);
      }
    }
  }
});

Deno.test("a light lands on a sound exactly when you hear each note, swing and all", () => {
  for (const song of [firstLight(), { ...fivefold, swing: 0.25 }]) {
    const { steps, cues, tracks } = plan(song, "song");
    for (const [i, cue] of cues.entries()) {
      if (i % 7) continue;
      const landing = triggers(song, "song", { position: cue.at, steps, loop: true })
        .filter(({ to, along }) => to === tracks[cue.track]!.sound && about(along, 1));
      assert.ok(landing.length, `nothing lands at ${cue.at}`);
    }
  }
});

Deno.test("nothing lands on a sound that has no note then", () => {
  const { steps, cues, tracks } = plan(fivefold, "song");
  const key = (at: number, sound: string) => `${Math.round(at * 1e4)} ${sound}`;
  const heard = new Set(cues.map(({ at, track }) => key(at, tracks[track]!.sound)));
  const sounds = new Set(tracks.map(({ sound }) => sound));
  for (let step = 1; step < steps; step += 5.3) {
    for (const { to, along } of triggers(fivefold, "song", { position: step, steps, loop: false })) {
      if (!sounds.has(to)) continue;
      const at = step + (1 - along) * hop(fivefold);
      assert.ok(heard.has(key(at, to)), `${to} at ${at}`);
    }
  }
});

Deno.test("one wave goes from the core to the sound, each landing as the next one leaves", () => {
  const cell = named(fivefold, "Five-step Cell"), sum = named(fivefold, "Cell + Current");
  const harmony = named(fivefold, "Harmonic Current"), sound = needs(fivefold, cell)[0]!;
  const { start, section, index } = spots(fivefold).find(({ section }) =>
    needs(fivefold, section.id).includes(sum)
  )!;
  const { steps } = plan(fivefold, "song");
  const back = (hops: number) =>
    triggers(fivefold, "song", { position: start - hops * hop(fivefold), steps, loop: false });
  const lands = (hops: number, from: string | null, to: string) =>
    assert.ok(on(back(hops), from, to).some(({ along }) => about(along, 1)), `${from} to ${to}`);
  assert.ok(on(back(3), null, section.id).some(({ visit, along }) => visit === index && about(along, 1)));
  lands(2, section.id, sum);
  lands(1, sum, cell);
  lands(1, sum, harmony);
  lands(0, cell, sound);
});

Deno.test("chords that are only followed are read, and set nothing off", () => {
  const tune = addPhrase(emptySong()), chords = addChords(tune.song);
  const { song, id } = follow(chords.song, tune.id, chords.id);
  const [voice] = needs(song, chords.id), { steps } = plan(song, { thing: id });
  let read = 0;
  for (let step = 0; step < steps; step += 0.5) {
    const now = triggers(song, { thing: id }, { position: step, steps, loop: true }),
      { all, struck } = heads(song, { thing: id }, step);
    read += on(now, id, chords.id).length;
    assert.deepEqual(on(now, chords.id, voice!), []);
    assert.ok(all.has(chords.id) && !struck.has(chords.id));
  }
  assert.ok(read > 0);
});

Deno.test("near the end of a loop, the beginning is already on its way", () => {
  const made = addBeat(emptySong()), song = setHit(made.song, made.id, 0, 0, true), { id } = made;
  const { steps } = plan(song, { thing: id }), now = steps - hop(song) / 2, kit = needs(song, id)[0]!;
  assert.ok(
    on(triggers(song, { thing: id }, { position: now, steps, loop: true }), id, kit).some(({ along }) =>
      about(along, 0.5)
    ),
  );
  assert.deepEqual(
    on(triggers(song, { thing: id }, { position: now, steps, loop: false }), id, kit),
    [],
    "nothing comes next without a loop",
  );
});

Deno.test("what goes through a drive says so all the way to its sound", () => {
  const cell = named(fivefold, "Five-step Cell"), where = wherePlayed(fivefold, cell).slice(0, 1);
  const { song, id } = addEffect(fivefold, where), { steps, cues, tracks } = plan(song, "song");
  const sound = needs(song, cell)[0]!;
  for (const cue of cues.filter((each) => tracks[each.track]!.sound === sound)) {
    const driven = tracks[cue.track]!.through.length > 0;
    const landing = on(triggers(song, "song", { position: cue.at, steps, loop: true }), cell, sound).filter((
      { along },
    ) => about(along, 1));
    assert.ok(landing.some(({ through }) => through.includes(id) === driven));
  }
});
