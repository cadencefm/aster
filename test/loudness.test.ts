import assert from "node:assert/strict";
import { Loudness } from "../web/sky/loudness.ts";
import type { Heard } from "../web/sound/messages.ts";
import { thingId } from "./ids.ts";

const quiet: Heard = { main: { left: 0, right: 0 }, strips: new Map(), presses: new Map() };
const loud: Heard = {
  main: { left: 0.5, right: 1.2 },
  strips: new Map([[thingId("a"), { left: 0.5, right: 0.25 }]]),
  presses: new Map([[thingId("c"), { loud: 0.5, held: 6 }]]),
};

Deno.test("a light jumps to how loud something is and falls away from there until it's dark", () => {
  const loudness = new Loudness();
  loudness.hear(loud, 1 / 60);
  assert.deepEqual(loudness.strips.get(thingId("a")), { left: 0.5, right: 0.25 });
  assert.deepEqual(loudness.main, { left: 0.5, right: 1.2 });
  let before = 1.2;
  for (let frame = 0; loudness.moving; frame++) {
    assert.ok(frame < 200, "it's dark within a few seconds");
    loudness.hear(quiet, 1 / 60);
    assert.ok(loudness.main.right < before);
    before = loudness.main.right;
  }
  assert.deepEqual([loudness.strips.size, loudness.presses.size], [0, 0]);
});

Deno.test("it falls as fast however often it's drawn", () => {
  const [often, seldom] = [120, 30].map((rate) => {
    const loudness = new Loudness();
    loudness.hear(loud, 1 / rate);
    for (let frame = 0; frame < rate / 2; frame++) loudness.hear(quiet, 1 / rate);
    return loudness.main.left;
  });
  assert.ok(often! > 0 && Math.abs(often! - seldom!) < 1e-9);
});

Deno.test("too loud stays lit until you've seen it", () => {
  const loudness = new Loudness();
  loudness.hear({ ...loud, main: { left: 1, right: 0 } }, 1 / 60);
  assert.equal(loudness.over, false, "as loud as a speaker goes, and no louder");
  loudness.hear(loud, 1 / 60);
  for (let i = 0; i < 600; i++) loudness.hear(quiet, 1 / 60);
  assert.equal(loudness.over, true);
});

Deno.test("the main remembers each place as loud as it was, until the song comes by again", () => {
  const loudness = new Loudness(),
    at = (turn: number) => loudness.round[Math.round(turn * loudness.round.length)];
  loudness.mark(0.25, 64, loud.main);
  loudness.mark(0.255, 64, quiet.main);
  assert.ok(Math.abs(at(0.25)! - 1.2) < 1e-6);
  loudness.mark(0.5, 64, loud.main);
  assert.equal(at(0.4), 0, "jumping ahead says nothing about what's between");
  loudness.mark(0.25, 64, quiet.main);
  assert.equal(at(0.25), 0);
  assert.ok(at(0.5)! > 1);
  loudness.mark(0.1, 32, quiet.main);
  assert.equal(at(0.5), 0, "a song of another length has other places");
});
