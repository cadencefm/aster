import assert from "node:assert/strict";
import { firstLight } from "../web/song/example.ts";
import { part } from "../web/sky/camera.ts";
import { corners } from "../web/sky/corners.ts";
import { Layout } from "../web/sky/layout.ts";
import { orbits } from "../web/sky/orbits.ts";
import { neighbours, seats } from "../web/sky/seats.ts";
import { CORE, type Id, keepers, kept, limits, type Where } from "../web/song/model.ts";
import { thingId, visitId } from "./ids.ts";
import { phones } from "./windows.ts";

const TAU = Math.PI * 2;

Deno.test("what gathers around a ring never covers each other or the compass", () => {
  const out = 340;
  for (const count of [1, 2, 4, 7, 15, 24]) {
    const near = Array.from({ length: count }, (_, i) => ({ id: thingId(`${i}`), angle: i / count * TAU }));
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
    return { id: thingId(`${i}`), angle };
  });
  const placed = [...seats(near, 340)].toSorted((a, b) => (a[1].angle % TAU) - (b[1].angle % TAU));
  const first = Number(placed[0]![0]);
  assert.deepEqual(placed.map(([id]) => Number(id)), bars.map((_, i) => (first + i) % bars.length));
});

/** A layout that has settled on a song. Without motion, each frame arrives straight away. */
function settled(song = firstLight(), window?: Parameters<Layout["resize"]>[0]) {
  const layout = new Layout({ matches: true }), { places } = orbits(song);
  if (window) layout.resize(window);
  const settle = () => {
    while (!layout.advance(song, null, 1));
  };
  settle();
  const go = (id: Where | null) => {
    layout.go(id);
    settle();
  };
  /** Where something is in the sky, going out from ring to ring. */
  const place = (id: Id): { x: number; y: number } => {
    const { x, y, within } = places.get(id)!;
    const keeper = within === undefined ? { x: 0, y: 0 } : place(within);
    return { x: keeper.x + x, y: keeper.y + y };
  };
  /** Where something rests. What a ring keeps rests beside that ring, unless it's the one you're at. */
  const rest = (id: Id): { x: number; y: number } => {
    const { x, y, within } = places.get(id)!;
    if (within === undefined || layout.near === id) return layout.toScreen(place(id));
    const keeper = layout.ring(within)!, scale = keeper.r / places.get(within)!.r;
    return { x: keeper.x + x * scale, y: keeper.y + y * scale };
  };
  const named = (name: string) => song.things.find((thing) => thing.name === name)!;
  return { layout, song, places, rest, settle, go, named };
}
const close = (a: number, b: number) => Math.abs(a - b) < 1e-6;

Deno.test("going to a ring moves the camera and nothing that isn't wired to it", () => {
  const { layout, song, rest, go } = settled();
  for (const near of song.things) {
    go(near.id);
    assert.equal(layout.near, near.id);
    const wired = neighbours(song, near.id);
    for (const thing of song.things) {
      const ring = layout.ring(thing.id)!, place = rest(thing.id);
      const home = close(ring.x, place.x) && close(ring.y, place.y);
      assert.equal(home, !wired.includes(thing.id), `${thing.name} beside ${near.name}`);
      assert.equal(ring.light < 0.5, home && thing !== near, `${thing.name} beside ${near.name}`);
    }
  }
});

Deno.test("pinching all the way to a ring gets you to the same place as pressing it", () => {
  const { layout, song, rest, settle, go } = settled();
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
    const ring = layout.ring(each.id)!, place = rest(each.id);
    assert.ok(close(ring.x, place.x) && close(ring.y, place.y), `${each.name} is home`);
    assert.equal(ring.light, ring.out);
  }
});

