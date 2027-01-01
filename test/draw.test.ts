import assert from "node:assert/strict";
import type { Draft } from "../web/desk/book.ts";
import { loudness } from "../web/sky/amounts.ts";
import { compass } from "../web/sky/compass.ts";
import { controls } from "../web/sky/controls.ts";
import { Painter } from "../web/sky/draw.ts";
import type { Way } from "../web/sky/fan.ts";
import { Layout, type Stage } from "../web/sky/layout.ts";
import { blank, type Moment, nowhere } from "../web/sky/look.ts";
import { HUB, type Ring } from "../web/sky/ring.ts";
import { addPhrase, andThenEmpty, emptySong } from "../web/song/edit.ts";
import { addReturn, characters } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { sendTo, strips } from "../web/song/mixing.ts";
import { CORE, get, type Id, limits, sections, type Song, type Where } from "../web/song/model.ts";
import { changeSettings } from "../web/song/settings.ts";
import { Sheet } from "./canvas.ts";
import { TestDesk } from "./desk.ts";
import { computers, phones } from "./windows.ts";

const song = firstLight();
const quiet: Moment = {
  ...{ playing: false, turn: 0, spot: undefined, parts: null, heads: nowhere, struck: nowhere, triggers: [] },
  ...{ sounding: new Map(), main: 0, round: new Float32Array(64) },
  ...{ lifts: new Map(), loud: new Map(), presses: new Map() },
};

/** A song in a window, at one of its rings or the whole sky. */
function looking(at: Where | null, { width, height, ...more }: Stage = computers.usual, shown = song) {
  const layout = new Layout({ matches: true }),
    look = blank(),
    sheet = new Sheet(),
    painter = new Painter(sheet.element);
  layout.resize({ width, height, ...more });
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
    const phone = looking(id, phones.tall);
    phone.draw();
    assert.ok(phone.sheet.says(name), `${name} on a phone`);
  }
});

/** What the wires say. */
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

Deno.test("a smaller window on a computer says everything about a ring's wires that a big one does", () => {
  const said = (id: Id, window: Stage) => {
    const { sheet, layout, draw } = looking(id, window), near = layout.ring(id)!;
    draw();
    return sheet.words.filter(({ text, light, x, y }) =>
      wires.includes(text) && light > 0.9 && Math.hypot(x - near.x, y - near.y) > near.r / 2
    ).map(({ text }) => text);
  };
  for (const { id, name } of song.things) {
    for (const window of Object.values(computers)) {
      const left = said(id, window);
      for (const word of said(id, computers.huge)) {
        const at = left.indexOf(word);
        assert.ok(at >= 0, `"${word}" is missing at ${name}, ${window.width} wide`);
        left.splice(at, 1);
      }
    }
  }
});

Deno.test("on a phone, a name beside the ring you're at keeps off the other rings, and the wires say nothing", () => {
  let names = 0, short = 0;
  for (const window of Object.values(phones)) {
    for (const { id, name: here } of song.things) {
      const { sheet, layout, draw } = looking(id, window), { width } = window;
      draw();
      const near = layout.ring(id)!,
        rings = song.things.map((each) => ({ ...each, ring: layout.ring(each.id)! }))
          .filter(({ ring }) => ring.light > 0.5 && ring.r > 10);
      const beside: { text: string; x: number; y: number; wide: number }[] = [];
      for (const { text, x, y, wide, light } of sheet.words) {
        const shown = text.replace(/…$/, "");
        const named = rings.some((each) =>
          each.id !== id && (each.name === text || text !== shown && each.name.startsWith(shown))
        );
        // What's in the ring, or on its rim, is about the ring itself.
        const inside = Math.hypot(x - near.x, y - near.y) < near.r * 1.03;
        if (light < 0.2 || inside) continue;
        assert.ok(!wires.includes(text), `"${text}" at ${here}, ${width} wide`);
        if (!named) continue;
        assert.ok(
          text === shown || shown.length > 2,
          `${text}, at ${here}, ${width} wide, is too little to read`,
        );
        assert.ok(light > 0.9, `${text}, at ${here}, ${width} wide, is too faint to read`);
        names++;
        if (text !== shown) short++;
        const { left, right } = layout.room, of = rings.find(({ name }) => name.startsWith(shown))!.ring;
        if (of.x > left && of.x < right) {
          assert.ok(
            x - wide / 2 > left && x + wide / 2 < right,
            `${text}, at ${here}, ${width} wide, is behind the buttons`,
          );
        }
        for (const other of beside) {
          const over = Math.abs(other.x - x) < (other.wide + wide) / 2 && Math.abs(other.y - y) < 12;
          assert.ok(!over, `${text} is on ${other.text}, at ${here}, ${width} wide`);
        }
        beside.push({ text, x, y, wide });
        assert.ok(
          rings.every(({ ring }) => apartFrom(ring, x, y, wide)),
          `${text}, at ${here}, ${width} wide`,
        );
      }
    }
  }
  assert.ok(names > 20 && short > 0, `${names} names, ${short} of them short`);
});

