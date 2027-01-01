import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import {
  addBeat,
  addChords,
  addPhrase,
  addSection,
  andThen,
  another,
  bringIn,
  emptySong,
  follow,
} from "../web/song/edit.ts";
import { read } from "../web/song/file.ts";
import { addEffect, wherePlayed } from "../web/song/effects.ts";
import { addShape } from "../web/song/shaping.ts";
import {
  CORE,
  get,
  type Id,
  isPlayed,
  playedBy,
  sections,
  type Song,
  users,
  type Where,
} from "../web/song/model.ts";
import { offLine, onLine, placeAt } from "../web/sky/beads.ts";
import { apartBy, clearOf, orbits } from "../web/sky/orbits.ts";
import type { Point } from "../web/sky/ring.ts";
import { neighbours } from "../web/sky/seats.ts";
import { partId, thingId } from "./ids.ts";

const TAU = Math.PI * 2;
const songs = [
  firstLight(),
  read(Deno.readTextFileSync(new URL("fivefold.aster.json", import.meta.url))),
];
/** A song after each step of writing it. */
function growing(): Song[] {
  const steps: Song[] = [];
  const keep = <T extends { song: Song; id: Id }>(made: T): T => (steps.push(made.song), made);
  const tune = keep(addPhrase(emptySong()));
  const chords = keep(addChords(tune.song));
  const sung = keep(follow(chords.song, tune.id, chords.id));
  const beat = keep(addBeat(sung.song));
  const first = keep(addSection(beat.song));
  keep({ song: bringIn(first.song, first.id, sung.id), id: first.id });
  let made = keep(andThen(steps.at(-1)!, first.id));
  for (let i = 0; i < 12; i++) made = keep(another(made.song, i % 2 ? tune.id : beat.id));
  for (let i = 0; i < 8; i++) made = keep(andThen(made.song, first.id));
  return steps;
}
/** The same song with a drive that two things share, and a shape. */
function rich(song: Song): Song {
  const [first, second] = song.things.filter((thing) => wherePlayed(song, thing.id).length > 0);
  const drive = addEffect(song, [...wherePlayed(song, first!.id), ...wherePlayed(song, second!.id)]);
  return addShape(drive.song, { of: drive.song.things.find((thing) => thing.kind === "filter")!.id }).song;
}
const turn = ({ x, y }: Point) => (Math.atan2(x, -y) + TAU) % TAU;

Deno.test("the song is in the middle and its sections go round it in the order you hear them", () => {
  for (const song of songs) {
    const { places } = orbits(song);
    const core = places.get(CORE)!;
    assert.deepEqual([core.x, core.y], [0, 0]);
    const heard = [...new Set(song.visits.map((visit) => visit.section))];
    const turns = heard.map((id) => turn(places.get(id)!));
    const first = turns.indexOf(Math.min(...turns));
    const clockwise = [...turns.slice(first), ...turns.slice(0, first)];
    assert.deepEqual(clockwise, clockwise.toSorted((a, b) => a - b), song.name);
    assert.ok(first === 0 || first === turns.length - 1, "the song starts at the top");
  }
});

Deno.test("no two rings touch, and what plays in a section is further out than it", () => {
  for (const song of [...songs, ...growing()]) {
    const { places } = orbits(song);
    // A ring's place is beside whatever keeps it, so follow that out into the sky.
    const at = (id: Where): Point => {
      const { x, y, within } = places.get(id)!, keeper = within ? at(within) : { x: 0, y: 0 };
      return { x: keeper.x + x, y: keeper.y + y };
    };
    const all = [...places].map(([id, { r }]) => ({ id, at: at(id), r }));
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        assert.ok(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) > a.r + b.r, `${a.id} and ${b.id}`);
      }
    });
    const out = (id: Where) => Math.hypot(at(id).x, at(id).y);
    for (const section of sections(song)) {
      for (const id of section.parts.flatMap(playedBy)) assert.ok(out(id) > out(section.id));
    }
  }
});

Deno.test("a part's line plays through exactly the sections that use it, in the order you hear them", () => {
  for (const song of songs) {
    const { lines, turn } = orbits(song);
    const heard = neighbours(song, CORE).map((id) => get(song, id, "section"));
    for (const { of: id, runs } of lines) {
      const plays = heard.filter((section) => section.parts.flatMap(playedBy).includes(id));
      assert.deepEqual(runs.flat(), plays.map((section) => section.id), id);
      runs.flat().slice(1).forEach((each, i) =>
        assert.ok(turn(runs.flat()[i]!, each) > 0, "always clockwise")
      );
      // Two stretches always have something between them that doesn't play it.
      runs.slice(1).forEach((run, i) => {
        const at = (section: string) => heard.findIndex((each) => each.id === section);
        assert.ok(at(run[0]!) - at(runs[i]!.at(-1)!) > 1);
      });
    }
  }
});