Deno.test("moving the view from one ring to another trades one for the other without a jump", () => {
  const { layout, song, places, settle, go } = settled();
  const [a, b] = song.things.filter((thing) => thing.kind === "section");
  go(a!.id);
  const from = layout.ring(a!.id)!, to = layout.toScreen(places.get(b!.id)!);
  const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 2);
  const lights = () => song.things.map((thing) => layout.ring(thing.id)!.light);
  const near: (Where | null)[] = [layout.near];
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

Deno.test("the core is in the sky with its sections and in the corner everywhere else", () => {
  const { layout, song, go } = settled();
  const clear = () =>
    song.things.every((thing) => {
      const a = layout.ring(CORE)!, b = layout.ring(thing.id)!;
      return Math.hypot(a.x - b.x, a.y - b.y) > a.r + b.r;
    });
  assert.ok(!layout.away(CORE) && clear());
  go(song.things[0]!.id);
  assert.ok(layout.away(CORE));
  assert.deepEqual([layout.ring(CORE)!.x, layout.ring(CORE)!.light], [62, 1]);
  go(CORE);
  assert.ok(!layout.away(CORE));
  assert.ok(close(layout.ring(CORE)!.r, layout.reach));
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
  const { layout, song, places, settle, named } = settled();
  const [a, b] = [named("Chords").id, song.things.find((each) => each.kind === "section")!.id];
  const gap = () => Math.hypot(layout.ring(a)!.x - layout.ring(b)!.x, layout.ring(a)!.y - layout.ring(b)!.y);
  const before = { gap: gap(), ring: layout.ring(a)! };
  layout.spread(2, before.ring);
  settle();
  assert.ok(close(gap(), before.gap * 2));
  assert.equal(layout.ring(a)!.r, before.ring.r);
  assert.ok(close(layout.ring(a)!.x, before.ring.x), "what's under your hand stays there");

  // A place in the song still reads back as itself, so things land where you drop them.
  const place = places.get(a)!, back = layout.toSky(layout.toScreen(place));
  assert.ok(Math.hypot(back.x - place.x, back.y - place.y) < 1e-6);

  layout.fit();
  settle();
  assert.ok(close(gap(), before.gap));
});

Deno.test("what a sound keeps comes out as you get closer, and gathers when you're there", () => {
  const { layout, song, places, settle, go } = settled();
  const sound = song.things.find((each) => each.kind === "sound" && !keepers(song).has(each.id))!;
  const inside = kept(song, sound.id), out = () => inside.map((id) => layout.ring(id)!.out);
  assert.ok(inside.length > 2);
  assert.deepEqual(new Set(out()), new Set([0]), "out of sight from the whole sky");
  assert.deepEqual(new Set(inside.map((id) => layout.cover(id))), new Set([sound.id]));
  let before = out();
  while (layout.near !== sound.id) {
    layout.zoom(1.01, layout.toScreen(places.get(sound.id)!), sound.id);
    settle();
    const now = out();
    now.forEach((each, i) => {
      assert.ok(each >= before[i]! - 1e-6, "it never goes back in on the way");
      assert.ok(each - before[i]! < 0.12, "or jumps out");
    });
    before = now;
  }
  go(sound.id);
  for (const id of inside) {
    assert.ok(layout.away(id));
    assert.equal(layout.ring(id)!.light, 1);
    assert.equal(layout.cover(id), id);
  }
});

Deno.test("spreading things apart never takes a sound away from what it keeps", () => {
  const { layout, song, settle } = settled();
  const beside = () =>
    [...keepers(song)].map(([id, keeper]) => {
      const a = layout.ring(id)!, b = layout.ring(keeper)!;
      return Math.hypot(a.x - b.x, a.y - b.y);
    });
  const before = beside();
  layout.spread(2.5, layout.centre);
  settle();
  beside().forEach((far, i) => assert.ok(close(far, before[i]!)));
});

Deno.test("however long a song gets, you can step back far enough to see all of it", () => {
  const small = firstLight(), [section] = small.things.filter((thing) => thing.kind === "section");
  const many = Array.from({ length: limits.visits }, (_, i) => ({ ...section!, id: thingId(`long${i}`) }));
  const song = {
    ...small,
    things: [...small.things, ...many],
    visits: many.map(({ id }) => ({ id: visitId(`to ${id}`), section: id, changes: {} })),
  };
  const { layout, settle } = settled(song);
  const inside = () =>
    many.every(({ id }) => {
      const { x, y, r } = layout.ring(id)!;
      return x > r && x < 800 - r && y > r && y < 600 - r;
    });
  assert.ok(inside(), "the whole sky has room for it");
  layout.zoom(8, layout.centre);
  settle();
  assert.ok(!inside());
  for (let i = 0; i < 80; i++) layout.zoom(0.9, layout.centre);
  settle();
  assert.ok(inside(), "and you can get back to it by hand");
});

Deno.test("everything still has a size and a place in a window too short or narrow for it", () => {
  const sizes = [[1280, 265], [1280, 180], [1280, 60], [1280, 1], [320, 500], [90, 200], [1, 1]] as const;
  for (
    const [width, height, lined] of sizes.flatMap((size) => [[...size, false], [...size, true]] as const)
  ) {
    const { layout, go, song } = settled(firstLight(), {
      width,
      height,
      top: 64,
      bottom: 112,
      under: 112,
      side: lined ? 90 : 0,
      lined,
    });
    for (const at of [null, ...song.things.map(({ id }) => id)]) {
      go(at);
      assert.ok(
        layout.view.zoom > 0 && layout.view.zoom < Infinity,
        `${width} by ${height}: ${layout.view.zoom}`,
      );
      for (const { id } of song.things) {
        const ring = layout.ring(id)!;
        assert.ok(
          ring.r > 0 && Number.isFinite(ring.x + ring.y + ring.r),
          `${width} by ${height}: ${ring.r}`,
        );
      }
    }
  }
});

Deno.test("on a phone, what's wired to a ring keeps clear of it, of the core and of each other", () => {
  for (const [name, window] of Object.entries(phones)) {
    const { layout, song, go } = settled(firstLight(), window);
    for (const at of song.things) {
      go(at.id);
      const ring = layout.ring(at.id)!, core = { id: CORE, ...layout.ring(CORE)! };
      const near = neighbours(song, at.id).map((id) => ({ id, ...layout.ring(id)! }));
      const where = `${name}, ${near.length} round ${at.name}`;
      for (const [i, one] of near.entries()) {
        const from = Math.hypot(one.x - ring.x, one.y - ring.y) - ring.r - one.r;
        assert.ok(from >= 0, `${where}: one covers ${-from} of it`);
        assert.ok(one.r > 11.9, `${where}: one is only ${one.r}`);
        assert.ok(one.x - one.r >= 0 && one.x + one.r <= window.width, `${where}: one is off the side`);
        assert.ok(one.y - one.r >= window.top, `${where}: one is off the top`);
        assert.ok(one.y + one.r <= window.height - window.bottom, `${where}: one is off the bottom`);
        for (const other of [core, ...near.slice(i + 1)]) {
          const apart = Math.hypot(one.x - other.x, one.y - other.y) - one.r - other.r;
          assert.ok(apart >= 0, `${where}: two of them overlap by ${-apart}`);
        }
      }
    }
  }
});

Deno.test("how close you like to be to a ring is still how you see the next one, and comes back", () => {
  const { layout, song, go, settle } = settled(), [one, two] = song.things;
  go(one!.id);
  const usual = layout.ring(one!.id)!.r;
  layout.zoom(1.3, layout.centre);
  settle();
  const again = settled(song);
  again.layout.closeness = layout.closeness;
  again.go(two!.id);
  assert.ok(Math.abs(again.layout.ring(two!.id)!.r - 1.3 * usual) < 1);
  go(two!.id);
  assert.ok(Math.abs(layout.ring(two!.id)!.r - 1.3 * usual) < 1);
});

Deno.test("on a phone, a ring takes the room there is, shows all it has, and the core leaves it alone", () => {
  for (const [name, window] of Object.entries(phones)) {
    const { layout, song, go } = settled(firstLight(), window);
    const across = window.width - 2 * window.side, down = window.height - window.top - window.bottom;
    for (const { id } of song.things) {
      go(id);
      const ring = layout.ring(id)!, core = layout.ring(CORE)!;
      assert.ok(2 * ring.r > 0.78 * Math.min(across, down), `${name}: it's only ${ring.r}`);
      assert.ok(2 * ring.r < Math.min(across, down), `${name}: it's ${ring.r}, and doesn't fit`);
      assert.equal(layout.detail(ring.r), 1, name);
      assert.ok(
        Math.hypot(core.x - ring.x, core.y - ring.y) > core.r + ring.r,
        `${name}: the core covers it`,
      );
    }
  }
});

Deno.test("on a phone, the whole sky is in the middle of the room there is when you aren't at a ring", () => {
  // It's wider than it's tall here, so how big it can be is up to the height.
  const window = { ...phones.upright, height: 420, under: 60 }, { layout } = settled(firstLight(), window);
  const { middle, scale, of } = layout.orbits!, r = of.rim! * scale;
  const room = { x: window.width / 2, y: (window.top + window.height - window.under) / 2 };
  assert.ok(Math.hypot(middle.x - room.x, middle.y - room.y) < 1);
  assert.ok(middle.y - r >= window.top && middle.y + r <= window.height - window.under);
  const down = window.height - window.top - window.under;
  assert.ok(2 * r > 0.6 * down, `it's ${2 * r} high, in ${down}`);
});

Deno.test("on a phone, the whole sky is as big as fits, and nothing in it is behind what's in the corners", () => {
  for (const [name, window] of Object.entries(phones)) {
    const { under } = window, { layout, song } = settled(firstLight(), window);
    const { scale, of } = layout.orbits!, size = 2 * of.rim! * scale;
    const room = Math.min(window.width, window.height - window.top - under);
    assert.ok(size > 0.75 * room, `${name}: it's ${size} in ${room}`);
    if (!window.side) continue;
    // The page says what you can do in a corner this big.
    const left = window.width - 212, top = window.height - 126;
    for (const { id, name: thing } of song.things) {
      const { x, y, r, light } = layout.ring(id)!;
      assert.ok(light < 0.1 || x + r < left || y + r < top, `${name}: ${thing} is behind the words`);
    }
  }
});

Deno.test("on a phone, there's more room for the sky when you aren't at a ring", () => {
  for (const window of [phones.upright, phones.sideways]) {
    const { layout, song, go } = settled(firstLight(), window);
    const { top, bottom, under, side, width, height } = window;
    assert.deepEqual(layout.room, { left: 0, right: width, top, bottom: height - under });
    go(song.things[0]!.id);
    assert.deepEqual(layout.room, { left: side, right: width - side, top, bottom: height - bottom });
  }
});

Deno.test("on a phone, spreading things out moves what's in the corners too, and fitting puts it back", () => {
  const song = firstLight(), { id } = song.things.find((each) => each.kind === "section")!;
  const layout = new Layout({ matches: true });
  layout.resize(phones.upright);
  const settle = () => {
    while (!layout.advance(song, null, 1));
  };
  settle();
  layout.go(id);
  settle();
  const part = neighbours(song, id)[0]!, { x, y } = layout.ring(id)!;
  const out = () => Math.hypot(layout.ring(part)!.x - x, layout.ring(part)!.y - y);
  const before = out();
  layout.spread(2, { x, y });
  settle();
  assert.ok(out() > before * 1.2);
  layout.fit();
  settle();
  assert.ok(close(out(), before));
});

Deno.test("in the corners of a small window, seats keep their order, and are as big as leaves room for names", () => {
  const ids = Array.from({ length: 8 }, (_, i) => thingId(`${i}`));
  const seated = new Map(ids.map((id, i) => [id, { angle: (i + 0.5) / 8 * TAU, room: Infinity }]));
  for (
    const [across, down, size] of [[195, 165, 26], [195, 240, 40], [165, 187, 23], [187, 140, 25]] as const
  ) {
    const around = { r: Math.min(138, across - 30, down - 20), far: 90, across, down, taken: null };
    const placed = corners(seated, () => 40, around), all = ids.map((id) => placed.get(id)!);
    const where = `${across} by ${down}`, turns = all.map(({ x, y }) => (Math.atan2(x, -y) + TAU) % TAU);
    assert.deepEqual(turns, turns.toSorted((a, b) => a - b), where);
    for (const [i, one] of all.entries()) {
      assert.ok(one.r >= size, `${where}: one is ${one.r}`);
      const next = all[i % 2 ? i - 1 : i + 1]!;
      const between = Math.hypot(one.x - next.x, one.y - next.y) - one.r - next.r;
      assert.ok(between >= 20 - 1e-6, `${where}: only ${between} between two`);
    }
  }
});

Deno.test("a corner with less room gets fewer, and never more than it holds", () => {
  const near = (count: number) =>
    Array.from({ length: count }, (_, i) => ({ id: thingId(`${i}`), angle: (i + 0.5) / count * TAU }));
  const counted = (count: number, holds: readonly number[]) => {
    const counts = [0, 0, 0, 0];
    for (const { angle } of seats(near(count), 200, holds).values()) {
      counts[Math.floor((angle / TAU + 1) % 1 * 4)]!++;
    }
    return counts;
  };
  for (const holds of [[3, 3, 3, 1], [4, 4, 4, 2], [5, 2, 5, 2], [3, 3, 3, 0]]) {
    for (let count = 1; count <= holds.reduce((sum, each) => sum + each); count++) {
      counted(count, holds).forEach((each, i) => assert.ok(each <= holds[i]!, `${count} in ${holds}`));
    }
  }
  assert.deepEqual(counted(8, [6, 6, 6, 2]), [3, 2, 2, 1]);
});

Deno.test("with room beside the ring, or nothing waiting there, the top left corner is as good as the others", () => {
  const song = firstLight(), { layout, go } = settled(song, phones.sideways);
  const round = song.things.find(({ id }) => {
    go(id);
    const ring = layout.ring(id)!, near = neighbours(song, id).map((each) => layout.ring(each)!);
    const corner = (each: { x: number; y: number }) => Number(each.x > ring.x) + 2 * Number(each.y > ring.y);
    return near.length === 4 && new Set(near.map(corner)).size === 4;
  })!;
  go(round.id);
  const ring = layout.ring(round.id)!;
  const tops = neighbours(song, round.id).map((each) => layout.ring(each)!).filter(({ y }) => y < ring.y);
  const [one, two] = tops.map(({ x, y, r }) => ({ x: Math.abs(x - ring.x) + r, y: y - r }));
  assert.ok(Math.abs(one!.x - two!.x) < 1 && Math.abs(one!.y - two!.y) < 1, JSON.stringify(tops));
});

Deno.test("whatever was kept about how close you like to be, a ring is there when you go to it", () => {
  for (const kept of [-5, 0, 0.01, 1000, Infinity]) {
    const { layout, song, go } = settled();
    layout.closeness = kept;
    go(song.things[0]!.id);
    assert.ok(layout.arrived, `${kept}`);
    assert.ok(layout.ring(song.things[0]!.id)!.r < 9 * layout.reach, `${kept}`);
  }
});
