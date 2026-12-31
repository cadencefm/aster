import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { addPhrase } from "../web/song/edit.ts";
import { read } from "../web/song/file.ts";
import { get, type Place, sections, type Song } from "../web/song/model.ts";
import { apartBy, orbits, sizes } from "../web/sky/orbits.ts";
import { neighbours, SCORE } from "../web/sky/seats.ts";

const TAU = Math.PI * 2;
const songs = [
  firstLight(),
  read(Deno.readTextFileSync(new URL("fivefold.aster.json", import.meta.url))),
];
const turn = ({ x, y }: Place) => (Math.atan2(x, -y) + TAU) % TAU;

Deno.test("the song is in the middle and its sections go round it in the order you hear them", () => {
  for (const song of songs) {
    const { places } = orbits(song);
    assert.deepEqual(places.get(SCORE), { x: 0, y: 0 });
    const heard = [...new Set(song.visits.map((visit) => visit.section))];
    const turns = heard.map((id) => turn(places.get(id)!));
    const first = turns.indexOf(Math.min(...turns));
    const clockwise = [...turns.slice(first), ...turns.slice(0, first)];
    assert.deepEqual(clockwise, clockwise.toSorted((a, b) => a - b), song.name);
    assert.ok(first === 0 || first === turns.length - 1, "the song starts at the top");
  }
});

Deno.test("no two rings touch, and what plays in a section is further out than it", () => {
  for (const song of songs) {
    const { places, size } = orbits(song);
    const all = [...places].map(([id, at]) => ({
      id,
      at,
      r: id === SCORE ? size : sizes[song.things.find((thing) => thing.id === id)!.kind],
    }));
    all.forEach((a, i) => {
      for (const b of all.slice(i + 1)) {
        assert.ok(Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y) > a.r + b.r, `${a.id} and ${b.id}`);
      }
    });
    const out = (id: string) => Math.hypot(places.get(id)!.x, places.get(id)!.y);
    for (const section of sections(song)) {
      for (const part of section.parts) assert.ok(out(part.plays) > out(section.id));
    }
  }
});

Deno.test("a part's comets go round every section that plays it and no others", () => {
  for (const song of songs) {
    const { places, loops } = orbits(song);
    for (const id of new Set(loops.map((loop) => loop.of))) {
      const own = loops.filter((loop) => loop.of === id);
      for (const section of neighbours(song, SCORE).map((each) => get(song, each, "section"))) {
        const inside = own.some((loop) => around(loop.points, places.get(section.id)!));
        assert.equal(inside, section.parts.some((part) => part.plays === id), `${id} and ${section.name}`);
      }
      // The song is at the focus of every one of them.
      assert.ok(own.every((loop) => around(loop.points, { x: 0, y: 0 })));
    }
  }
});

Deno.test("a song's first ring is in the middle until something bigger takes its place", () => {
  const empty: Song = { ...firstLight(), things: [], visits: [] };
  const { song, id } = addPhrase(empty, { x: 0, y: 0 });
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

/** Whether a closed path goes round a place. */
function around(path: readonly Place[], at: Place): boolean {
  let inside = false;
  path.forEach((a, i) => {
    const b = path[(i + 1) % path.length]!;
    if (a.y > at.y !== b.y > at.y && at.x < (b.x - a.x) * (at.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  });
  return inside;
}