Deno.test("each shell says one thing: when it plays, the notes, the sound, where it comes out, and what comes back", () => {
  for (const song of [...songs, ...songs.map(rich), ...growing()]) {
    const { places, rim } = orbits(song);
    const far = (kinds: (thing: Song["things"][number]) => boolean) =>
      song.things.filter(kinds).filter(({ id }) => places.has(id) && places.get(id)!.within === undefined)
        .map(({ id }) => Math.hypot(places.get(id)!.x, places.get(id)!.y));
    const strip = (comesBack: boolean) => (thing: Song["things"][number]) =>
      thing.kind === "strip" && !thing.hears.length === comesBack;
    const shells = [
      far((thing) => thing.kind === "section"),
      far(isPlayed),
      far((thing) => thing.kind !== "section" && thing.kind !== "strip" && !isPlayed(thing)),
      far(strip(false)),
      far(strip(true)),
    ];
    for (const [i, shell] of shells.entries()) {
      for (const outer of shells.slice(i + 1)) {
        if (shell.length && outer.length) assert.ok(Math.max(...shell) < Math.min(...outer), song.name);
      }
    }
    for (const shell of shells.slice(2)) {
      assert.ok(Math.max(...shell, 0) - Math.min(...shell, Infinity) < 1e-6, "each of them is as far out");
    }
    // The main is round the edge, with the returns on it.
    if (rim) {
      assert.ok(rim > Math.max(...shells[3]!) && shells[4]!.every((out) => Math.abs(out - rim) < 1e-6));
    }
    assert.equal(rim > 0, song.visits.length > 0);
    assert.equal(shells[3]!.length > 0, song.visits.length > 0, "nothing comes out until there's a song");
  }
});

Deno.test("a sound sits by the first part that uses it", () => {
  for (const song of songs) {
    const { places } = orbits(song);
    for (const { id, kind } of song.things) {
      if (kind !== "sound" && kind !== "kit" || places.get(id)!.within !== undefined) continue;
      const first = Math.min(...users(song, id).map((user) => turn(places.get(user)!)));
      const aside = Math.abs(turn(places.get(id)!) - first);
      assert.ok(Math.min(aside, TAU - aside) < TAU / 8, `${id} is ${aside} away`);
    }
  }
});

Deno.test("things find the nearest place that's clear, or say there isn't one", () => {
  const past = [{ at: 1, wide: 0.2 }];
  assert.deepEqual(clearOf([{ angle: 2, past }], 0.3), [2]);
  assert.deepEqual(clearOf([{ angle: 1.05, past }], 0.3), [1.2]);
  // The first takes the near side, so the nearest place left is just past the other side.
  assert.deepEqual(clearOf([{ angle: 0.9, past }, { angle: 0.9, past }], 0.3), [0.8, 1.2]);
  assert.equal(clearOf([{ angle: 0, past: [{ at: 0, wide: 4 }] }], 0.3), null);
});

Deno.test("a song's first ring is in the middle until something bigger takes its place", () => {
  const { song, id } = addPhrase(emptySong());
  const { x, y } = orbits(song).places.get(id)!;
  assert.equal(Math.hypot(x, y), 0);
});

Deno.test("crowded neighbours move just far enough apart and keep their order", () => {
  assert.deepEqual(apartBy([1, 2, 3], 0.5), [1, 2, 3]);
  const placed = apartBy([1, 1, 1], 0.5);
  placed.forEach((angle, i) => assert.ok(Math.abs(angle - (0.5 + i * 0.5)) < 1e-9));
  const full = apartBy([0, 0.1, 6, 6.1, 6.2], TAU / 5);
  full.slice(1).forEach((angle, i) => assert.ok(angle - full[i]! >= TAU / 5 - 1e-9));
  assert.ok(full[0]! + TAU - full.at(-1)! >= TAU / 5 - 1e-9);
});

Deno.test("a sound meets the bead nearest where it starts first, and a bead you take hold of is where you see it", () => {
  const section = { x: 100, y: 300, r: 80 }, plays = { x: 420, y: 120, r: 40 }, of = 3;
  // Notes start at the section that asks for them, and sound starts at the instrument.
  const asked = {
    effect: thingId("drive"),
    from: thingId("beat"),
    to: thingId("section"),
    all: [{ section: thingId("section"), part: partId("a") }],
    of,
  };
  const sounding = {
    effect: thingId("drive"),
    from: thingId("kit"),
    to: thingId("strip"),
    all: [{ strip: thingId("strip") }],
    of,
  };
  for (const [ends, start] of [[asked, section], [sounding, plays]] as const) {
    const beads = [0, 1, 2].map((place) => onLine({ ...ends, place }, plays, section));
    const far = beads.map(({ x, y }) => Math.hypot(x - start.x, y - start.y));
    assert.ok(start.r < far[0]! && far[0]! < far[1]! && far[1]! < far[2]!);
    for (const [place, bead] of beads.entries()) {
      const { along, off } = offLine({ ...ends, place }, plays, section, bead);
      assert.ok(off < 1e-6);
      assert.equal(placeAt(along, of), place);
    }
  }
});
