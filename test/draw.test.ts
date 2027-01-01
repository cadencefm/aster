import assert from "node:assert/strict";
import type { Draft } from "../web/desk/book.ts";
import { loudness } from "../web/sky/amounts.ts";
import { compass } from "../web/sky/compass.ts";
import { controls } from "../web/sky/controls.ts";
import { Painter } from "../web/sky/draw.ts";
import type { Way } from "../web/sky/fan.ts";
import { Layout, type Stage } from "../web/sky/layout.ts";
import { blank, type Moment, nowhere } from "../web/sky/look.ts";
import type { Ring } from "../web/sky/ring.ts";
import { firstLight } from "../web/song/example.ts";
import { strips } from "../web/song/mixing.ts";
import { CORE, type Id, type Where } from "../web/song/model.ts";
import { changeSettings } from "../web/song/settings.ts";
import { Sheet } from "./canvas.ts";
import { TestDesk } from "./desk.ts";

const song = firstLight();
const quiet: Moment = {
  ...{ playing: false, turn: 0, spot: undefined, parts: null, heads: nowhere, struck: nowhere, triggers: [] },
  ...{ sounding: new Map(), main: 0, round: new Float32Array(64) },
  ...{ lifts: new Map(), loud: new Map(), presses: new Map() },
};

/** What the page leaves for the sky on a phone, held either way. */
const upright = { top: 96, bottom: 238, under: 84, lined: true };
const sideways = { top: 54, bottom: 14, under: 14, side: 210, lined: true };

