import assert from "node:assert/strict";
import { type Moon, moons, said, turned } from "../web/sky/dials.ts";

const apart = (a: Moon, b: Moon) => a.side === b.side ? Math.hypot(a.x - b.x, a.y - b.y) : Infinity;

Deno.test("a few dials stay together, and more are shared between the corners", () => {
  assert.deepEqual(moons(0), []);
  assert.deepEqual(new Set(moons(3).map(({ side }) => side)), new Set(["left"]));
  const nine = moons(9);
  assert.equal(nine.filter(({ side }) => side === "left").length, 5);
  assert.equal(nine.filter(({ side }) => side === "right").length, 4);
});

Deno.test("however many dials there are, none covers another", () => {
  for (let count = 1; count <= 40; count++) {
    const all = moons(count);
    assert.equal(all.length, count);
    all.forEach((a, i) =>
      all.slice(i + 1).forEach((b) => assert(apart(a, b) > 76, `${count} dials: ${apart(a, b)} apart`))
    );
  }
});

Deno.test("nine dials leave the middle of a small window clear", () => {
  for (const { x, y } of moons(9)) assert(x < 300 && y < 300);
});

Deno.test("a dial goes three quarters of the way round and stops at its ends", () => {
  assert.equal(turned(-40, [-40, 12, 0.5]), 0);
  assert.equal(turned(12, [-40, 12, 0.5]), 270);
  assert.equal(turned(0, [-1, 1, 0.02]), 135);
  assert.equal(turned(99, [0, 1, 0.01]), 270);
});

Deno.test("a dial says its number first and what it counts underneath", () => {
  assert.deepEqual(said("−11.3 dB"), ["−11.3", "dB"]);
  assert.deepEqual(said("57% left"), ["57%", "left"]);
  assert.deepEqual(said("12:1"), ["12:1", ""]);
  assert.deepEqual(said("the same"), ["", "the same"]);
});
