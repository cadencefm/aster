import assert from "node:assert/strict";
import { Loudness } from "../web/sky/loudness.ts";
import type { Heard } from "../web/sound/messages.ts";
import { addEffect, characters } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { strips } from "../web/song/mixing.ts";
import { remove } from "../web/song/edit.ts";

const strip = strips(firstLight())[0]!.id;
const { song, id: compressor } = addEffect(firstLight(), [{ strip }], characters.compressor[0]!);
const quiet: Heard = { main: { left: 0, right: 0 }, strips: new Map(), presses: new Map() };
const loud: Heard = {
  main: { left: 0.5, right: 1.2 },
  strips: new Map([[strip, { left: 0.5, right: 0.25 }]]),
  presses: new Map([[compressor, { loud: 0.5, held: 6 }]]),
};

Deno.test("a light jumps to how loud something is and falls away from there until it's dark", () => {
  const loudness = new Loudness();
  loudness.hear(loud, 1 / 60, song);
  assert.deepEqual(loudness.strips.get(strip), { left: 0.5, right: 0.25 });
  assert.deepEqual(loudness.main, { left: 0.5, right: 1.2 });
  let before = 1.2;
  for (let frame = 0; loudness.moving; frame++) {
    assert.ok(frame < 200, "it's dark within a few seconds");
    loudness.hear(quiet, 1 / 60, song);
    assert.ok(loudness.main.right < before);
    before = loudness.main.right;
  }
  assert.deepEqual([loudness.strips.size, loudness.presses.size], [0, 0]);
});

Deno.test("it falls as fast however often it's drawn", () => {
  const [often, seldom] = [120, 30].map((rate) => {
    const loudness = new Loudness();
    loudness.hear(loud, 1 / rate, song);
    for (let frame = 0; frame < rate / 2; frame++) loudness.hear(quiet, 1 / rate, song);
    return loudness.main.left;
  });
  assert.ok(often! > 0 && Math.abs(often! - seldom!) < 1e-9);
});

Deno.test("nothing is left of a light once what it's for is gone, so something new starts dark", () => {
  const loudness = new Loudness();
  loudness.hear(loud, 1 / 60, song);
  // What you've just taken away can still be ringing out.
  loudness.hear(loud, 1 / 60, remove(song, compressor));
  loudness.hear(quiet, 1 / 60, song);
  assert.equal(loudness.presses.get(compressor), undefined);
  assert.ok(loudness.strips.get(strip)!.left > 0.4, "everything else goes on falling away");
  loudness.hear(loud, 1 / 60, { ...song, things: [] });
  loudness.hear(quiet, 1 / 60, song);
  assert.equal(loudness.strips.get(strip), undefined);
});

Deno.test("too loud stays lit until you've seen it", () => {
  const loudness = new Loudness();
  loudness.hear({ ...loud, main: { left: 1, right: 0 } }, 1 / 60, song);
  assert.equal(loudness.over, false, "as loud as a speaker goes, and no louder");
  loudness.hear(loud, 1 / 60, song);
  for (let i = 0; i < 600; i++) loudness.hear(quiet, 1 / 60, song);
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
