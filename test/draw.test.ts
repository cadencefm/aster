import assert from "node:assert/strict";
import type { Draft } from "../web/book.ts";
import type { Desk } from "../web/desk.ts";
import { compass } from "../web/sky/compass.ts";
import { Painter } from "../web/sky/draw.ts";
import type { Way } from "../web/sky/fan.ts";
import { Layout } from "../web/sky/layout.ts";
import { blank, type Moment, nowhere } from "../web/sky/look.ts";
import { firstLight } from "../web/song/example.ts";
import type { Id } from "../web/song/model.ts";
import { Sheet } from "./canvas.ts";

const song = firstLight();
const quiet: Moment = {
  ...{ playing: false, turn: 0, spot: undefined, parts: null, heads: nowhere, struck: nowhere, triggers: [] },
  ...{ sounding: new Map(), main: 0, round: new Float32Array(64) },
  ...{ lifts: new Map(), loud: new Map(), presses: new Map() },
};

/** The small song in a window, at one of its rings or the whole sky. */
function looking(at: Id | null, width = 1280, height = 800) {
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
  const layout = new Layout(), look = blank(), sheet = new Sheet(), painter = new Painter(sheet.element);
  layout.resize({ width, height, top: 64, bottom: 112 });
  painter.resize(width, height, 1);
  const settle = () => {
    while (!layout.advance(song, look.carried, 1));
  };
  settle();
  layout.go(look.near = at);
  settle();
  const draw = (by = painter, moment = quiet) => by.draw({ song, look, layout, moment });
  return { layout, look, sheet, painter, settle, draw };
}

Deno.test("a ring's name is there while you carry it, and until it's big enough to say it inside", () => {
  for (const { id, name } of song.things.filter(({ kind }) => kind === "phrase" || kind === "section")) {
    const { look, sheet, settle, draw } = looking(null);
    look.carried = { id, at: { x: 1100, y: 600 } };
    settle();
    draw();
    assert.ok(sheet.says(name), `${name} in your hand`);
    // On a phone a ring is never quite that big.
    const phone = looking(id, 390, 844);
    phone.draw();
    assert.ok(phone.sheet.says(name), `${name} on a phone`);
  }
});

Deno.test("a picture that fails part of the way through leaves nothing behind for the next one", () => {
  const clean = looking(null);
  clean.draw();
  const whole = clean.sheet.asked;
  for (const share of [0.1, 0.3, 0.5, 0.7, 0.9]) {
    const { sheet, draw } = looking(null);
    sheet.patience = Math.round(whole.length * share);
    assert.throws(() => draw(), /spoilt/);
    sheet.patience = Infinity;
    sheet.asked = [];
    draw();
    assert.ok(sheet.asked.join("\n") === whole.join("\n"), `after failing ${share} of the way through`);
  }
});

Deno.test("everything can be drawn in a window of any size, with any choices open beside it", () => {
  const still = { show: () => true, keep: () => true, drop: () => {} };
  const draft: Draft = { from: song, song, open: true, ...still };
  for (const [width, height] of [[1280, 800], [1280, 290], [1280, 265], [1280, 120], [90, 200], [1, 1]]) {
    for (const at of [null, ...song.things.map(({ id }) => id)]) {
      const { layout, look, settle, draw } = looking(at, width, height);
      draw();
      const desk = { book: { song }, look, layout, player: { playing: false }, came: null };
      for (const [way, point] of Object.entries(compass(desk as unknown as Desk))) {
        if (!("choices" in point)) continue;
        let choices;
        try {
          choices = point.choices();
        } catch {
          // There's nothing to choose from here, and it says so instead.
          continue;
        }
        look.offer = { way: way as Way, asks: point.asks, choices, draft, aim: null };
        layout.open(way as Way, choices.length);
        settle();
        for (const { x, y, r } of layout.choices) {
          assert.ok(r > 0 && Number.isFinite(x + y), `${width} by ${height}: ${r}`);
        }
        draw();
        layout.fold();
        look.offer = null;
      }
    }
  }
});

Deno.test("a sound shows each note going through it, whether or not the song is playing", () => {
  const [one, other] = song.things.filter(({ kind }) => kind === "sound").map(({ id }) => id);
  const { sheet, draw } = looking(one!);
  const drawn = (...sounds: Id[]) => {
    sheet.asked = [];
    draw(undefined, {
      ...quiet,
      sounding: new Map(sounds.map((sound) => [sound, [{ sound, age: 0.1, held: 0.3 }]])),
    });
    return sheet.asked.join("\n");
  };
  assert.notEqual(drawn(one!), drawn());
  assert.equal(drawn(other!), drawn());
});
