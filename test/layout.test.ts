import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { part } from "../web/sky/camera.ts";
import { Layout } from "../web/sky/layout.ts";
import { orbits } from "../web/sky/orbits.ts";
import { neighbours, SCORE, seats } from "../web/sky/seats.ts";
import type { Id } from "../web/song/model.ts";

const TAU = Math.PI * 2;

Deno.test("what gathers around a ring never covers each other or the compass", () => {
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

/** A layout that has settled on First light. Without motion, each frame arrives straight away. */
function settled() {
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
  const layout = new Layout(), song = firstLight();
  const settle = () => {
    while (!layout.advance(song, null, 1));
  };
  settle();
  const go = (id: Id | null) => {
    layout.go(id);
    settle();
  };
  const named = (name: string) => song.things.find((thing) => thing.name === name)!;
  return { layout, song, places: orbits(song).places, settle, go, named };
}
const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

Deno.test("going to a ring moves the camera and nothing that isn't wired to it", () => {
  const { layout, song, places, go } = settled();
  for (const near of song.things) {
    go(near.id);
    assert.equal(layout.near, near.id);
    const wired = neighbours(song, near.id);
    for (const thing of song.things) {
      const ring = layout.ring(thing.id)!, place = layout.toScreen(places.get(thing.id)!);
      const home = close(ring.x, place.x) && close(ring.y, place.y);
      assert.equal(home, !wired.includes(thing.id), `${thing.name} beside ${near.name}`);
      assert.equal(ring.light < 0.5, home && thing !== near, `${thing.name} beside ${near.name}`);
    }
  }
});

Deno.test("pinching all the way to a ring gets you to the same place as pressing it", () => {
  const { layout, song, places, settle, go } = settled();
  const thing = song.things.find((each) => each.kind === "section")!;
  go(thing.id);
  const pressed = layout.ring(thing.id)!;
  go(null);
  const hand = layout.ring(thing.id)!;
  let away = Math.hypot(hand.x - layout.centre.x, hand.y - layout.centre.y);
  while (layout.ring(thing.id)!.r < pressed.r) {
    // The hand stays still, so the ring has to be followed even once it has slid away from it.
    layout.zoom(1.04, hand, thing.id);
    settle();
    const ring = layout.ring(thing.id)!;
    const now = Math.hypot(ring.x - layout.centre.x, ring.y - layout.centre.y);
    if (ring.r < pressed.r * 0.9) assert.ok(now <= away + 1e-6, "it comes to the middle as it grows");
    away = now;
  }
  assert.equal(layout.near, thing.id);
  assert.ok(away < pressed.r / 2);
  const gathered = neighbours(song, thing.id).map((id) => layout.away(id));
  assert.ok(gathered.length && gathered.every(Boolean));

  while (layout.ring(thing.id)!.r > pressed.r * 0.3) layout.zoom(0.96, layout.centre);
  settle();
  assert.equal(layout.near, null);
  for (const each of song.things) {
    const ring = layout.ring(each.id)!, place = layout.toScreen(places.get(each.id)!);
    assert.ok(close(ring.x, place.x) && close(ring.y, place.y), `${each.name} is home`);
    assert.equal(ring.light, 1);
  }
});

Deno.test("moving the view from one ring to another trades one for the other without a jump", () => {
  const { layout, song, places, settle, go } = settled();
  const [a, b] = song.things.filter((thing) => thing.kind === "section");
  go(a!.id);
  const from = layout.ring(a!.id)!, to = layout.toScreen(places.get(b!.id)!);
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2);
  const lights = () => song.things.map((thing) => layout.ring(thing.id)!.light);
  const near: (Id | null)[] = [layout.near];
  let before = lights();
  for (let i = 0; i < steps; i++) {
    layout.pan({ x: (from.x - to.x) / steps, y: (from.y - to.y) / steps });
    settle();
    const now = lights();
    now.forEach((light, each) => assert.ok(Math.abs(light - before[each]!) < 0.04, "nothing snaps"));
    before = now;
    if (layout.near !== near.at(-1)) near.push(layout.near);
  }
  assert.deepEqual(near.filter((id) => id !== null), [a!.id, b!.id]);
});

Deno.test("what you're going to never swings away from you first", () => {
  const far = { x: 0, y: 0, zoom: 0.6 }, close = { x: 700, y: -300, zoom: 11 };
  for (const [from, to] of [[far, close], [close, far]] as const) {
    let last = Infinity;
    for (let i = 0; i <= 50; i++) {
      const view = part(from, to, i / 50);
      const off = Math.hypot(close.x - view.x, close.y - view.y) * view.zoom;
      if (to === close) assert.ok(off <= last + 1e-6);
      else if (i) assert.ok(off >= last - 1e-6);
      last = off;
    }
    const end = part(from, to, 1);
    assert.ok(Math.hypot(end.x - to.x, end.y - to.y) < 1e-6);
  }
});

Deno.test("the song's ring is in the sky with its sections and in the corner everywhere else", () => {
  const { layout, song, go } = settled();
  const clear = () =>
    song.things.every((thing) => {
      const a = layout.ring(SCORE)!, b = layout.ring(thing.id)!;
      return Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r;
    });
  assert.ok(!layout.away(SCORE) && clear());
  go(song.things[0]!.id);
  assert.ok(layout.away(SCORE));
  assert.deepEqual([layout.ring(SCORE)!.x, layout.ring(SCORE)!.light], [62, 1]);
  go(SCORE);
  assert.ok(!layout.away(SCORE));
  assert.ok(close(layout.ring(SCORE)!.r, layout.reach));
});

Deno.test("something beside a ring is still away from its place while you carry it", () => {
  const { layout, song, go } = settled();
  const near = song.things.find((thing) => thing.kind === "section")!.id;
  const [beside] = neighbours(song, near),
    elsewhere = song.things.find((thing) => !neighbours(song, near).includes(thing.id) && thing.id !== near)!;
  go(near);
  for (const [id, away] of [[beside!, true], [elsewhere.id, false]] as const) {
    layout.advance(song, { id, at: { x: 90, y: 300 } }, 1);
    assert.equal(layout.ring(id)!.x, 90);
    assert.equal(layout.away(id), away);
  }
});

Deno.test("every ring you go to is as close as you last chose, until you fit", () => {
  const { layout, song, settle, go } = settled();
  const [first, second] = song.things.filter((thing) => thing.kind === "phrase").map((thing) => thing.id);
  go(first!);
  const usual = layout.ring(first!)!.r;
  layout.zoom(1.4, { x: 300, y: 200 });
  layout.pan({ x: 30, y: -40 });
  go(first!);
  assert.ok(close(layout.ring(first!)!.r, usual * 1.4));

  go(second!);
  const next = layout.ring(second!)!;
  assert.ok(close(next.r, usual * 1.4));
  assert.ok(close(next.x, layout.centre.x) && close(next.y, layout.centre.y));

  assert.ok(layout.moved);
  layout.fit();
  settle();
  assert.ok(close(layout.ring(second!)!.r, usual));
  assert.ok(!layout.moved);
});

Deno.test("however far you looked into one ring, you can see all of the next", () => {
  const { layout, song, go } = settled();
  const [first, second] = song.things.filter((thing) => thing.kind === "phrase").map((thing) => thing.id);
  go(first!);
  layout.zoom(7, layout.centre);
  go(second!);
  const { x, y, r } = layout.ring(second!)!, { centre } = layout;
  assert.ok(close(x, centre.x) && close(y, centre.y));
  assert.ok(r > layout.reach && r <= Math.min(centre.x, centre.y) + 0.5);
});

Deno.test("a ring you left before you got there doesn't change how close you like to be", () => {
  const { layout, song, go } = settled();
  const [first, second] = song.things.filter((thing) => thing.kind === "phrase").map((thing) => thing.id);
  go(first!);
  const usual = layout.ring(first!)!.r;
  layout.zoom(0.7, layout.centre);
  assert.ok(layout.near === first && !layout.arrived);
  go(null);
  go(second!);
  assert.ok(close(layout.ring(second!)!.r, usual));
});

Deno.test("the whole sky is how you left it when you come back from a ring", () => {
  const { layout, song, go } = settled();
  layout.pan({ x: 120, y: 30 });
  const before = layout.view;
  go(song.things[1]!.id);
  go(null);
  assert.deepEqual(layout.view, before);
});

Deno.test("spreading moves things apart and leaves them the same size", () => {
  const { layout, song, places, settle } = settled();
  const [a, b] = [song.things[1]!.id, song.things[3]!.id];
  const gap = () => Math.hypot(layout.ring(a)!.x - layout.ring(b)!.x, layout.ring(a)!.y - layout.ring(b)!.y);
  const before = { gap: gap(), ring: layout.ring(a)! };
  layout.spread(2, before.ring);
  settle();
  assert.ok(close(gap(), before.gap * 2));
  assert.equal(layout.ring(a)!.r, before.ring.r);
  assert.ok(close(layout.ring(a)!.x, before.ring.x), "what's under your hand stays there");

  // A place in the song still reads back as itself, so things land where you drop them.
  const place = places.get(song.things[1]!.id)!, back = layout.toSky(layout.toScreen(place));
  assert.ok(Math.hypot(back.x - place.x, back.y - place.y) < 1e-6);

  layout.fit();
  settle();
  assert.ok(close(gap(), before.gap));
});
