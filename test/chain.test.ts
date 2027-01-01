import assert from "node:assert/strict";
import { characters } from "../web/song/effects.ts";
import type { Effect } from "../web/song/model.ts";
import { type Around, BLOCK } from "../web/sound/block.ts";
import { Chain } from "../web/sound/chain.ts";
import { thingId } from "./ids.ts";

const rate = 48000;
const around: Around = { rate, step: rate / 8, lifts: new Map(), hear: () => null, press: () => {} };
/** Two settings of every kind of effect there is. */
const pairs = Object.values(characters).map(([first, last]) =>
  [first!, last!].map((like): Effect => ({ ...like, id: thingId("e") })) as [Effect, Effect]
);

const made = (effect: Effect) => {
  const chain = new Chain(2, rate);
  chain.through([effect], true);
  return chain;
};
/** What comes out for a sound that swells, or for silence. */
function run(chain: Chain, seconds: number, level = 0.6): Float32Array {
  const frames = Math.ceil(seconds * rate / BLOCK) * BLOCK, out = new Float32Array(frames);
  for (let at = 0; at < frames; at += BLOCK) {
    const sides = [0, 1].map((side) =>
      Float32Array.from({ length: BLOCK }, (_, i) => level * Math.sin((at + i) * (0.03 + side * 0.01)))
    );
    chain.run(sides, BLOCK, 0.2, around);
    out.set(sides[0]!, at);
  }
  return out;
}
const wait = (chain: Chain, seconds: number) => {
  for (let i = 0; i < seconds * rate / BLOCK; i++) chain.wait(BLOCK, around);
};
const apart = (a: Float32Array, b: Float32Array) =>
  a.reduce((most, value, i) => Math.max(most, Math.abs(value - b[i]!)), 0);

Deno.test("an effect that's been cleared is as good as new", () => {
  for (const [effect] of pairs) {
    const used = made(effect), fresh = made(effect);
    assert.ok(apart(run(used, 0.5), run(fresh, 0.5, 0)) > 0.01, effect.kind);
    used.clear();
    fresh.clear();
    assert.deepEqual(run(used, 0.5), run(made(effect), 0.5), effect.kind);
  }
});

Deno.test("an effect you change while nothing goes through it starts out the way you left it", () => {
  for (const [before, after] of pairs) {
    const changed = made(before);
    run(changed, 0.5);
    run(changed, changed.tail(around) / rate + 0.02, 0);
    wait(changed, 5);
    changed.through([after], true);
    const first = run(changed, 0.5);
    assert.ok(apart(first, run(made(after), 0.5)) < 1e-4, after.kind);
    assert.ok(apart(first, run(made(before), 0.5)) > 1e-3, "and that's something you can hear");
  }
});

Deno.test("an effect that was still coming in when the sound stopped is all there for the next", () => {
  for (const [effect] of pairs) {
    const chain = new Chain(2, rate);
    chain.through([effect], false);
    run(chain, 0.005);
    run(chain, chain.tail(around) / rate + 0.005, 0);
    wait(chain, 5);
    assert.ok(apart(run(chain, 0.5), run(made(effect), 0.5)) < 1e-4, effect.kind);
  }
});

Deno.test("an effect has let go of what went through it once it has rung out, whatever you set it to next", () => {
  for (const [effect] of pairs) {
    const chain = made(effect);
    run(chain, 3);
    run(chain, chain.tail(around) / rate + 0.02, 0);
    wait(chain, 0.1);
    for (const like of characters[effect.kind]) {
      chain.through([{ ...like, id: effect.id, ...(like.kind === "echo" ? { steps: 16 } : {}) }], true);
      const after = run(chain, 2.5, 0);
      assert.ok(after.every((value) => Math.abs(value) < 1e-5), `${like.name}: ${Math.max(...after)}`);
    }
  }
});

Deno.test("changing how an effect is set never clicks", () => {
  const steepest = (samples: Float32Array) =>
    samples.reduce((most, value, i) => i ? Math.max(most, Math.abs(value - samples[i - 1]!)) : 0, 0);
  for (const pair of pairs) {
    for (const [before, after] of [pair, pair.toReversed()] as const) {
      const chain = made(before!), steady = steepest(run(chain, 2));
      chain.through([after!], false);
      const changing = run(chain, 0.5, 0), still = made(before!);
      run(still, 2);
      // With nothing more going in, all there is to hear is what's ringing.
      const ringing = steepest(run(still, 0.5, 0).subarray(1));
      assert.ok(steepest(changing.subarray(1)) < 1.2 * Math.max(ringing, 0.01 * steady), `${before!.kind}`);
    }
  }
});
