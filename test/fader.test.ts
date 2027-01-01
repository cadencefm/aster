import assert from "node:assert/strict";
import { controls } from "../web/sky/controls.ts";
import { blank } from "../web/sky/look.ts";
import { fromDb, upFrom } from "../web/song/decibels.ts";
import { firstLight } from "../web/song/example.ts";
import { LOUDEST, QUIETEST } from "../web/song/fader.ts";
import { strips } from "../web/song/mixing.ts";

Deno.test("the bottom of every fader is off, and the top is as loud as it says", () => {
  const song = firstLight(), { id } = strips(song).find(({ sends }) => sends.length)!;
  const look = { ...blank(), near: id },
    faders = controls(song, look).filter(({ range }) => range[0] === QUIETEST);
  assert.ok(faders.length > 1, "a strip has one, and so does each place it sends to");
  for (const { name, of, set, show } of faders) {
    const now = (song: ReturnType<typeof set>) =>
      controls(song, look).find((each) => each.name === name && each.of === of)!;
    const [off, full] = [QUIETEST, LOUDEST].map((to) => set(song, to));
    assert.equal(now(off!).value, QUIETEST);
    assert.equal(show(now(full!).value), show(LOUDEST));
    const strip = strips(off!).find((each) => each.id === id)!;
    assert.equal(of === undefined ? strip.level : strip.sends.find(({ to }) => to === of)!.level, 0);
  }
});

Deno.test("a meter that goes further down shows more of what's quiet", () => {
  const half = fromDb(-20);
  assert.ok(Math.abs(upFrom(40, half) - 0.5) < 1e-9);
  assert.ok(Math.abs(upFrom(60, half) - 2 / 3) < 1e-9);
  assert.deepEqual([upFrom(20, half), upFrom(40, 0), upFrom(40, 1), upFrom(40, 2)], [0, 0, 1, 1]);
});