Deno.test("what's written inside a ring never goes over anything else that is, however much there is", () => {
  let full = song;
  const strip = full.things.find((each) => each.kind === "strip" && each.hears.length)!.id;
  const inside = (id: Id, window: Stage, shown: Song) => {
    const { sheet, layout, draw } = looking(id, window, shown), { x, y, r } = layout.ring(id)!;
    draw();
    return sheet.words.filter((each) => each.light > 0.5 && Math.hypot(each.x - x, each.y - y) < r * 1.05);
  };
  const before = get(song, strip, "strip").sends.length;
  while (get(full, strip, "strip").sends.length < limits.sends) {
    const made = addReturn(full, characters.room[0]!);
    full = sendTo(made.song, strip, made.id, 0.5);
  }
  for (const [name, window] of [...Object.entries(phones), ...Object.entries(computers)]) {
    for (const [sends, shown] of [[before, song], [limits.sends, full]] as const) {
      const words = inside(strip, window, shown), names = words.map(({ text }) => text);
      assert.ok(names.includes("Level"), name);
      if (sends === before) {
        for (const { to } of get(song, strip, "strip").sends) {
          assert.ok(names.includes(get(song, to).name), name);
        }
      }
      for (const [i, one] of words.entries()) {
        for (const other of words.slice(i + 1)) {
          const over = Math.abs(one.x - other.x) < (one.wide + other.wide) / 2 &&
            Math.abs(one.y - other.y) < 11;
          assert.ok(!over, `${one.text} is on ${other.text}, with ${sends} sends in a ${name} window`);
        }
      }
    }
  }
});

Deno.test("what it says in the middle of a ring is all there, on two lines when one is too long", () => {
  const empty = addPhrase(emptySong()), lines = new Set<number>();
  for (const name of ["small", "usual", "huge"] as const) {
    const { sheet, layout, draw } = looking(empty.id, computers[name], empty.song);
    draw();
    const { x, y, r } = layout.ring(empty.id)!;
    const words = sheet.words.filter((each) =>
      each.light > 0.5 && Math.hypot(each.x - x, each.y - y) < r * HUB
    );
    assert.equal(words.map(({ text }) => text).join(" "), "Melody press to add a note", name);
    for (const each of words) {
      assert.ok(
        Math.hypot(each.wide / 2, each.y - y) < r * HUB,
        `${each.text} goes past the middle, ${name}`,
      );
    }
    lines.add(words.length - 1);
  }
  assert.deepEqual([...lines].sort(), [1, 2]);
});

Deno.test("a sound's wave is under its name, and only where there's room for both", () => {
  const sound = song.things.find((each) => each.kind === "sound")!.id, seen = new Set<boolean>();
  for (const [name, window] of [...Object.entries(phones), ...Object.entries(computers)]) {
    const { sheet, layout, draw } = looking(sound, window), { x, y, r } = layout.ring(sound)!;
    draw();
    const within = (at: { x: number; y: number }) => Math.hypot(at.x - x, at.y - y) < r * HUB - 2;
    const wave = sheet.lines.filter(within),
      words = sheet.words.filter((each) => each.light > 0.5 && within(each));
    assert.ok(words.length > 1, name);
    for (const { text, y } of words) {
      assert.ok(wave.every((at) => Math.abs(at.y - y) > 5), `a line goes through ${text}, ${name}`);
    }
    seen.add(wave.length > 0);
  }
  assert.equal(seen.size, 2, "some have room and some don't");
});

