import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { Layout, seats } from "../web/sky/layout.ts";

const TAU = Math.PI * 2;

Deno.test("neighbours of an open ring never cover each other or the compass", () => {
  const out = 340;
  for (const count of [1, 2, 4, 7, 15, 24]) {
    const near = Array.from({ length: count }, (_, i) => ({ id: `${i}`, angle: i / count * TAU }));
    const placed = [...seats(near, out).values()];
    assert.equal(placed.length, count);
    placed.forEach((seat, i) => {
      const side = Math.abs(((seat.angle + TAU / 8) % (TAU / 4)) - TAU / 8);
      assert.ok(side > 0.2, `${count}: one sits under the compass`);
      for (const other of placed.slice(i + 1)) {
        const between = 2 * out * Math.abs(Math.sin((seat.angle - other.angle) / 2));
        const needed = Math.min(56, seat.room) + Math.min(56, other.room);
        assert.ok(between >= needed, `${count}: ${between.toFixed(0)} is too close for ${needed.toFixed(0)}`);
      }
    });
  }
});

Deno.test("neighbours keep their order around the ring, however unevenly they arrive", () => {
  const bars = [4, 4, 8, 8, 6, 1, 1, 8, 6, 1, 1, 6, 2, 2, 4];
  const all = bars.reduce((sum, each) => sum + each, 0);
  let start = 0;
  const near = bars.map((length, i) => {
    const angle = (start + length / 2) / all * TAU;
    start += length;
    return { id: `${i}`, angle };
  });
  const placed = [...seats(near, 340)].toSorted((a, b) => (a[1].angle % TAU) - (b[1].angle % TAU));
  const first = Number(placed[0]![0]);
  assert.deepEqual(placed.map(([id]) => Number(id)), bars.map((_, i) => (first + i) % bars.length));
});

Deno.test("every ring you open is as close as you last chose, until you fit", () => {
  // Without motion, each frame arrives straight away.
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
  const layout = new Layout(), song = firstLight();
  const [first, second] = song.things.filter((thing) => thing.kind === "phrase").map((thing) => thing.id);
  const open = (id: string | null) => {
    layout.advance(song, id, null, 1);
    return id === null ? null : layout.ring(id)!;
  };
  open(null);
  const usual = open(first!)!;
  layout.zoom(1.8, { x: 300, y: 200 });
  layout.pan({ x: 90, y: -40 });
  assert.ok(Math.abs(open(first!)!.r - usual.r * 1.8) < 1e-9);

  const next = open(second!)!;
  assert.ok(Math.abs(next.r - usual.r * 1.8) < 1e-9);
  assert.deepEqual({ x: next.x, y: next.y }, layout.centre);

  assert.ok(layout.moved);
  layout.fit();
  assert.equal(open(second!)!.r, usual.r);
  assert.ok(!layout.moved);
});

Deno.test("looking around the whole sky is still there after opening a ring", () => {
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
  const layout = new Layout(), song = firstLight();
  layout.advance(song, null, null, 1);
  layout.pan({ x: 120, y: 30 });
  const before = { ...layout.camera };
  layout.advance(song, song.things[1]!.id, null, 1);
  layout.advance(song, null, null, 1);
  assert.deepEqual(layout.camera, before);
});

Deno.test("spreading moves things apart and leaves them the same size", () => {
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
  const layout = new Layout(), song = firstLight();
  const settle = (open: string | null = null) => layout.advance(song, open, null, 1);
  settle();
  settle();
  const [a, b] = [song.things[1]!.id, song.things[3]!.id];
  const gap = () => Math.hypot(layout.ring(a)!.x - layout.ring(b)!.x, layout.ring(a)!.y - layout.ring(b)!.y);
  const before = { gap: gap(), ring: layout.ring(a)! };
  layout.spread(2, before.ring);
  settle();
  assert.ok(Math.abs(gap() - before.gap * 2) < 1e-6);
  assert.equal(layout.ring(a)!.r, before.ring.r);
  assert.ok(Math.abs(layout.ring(a)!.x - before.ring.x) < 1e-6, "what's under your hand stays there");

  // A place in the song still reads back as itself, so things land where you drop them.
  const place = song.things[1]!.at, back = layout.toSky(layout.toScreen(place));
  assert.ok(Math.hypot(back.x - place.x, back.y - place.y) < 1e-6);

  layout.fit();
  settle();
  assert.ok(Math.abs(gap() - before.gap) < 1e-6);
});
