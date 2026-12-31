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
import { get, playedBy, sections, type Song } from "../web/song/model.ts";
import { apartBy, orbits } from "../web/sky/orbits.ts";
import type { Point } from "../web/sky/ring.ts";
import { CORE, neighbours } from "../web/sky/seats.ts";

const TAU = Math.PI * 2;
const songs = [
  firstLight(),
  read(Deno.readTextFileSync(new URL("fivefold.aster.json", import.meta.url))),
];
/** A song after each step of writing it. */
function growing(): Song[] {
  const steps: Song[] = [];
  const keep = <T extends { song: Song; id: string }>(made: T): T => (steps.push(made.song), made);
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
    const at = (id: string): Point => {
      const { x, y, within } = places.get(id)!, keeper = within ? at(within) : { x: 0, y: 0 };
      return { x: keeper.x + x, y: keeper.y + y };
    };
    const all = [...places].map(([id, { r }]) => ({ id, at: at(id), r }));
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        assert.ok(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) > a.r + b.r, `${a.id} and ${b.id}`);
      }
    });
    const out = (id: string) => Math.hypot(at(id).x, at(id).y);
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