Deno.test("in the whole sky, other names make way for the one you're pointing at", () => {
  for (const window of [phones.upright, computers.usual]) {
    const { sheet, look, layout, draw } = looking(null, window);
    for (const { id, name } of song.things) {
      const ring = layout.ring(id);
      if (!ring || ring.light < 0.9 || ring.r > 30) continue;
      look.hover = id;
      sheet.asked = [];
      draw();
      const words = sheet.words.filter(({ light }) => light > 0.5),
        own = words.filter(({ text }) => text === name)
          .sort((a, b) => Math.hypot(a.x - ring.x, a.y - ring.y) - Math.hypot(b.x - ring.x, b.y - ring.y))[0];
      assert.ok(own, `${name} isn't there`);
      for (const other of words) {
        const over = Math.abs(own.x - other.x) < (own.wide + other.wide) / 2 &&
          Math.abs(own.y - other.y) < 11;
        assert.ok(other === own || !over, `${other.text} is on ${name}`);
      }
    }
  }
});

Deno.test("whatever you point at says its name, even where there's no room for the others'", () => {
  let full = song;
  const strip = full.things.find((each) => each.kind === "strip" && each.hears.length)!.id;
  while (get(full, strip, "strip").sends.length < limits.sends) {
    const made = addReturn(full, characters.room[0]!);
    full = sendTo(made.song, strip, made.id, 0.5);
  }
  const { sheet, look, layout, draw } = looking(strip, phones.upright, full);
  let hidden = 0;
  for (const { to } of get(full, strip, "strip").sends) {
    const { x, y, r } = layout.ring(to)!, middle = layout.ring(strip)!;
    const said = () => {
      sheet.asked = [];
      draw();
      return sheet.words.some((each) =>
        each.light > 0.5 && Math.abs(each.x - x) < 60 && Math.abs(Math.abs(each.y - y) - r - 14) < 2 &&
        Math.hypot(each.x - middle.x, each.y - middle.y) > middle.r &&
        get(full, to).name.startsWith(each.text[0]!)
      );
    };
    look.hover = null;
    if (!said()) hidden++;
    look.hover = to;
    assert.ok(said(), to);
  }
  assert.ok(hidden > 0, "some have no room");
});

Deno.test("the whole sky is rings and names you can tell apart, in a window of any size", () => {
  // With more sections, there's one on every side of the core.
  let longer = song;
  for (let i = 0; i < 4; i++) longer = andThenEmpty(longer, sections(longer).at(-1)!.id).song;
  for (const window of [phones.upright, phones.sideways, computers.small, computers.large]) {
    for (const shown of [song, longer]) {
      const { sheet, layout, draw } = looking(null, window, shown);
      const where = `${window.width} wide, ${sections(shown).length} sections`;
      draw();
      const open = shown.things.filter(({ id }) => layout.keeper(id) === undefined);
      const rings = open.map(({ id }) => layout.ring(id)!), known = ["Core", ...open.map(({ name }) => name)];
      const names = sheet.words.filter(({ text, light }) => light > 0.5 && known.includes(text));
      if (shown === song) {
        assert.ok(names.some(({ text }) => text === "Core"), `no name for the core, ${where}`);
      }
      for (const [i, { text, x, y, wide }] of names.entries()) {
        assert.ok(rings.every((ring) => apartFrom(ring, x, y, wide)), `${text} is on a ring, ${where}`);
        for (const other of names.slice(i + 1)) {
          const over = Math.abs(other.x - x) < (other.wide + wide) / 2 && Math.abs(other.y - y) < 12;
          assert.ok(!over, `${text} is on ${other.text}, ${where}`);
        }
      }
      // A wire ends in a dot on a ring's edge. Rings still look round, however small they are.
      let dots = 0;
      for (const { x, y, r } of sheet.circles) {
        const ring = rings.find((ring) => Math.abs(Math.hypot(x - ring.x, y - ring.y) - ring.r) < 0.01);
        if (!ring) continue;
        dots++;
        assert.ok(r < ring.r / 2, `a dot of ${r} on a ring of ${ring.r}, ${where}`);
      }
      assert.ok(dots > 20, `only ${dots} dots, ${where}`);
    }
  }
});

Deno.test("on a phone, the names that go round the core keep off the sections beside it", () => {
  for (const window of Object.values(phones)) {
    const { sheet, layout, draw } = looking(CORE, window), { width } = window;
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
    const { look, sheet, draw } = looking(id, computers.usual, turned), [dial] = controls(turned, look);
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
  for (
    const [width, height] of [[1280, 800], [1280, 290], [1280, 265], [1280, 120], [90, 200], [1, 1]] as const
  ) {
    for (const at of [null, ...song.things.map(({ id }) => id)]) {
      const { layout, look, settle, draw } = looking(at, { ...computers.usual, width, height });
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