/** A song in a window, at one of its rings or the whole sky. */
function looking(at: Where | null, width = 1280, height = 800, shown = song, more: Partial<Stage> = {}) {
  const layout = new Layout({ matches: true }),
    look = blank(),
    sheet = new Sheet(),
    painter = new Painter(sheet.element);
  layout.resize({ width, height, top: 64, bottom: 112, under: 112, side: 0, lined: false, ...more });
  painter.resize(width, height, 1);
  const settle = () => {
    while (!layout.advance(shown, look.carried, 1));
  };
  settle();
  layout.go(look.near = at);
  settle();
  const draw = (by = painter, moment = quiet) => by.draw({ song: shown, look, layout, moment });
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

Deno.test("on a phone, nothing beside the ring you're at has its words over another ring", () => {
  const wires = [
    "the tune",
    "the chords",
    "heard as",
    "how hard",
    "how loud",
    "opens it",
    "shakes it",
    "bends it",
  ];
  let names = 0, short = 0;
  for (
    const [width, height, more] of [[390, 664, upright], [375, 548, upright], [320, 568, upright], [
      750,
      340,
      sideways,
    ]] as const
  ) {
    for (const { id, name: here } of song.things) {
      const { sheet, layout, draw } = looking(id, width, height, song, more);
      draw();
      const near = layout.ring(id)!,
        rings = song.things.map((each) => ({ ...each, ring: layout.ring(each.id)! }))
          .filter(({ ring }) => ring.light > 0.5 && ring.r > 10);
      for (const { text, x, y, wide, light } of sheet.words) {
        const shown = text.replace(/…$/, ""), wire = wires.includes(text);
        const named = rings.some((each) =>
          each.id !== id && (each.name === text || text !== shown && each.name.startsWith(shown))
        );
        // What's in the ring, or on its rim, is about the ring itself.
        const inside = Math.hypot(x - near.x, y - near.y) < near.r * 1.03;
        if (!wire && !named || light < 0.1 || inside) continue;
        assert.ok(
          text === shown || shown.length > 2,
          `${text}, at ${here}, ${width} wide, is too little to read`,
        );
        if (named) names++;
        if (text !== shown) short++;
        assert.ok(
          rings.every(({ ring }) => apartFrom(ring, x, y, wide)),
          `${text}, at ${here}, ${width} wide`,
        );
      }
    }
  }
  assert.ok(names > 20 && short > 0, `${names} names, ${short} of them short`);
});

Deno.test("the whole sky is rings and names you can tell apart, in a window of any size", () => {
  const sizes = [[390, 664, upright], [750, 340, sideways], [1024, 700, {}], [1440, 900, {}]] as const;
  for (const [width, height, more] of sizes) {
    const { sheet, layout, draw } = looking(null, width, height, song, more);
    draw();
    const shown = song.things.filter(({ id }) => layout.keeper(id) === undefined);
    const rings = shown.map(({ id }) => layout.ring(id)!),
      name = sheet.words.find(({ text }) => text === "Core");
    // There's room for the core's name on a big screen. On a phone it would be on a section.
    assert.equal(!!name, width >= 1024, `${width} wide`);
    for (const { text, x, y, wide, light } of sheet.words) {
      const named = text === "Core" || shown.some((each) => each.name === text);
      if (named && light > 0.1) {
        assert.ok(rings.every((ring) => apartFrom(ring, x, y, wide)), `${text}, ${width} wide`);
      }
    }
    // A wire ends in a dot on a ring's edge. Rings still look round, however small they are.
    let dots = 0;
    for (const dot of sheet.circles) {
      const ring = rings.find((ring) => Math.abs(Math.hypot(dot.x - ring.x, dot.y - ring.y) - ring.r) < 0.01);
      if (!ring) continue;
      dots++;
      assert.ok(dot.r < ring.r / 2, `a dot of ${dot.r} on a ring of ${ring.r}, ${width} wide`);
    }
    assert.ok(dots > 20, `only ${dots} dots`);
  }
});

Deno.test("on a phone, the names that go round the core keep off the sections beside it", () => {
  for (
    const [width, height, more] of [[390, 664, upright], [375, 548, upright], [750, 340, sideways]] as const
  ) {
    const { sheet, layout, draw } = looking(CORE, width, height, song, more);
    draw();
    const core = layout.ring(CORE)!,
      letters = sheet.words.filter(({ text, x, y }) => {
        const out = Math.hypot(x - core.x, y - core.y) - core.r;
        return text.length === 1 && out > 0 && out < 30;
      });
    assert.ok(letters.length >= "DawnDawnRise".length, `${letters.map(({ text }) => text)}`);
    for (const { id, name } of song.things.filter(({ kind }) => kind === "section")) {
      const ring = layout.ring(id)!;
      assert.ok(ring.r >= 20, `${name} is only ${ring.r}, ${width} wide`);
      for (const { text, x, y } of letters) {
        const between = Math.hypot(x - ring.x, y - ring.y) - ring.r;
        assert.ok(between >= 5, `${width} wide, ${text} is ${between} from ${name}`);
      }
    }
  }
});

/** Whether some words, with their middle here, don't touch a ring. */
function apartFrom(ring: Ring, x: number, y: number, wide: number): boolean {
  const across = Math.max(0, Math.abs(ring.x - x) - wide / 2), down = Math.max(0, Math.abs(ring.y - y) - 4);
  return Math.hypot(across, down) >= ring.r;
}

Deno.test("a strip's ring says how loud it is in the same words as its dial", () => {
  const { id } = strips(song)[0]!;
  for (const level of [0, 0.5, 0.7079, 1, 1.2, 4]) {
    const turned = changeSettings(song, id, "strip", { level, side: 0 });
    const { look, sheet, draw } = looking(id, 1280, 800, turned), [dial] = controls(turned, look);
    draw();
    assert.ok(sheet.says(dial!.show(dial!.value)), `${dial!.show(dial!.value)} at ${level}`);
  }
  assert.deepEqual([-60, -6, 0, 6.25].map(loudness), ["off", "−6 dB", "0 dB", "+6.3 dB"]);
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
      for (const [way, point] of Object.entries(compass(new TestDesk(song, { near: at })))) {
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
