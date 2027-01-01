import { Book } from "../web/desk/book.ts";
import type { Way } from "../web/sky/fan.ts";
import assert from "node:assert/strict";
import { Hands } from "../web/sky/hands.ts";
import { inside, spanAt } from "../web/sky/look.ts";
import { HUB, on, outOf, type Point, spanOf } from "../web/sky/ring.ts";
import { taking } from "../web/sky/taking.ts";
import {
  addChord,
  addChords,
  addPhrase,
  emptySong,
  follow,
  removeChord,
  removePart,
  removeVisit,
  resize,
} from "../web/song/edit.ts";
import { addEffect, characters } from "../web/song/effects.ts";
import { firstLight } from "../web/song/example.ts";
import { read } from "../web/song/file.ts";
import { CORE, get, type Id, limits, type Song, type Thing, type Where } from "../web/song/model.ts";
import { isRecord } from "../web/song/records.ts";
import { changeMove, changeSettings, type Turn, type Turnable } from "../web/song/settings.ts";
import { cycle, strikes } from "../web/song/strikes.ts";
import { addShape } from "../web/song/shaping.ts";
import { TestDesk } from "./desk.ts";

/** A hand at a ring that fills the window. */
function at(song: Song, id: Where) {
  const desk = new TestDesk(song, { near: id }), { look, layout, book, shelf } = desk;
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: "" },
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const hands = new Hands(canvas as unknown as HTMLCanvasElement, desk);
  layout.resize({ width: 1280, height: 800, top: 64, bottom: 112, under: 112, side: 0, lined: false });
  layout.go(id);
  while (!layout.advance(book.song, null, 1));

  const fire = (type: string, { x, y }: Point, button = 0, more = {}) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        pointerId: 1,
        button,
        pointerType: "mouse",
        clientX: x,
        clientY: y,
        ...more,
      }),
    );
  return {
    desk,
    look,
    book,
    /** Change the song in another tab, which this one hears about. */
    elsewhere(change: (song: Song) => Song) {
      const other = new Book(shelf, () => {}, assert.fail);
      other.open(book.place);
      assert.ok(other.change(change));
      book.follow();
    },
    /** What's in the browser, and not only on the screen. */
    kept: () => read(shelf.read(book.place)!),
    /** A place in the ring, by how far round and how far out it is. */
    inside: (turn: number, out: number) => on(layout.ring(id)!, turn, out),
    /** What a hand does, one thing at a time. */
    down: (at: Point) => fire("pointerdown", at),
    move: (at: Point) => fire("pointermove", at),
    up: (at: Point) => fire("pointerup", at),
    escape: () => hands.cancel(),
    /** Put a finger down, and move it. It can go down on the label for a key, which opens what that offers. */
    finger(pointerId: number, at: Point, way?: Way) {
      const more = { pointerId, pointerType: "touch" };
      if (way) {
        const where = { ...more, clientX: at.x, clientY: at.y };
        const event = Object.assign(new Event("pointerdown"), where) as PointerEvent;
        if (hands.onlyFinger(event) && desk.choosing.offer(way)) hands.choose(event, true);
      } else fire("pointerdown", at, 0, more);
      return {
        move: (to: Point) => fire("pointermove", to, 0, more),
        lift: (from: Point) => fire("pointerup", from, 0, more),
      };
    },
    /** Tap the label for a key, which opens what it offers. */
    tap(way: Way) {
      desk.choosing.offer(way);
      const where = { pointerId: 1, clientX: 640, clientY: 400, pointerType: "mouse", button: 0 };
      hands.choose(Object.assign(new Event("pointerdown"), where) as PointerEvent, true);
      fire("pointerup", { x: 640, y: 400 });
    },
    scroll: (at: Point, deltaY: number, more = {}) => fire("wheel", at, 0, { deltaX: 0, deltaY, ...more }),
    /** Press on the first of these and go through the rest before letting go. */
    press(...way: Point[]) {
      fire("pointerdown", way[0]!);
      for (const at of way.slice(1)) fire("pointermove", at);
      fire("pointerup", way.at(-1)!);
    },
    erase: (at: Point) => fire("contextmenu", at, 2),
    /** What some browsers say once a finger has been still for a while. */
    held: (at: Point) => fire("contextmenu", at, 0, { pointerType: "touch" }),
    /** How Safari says two fingers are moving apart or together. */
    pinch: (by: number, { x, y }: Point) => hands.pinch(by, { clientX: x, clientY: y }),
    /** Scroll with Ctrl held, which is also how a pinch on a trackpad arrives, and say how much closer you are. */
    closer(deltaY: number): number {
      const before = layout.view.zoom;
      fire("wheel", layout.centre, 0, { deltaX: 0, deltaY, ctrlKey: true });
      return layout.view.zoom / before;
    },
    cursor(at: Point) {
      fire("pointermove", at);
      return canvas.style.cursor;
    },
  };
}

/** A hand at an empty melody. */
function atMelody(bars = 1) {
  const { song, id } = addPhrase(emptySong()), hand = at(resize(song, id, bars * 16), id), { book } = hand;
  const notes = (song = book.song) =>
    get(song, id, "phrase").notes.map(({ at, degree, length }) => [at, degree, length]);
  return {
    ...hand,
    notes,
    force: (note: number) => get(book.song, id, "phrase").notes[note]!.force,
    /** Where a note is written, or would be. */
    spot(at: number, degree: number): Point {
      const phrase = get(book.song, id, "phrase");
      return hand.inside(at / cycle(book.song, phrase), outOf(spanOf(book.song, phrase, null), degree));
    },
  };
}

/** Make everything that waits go on waiting until you say, so a test decides what comes first. */
function slowly() {
  const { setTimeout: wait, clearTimeout: forget } = globalThis, waiting = new Map<number, () => void>();
  let last = 0;
  Object.assign(globalThis, {
    setTimeout: (then: () => void) => (waiting.set(++last, then), last),
    clearTimeout: (which: number) => waiting.delete(which),
  });
  const settle = () => {
    for (const [which, then] of waiting) {
      waiting.delete(which);
      then();
    }
  };
  return Object.assign(settle, {
    over: () => Object.assign(globalThis, { setTimeout: wait, clearTimeout: forget }),
  });
}

Deno.test("you can tap the same note over and over, each beginning where the last one ends", () => {
  for (const [bars, length] of [[1, 2], [1, 1], [2, 2], [2, 1], [4, 2]] as const) {
    // Nobody presses exactly on a step.
    for (const off of [0, -0.4, 0.4]) {
      const { press, spot, notes } = atMelody(bars), steps = bars * 16;
      // Every note is as long as the last one you wrote.
      press(spot(0, 2), spot(length / 2, 2), spot(length, 2));
      for (let at = length; at < steps; at += length) press(spot(at + off, 2));
      const all = Array.from({ length: steps / length }, (_, i) => [i * length, 2, length]);
      assert.deepEqual(notes(), all, `${length}-step notes in ${bars} bars, ${off} of a step off`);
    }
  }
});

Deno.test("pressing a note a little early takes hold of it, and never writes another on top", () => {
  const { press, spot, notes, look } = atMelody();
  for (const at of [4, 0]) {
    const before = notes().length;
    press(spot(at - 0.4, 7));
    assert.equal(notes().length, before + 1);
    press(spot(at - 0.4, 7));
    assert.equal(notes().length, before + 1);
    assert.equal(look.chosen.notes.length, 1);
  }
});

Deno.test("a right-click takes out the note it's on, right up to its end", () => {
  const { press, spot, notes, erase } = atMelody();
  press(spot(4, 2), spot(4.5, 2), spot(5, 2));
  assert.deepEqual(notes(), [[4, 2, 1]]);
  erase(spot(4.8, 2));
  assert.deepEqual(notes(), []);
});

Deno.test("a finger can hold still for as long as it likes before it goes on", () => {
  const { finger, held, notes, spot, book } = atMelody();
  const start = spot(4, 2), one = finger(1, start);
  held(start);
  one.move(spot(7, 2));
  one.lift(spot(7, 2));
  assert.equal(notes().length, 1);
  const before = book.song, next = finger(2, start);
  held(start);
  next.lift(start);
  assert.equal(book.song, before, "holding a note doesn't take it out");
});

Deno.test("a note's end is there to hold once you've chosen it, and dragging it changes its length", () => {
  const { press, spot, notes, cursor, look } = atMelody();
  press(spot(0, 2));
  assert.equal(cursor(spot(2, 2)), "crosshair");
  press(spot(0, 2));
  assert.deepEqual(look.chosen.notes, [0]);
  assert.equal(cursor(spot(2, 2)), "ew-resize");
  press(spot(2, 2), spot(4, 2), spot(6, 2));
  assert.deepEqual(notes(), [[0, 2, 6]]);
  assert.deepEqual(look.chosen.notes, [0]);
});

Deno.test("pressing where a chosen note ends, without dragging, writes the next one", () => {
  const { press, spot, notes } = atMelody();
  press(spot(0, 2));
  press(spot(0, 2));
  press(spot(2, 2));
  assert.deepEqual(notes(), [[0, 2, 2], [2, 2, 2]]);

  // A hand a few pixels short of the end, and off to one side, still means the end.
  const long = atMelody(4);
  long.press(long.spot(0, 2), long.spot(2, 2), long.spot(4, 2));
  long.press(long.spot(0, 2));
  const end = long.spot(4, 2),
    towards = (at: Point, far: number) => {
      const long = Math.hypot(at.x - end.x, at.y - end.y);
      return { x: (at.x - end.x) * far / long, y: (at.y - end.y) * far / long };
    };
  const back = towards(long.spot(3, 2), 6), out = towards(long.spot(4, 3), 5);
  const early = { x: end.x + back.x + out.x, y: end.y + back.y + out.y };
  assert.equal(long.cursor(early), "ew-resize");
  long.press(early);
  assert.deepEqual(long.notes().map(([at, , length]) => [at, length]), [[0, 4], [4, 4]]);
});

Deno.test("only a note that shows its end can be held by it", () => {
  const { press, spot, notes, cursor, look } = atMelody(4);
  for (let at = 0; at < 24; at += 4) press(spot(at, 0));
  assert.equal(notes().length, 6);
  look.chosen = { notes: [0, 1, 2, 3, 4, 5], lead: { note: 0, round: 0 }, slice: null };
  // There's no room for all of them to show their handles, so only the first does.
  assert.equal(cursor(spot(2, 0)), "ew-resize");
  assert.equal(cursor(spot(14, 0)), "crosshair");
});

Deno.test("a click of a mouse wheel is a small step, and a trackpad pinch stays as fine as it was", () => {
  const near = (value: number, wanted: number) => assert.ok(Math.abs(value - wanted) < 0.001, `${value}`);
  // Browsers say a click is 100 or 120, or more when you spin the wheel.
  for (const click of [100, 120, 360]) {
    const { closer } = atMelody();
    near(closer(-click), 1.25);
    near(closer(click), 1 / 1.25);
  }
  // A slow pinch is many events of a few pixels each.
  for (const pixels of [0.5, 2, 6, 12]) near(atMelody().closer(-pixels), Math.exp(pixels * 0.012));
});

Deno.test("Esc puts back a note you've dragged, even straight after you scrolled over it", () => {
  const settle = slowly();
  try {
    const { press, spot, notes, scroll, force, down, move, escape, up, book } = atMelody();
    press(spot(0, 2));
    const before = force(0);
    scroll(spot(0, 2), -100);
    const louder = force(0);
    assert.ok(louder > before);
    down(spot(0, 2));
    move(spot(3, 2));
    // The scroll settles while the note is in your hand.
    settle();
    move(spot(6, 2));
    assert.deepEqual(notes(), [[6, 2, 2]]);
    escape();
    up(spot(6, 2));
    assert.deepEqual(notes(), [[0, 2, 2]]);
    // How loud you'd made it was already yours, in a step of its own.
    assert.equal(force(0), louder);
    book.undo();
    assert.equal(force(0), before);
  } finally {
    settle.over();
  }
});

Deno.test("one scroll is one step back, and a scroll after undo is another change", () => {
  const settle = slowly();
  try {
    const { press, spot, scroll, force, book, kept } = atMelody(), at = spot(0, 2);
    press(at);
    const before = force(0);
    for (let i = 0; i < 4; i++) scroll(at, -20);
    settle();
    assert.deepEqual(kept(), book.song);
    book.undo();
    assert.equal(force(0), before);
    scroll(at, -20);
    book.undo();
    assert.equal(force(0), before);
    // It hasn't stopped turning yet.
    scroll(at, -20);
    const louder = force(0);
    assert.ok(louder > before);
    settle();
    book.undo();
    assert.equal(force(0), before);
    book.redo();
    assert.equal(force(0), louder);
  } finally {
    settle.over();
  }
});

Deno.test("dragging a note out of the ring takes it out, and Esc on the way leaves it", () => {
  for (const out of [0.02, 1.3]) {
    const { press, inside, spot, notes, down, move, escape, up, kept } = atMelody();
    press(spot(0, 2));
    press(spot(4, 2));
    down(spot(0, 2));
    move(inside(0, out));
    escape();
    up(inside(0, out));
    assert.deepEqual(notes(), [[0, 2, 2], [4, 2, 2]]);
    press(spot(0, 2), inside(0, out));
    assert.deepEqual(notes(kept()), [[4, 2, 2]]);
  }
});

Deno.test("Esc while you write a note or drag one puts back what you had, and what you'd chosen", () => {
  const { press, spot, notes, look, down, move, escape } = atMelody();
  press(spot(0, 2));
  press(spot(4, 2));
  press(spot(4, 2));
  assert.deepEqual(look.chosen.notes, [1]);
  down(spot(4, 2));
  for (const at of [3, 2, 1, 0]) move(spot(at, 2));
  escape();
  assert.deepEqual(notes(), [[0, 2, 2], [4, 2, 2]]);
  assert.deepEqual(look.chosen.notes, [1]);
  down(spot(10, 5));
  move(spot(12, 5));
  assert.equal(notes().length, 3);
  escape();
  assert.deepEqual(notes(), [[0, 2, 2], [4, 2, 2]]);
  assert.deepEqual(look.chosen.notes, [1]);
});

Deno.test("a shape you draw settles into a few corners that go where your hand did", () => {
  const { song, id } = addShape(emptySong()), { press, inside, kept } = at(song, id);
  press(...Array.from({ length: 60 }, (_, i) => inside(i / 62, 0.5 + 0.3 * i / 60)));
  const { corners } = get(kept(), id, "shape");
  // A straight line needs no more than its two ends.
  assert.equal(corners.length, 2);
  assert(corners[1]!.height > corners[0]!.height + 0.4);
});

Deno.test("if another tab changes the song while you're pressing, what you pressed is over and you're still somewhere", () => {
  const song = firstLight(), first = (kind: string) => song.things.find((each) => each.kind === kind)!.id;
  const section = first("section"), chords = first("chords");
  const { parts } = get(song, section, "section"), last = parts.at(-1)!;
  const { chords: all } = get(song, chords, "chords");
  const gone = [
    [section, parts.length - 1, (song: Song) => removePart(song, section, last.id)],
    [chords, all.length - 1, (song: Song) => removeChord(song, chords, all.length - 1)],
    [CORE, song.visits.length - 1, (song: Song) => removeVisit(song, song.visits.length - 1)],
  ] as const;
  for (const [id, item, change] of gone) {
    for (const end of ["up", "escape"] as const) {
      for (const choosing of [false, true]) {
        const hand = at(song, id), { look, desk, book } = hand, where = hand.inside(0.3, 0.7);
        look.item = item;
        if (choosing) desk.choosing.press("up");
        hand.down(where);
        hand.elsewhere(change);
        const now = book.song;
        hand.move(hand.inside(0.35, 0.7));
        hand[end](hand.inside(0.35, 0.7));
        assert.ok((look.item ?? 0) < inside(now, id), `${id}, ${end}`);
        assert.equal(book.song, now, "and nothing you were doing is done to it");
        assert.equal(look.near, id);
        taking(desk);
      }
    }
  }
});

Deno.test("a tap that opens choices leaves them there to try", () => {
  const song = firstLight(), wave = song.things.find((each) => each.kind === "wave")!.id;
  const { tap, desk, book } = at(song, wave);
  tap("up");
  assert.ok(desk.choosing.open);
  const [choice] = desk.look.offer!.choices;
  desk.choosing.consider(0);
  assert.equal(book.song, choice!.song);
  desk.choosing.decide();
  assert.deepEqual(book.song, choice!.song);
});

Deno.test("a pinch that starts on a label puts its choices away and moves the sky, and the song stays as it was", () => {
  const song = firstLight(), section = song.things.find((each) => each.kind === "section")!.id;
  const { finger, desk, book, look } = at(song, section), { layout, choosing } = desk;
  const before = book.song, label = { x: 300, y: 400 }, sky = { x: 420, y: 400 };
  const one = finger(1, label, "left");
  assert.ok(choosing.open);
  const other = finger(2, sky);
  assert.ok(!choosing.open);
  other.move({ x: 560, y: 400 });
  one.move({ x: 200, y: 400 });
  assert.ok(layout.moved);
  other.lift({ x: 560, y: 400 });
  one.lift({ x: 200, y: 400 });
  assert.equal(book.song, before);
  assert.equal(look.near, section);

  // The next finger is only one again.
  const next = finger(3, label, "left");
  assert.ok(choosing.open && choosing.offer("left"));
  next.lift(label);
  assert.ok(choosing.open);
});

Deno.test("take hold of any knob wherever you like, and if you put your hand back it's where it was", () => {
  let song = firstLight();
  const first = (kind: Thing["kind"]) => song.things.find((each) => each.kind === kind)!.id;
  for (const kind of ["drive", "compressor"] as const) {
    song = addEffect(song, [{ strip: first("strip") }], characters[kind][0]!).song;
  }
  const sends = song.things.find((each) => each.kind === "strip" && each.sends.length > 1)!.id;
  const knobs: readonly (readonly [Id, readonly string[]])[] = [
    [first("sound"), ["cutoff", "fall", "hold", "rise", "tail"]],
    [first("envelope"), ["fall", "hold", "rise", "tail"]],
    [first("filter"), ["cutoff", "sweep.octaves"]],
    [first("drive"), ["level", "push"]],
    [first("compressor"), ["over", "ratio"]],
    [sends, ["level", "sends.0.level", "sends.1.level", "side"]],
    [first("room"), ["seconds"]],
    [first("echo"), ["again", "steps"]],
  ];
  for (const [id, all] of knobs) {
    const { down, move, up, inside, desk } = at(song, id), was = desk.book.song, turned = new Set<string>();
    const { kind } = get(song, id);
    for (let turn = 0.02; turn < 1; turn += 0.02) {
      for (let out = 0.1; out < 0.98; out += 0.04) {
        const from = inside(turn, out);
        down(from);
        move(inside(turn + 0.05, out - 0.08));
        for (const each of differences(was, desk.book.song)) turned.add(each.replace(/^things\.\d+\./, ""));
        move(from);
        const left = differences(was, desk.book.song);
        up(from);
        assert.deepEqual(left, [], `${kind}, held ${turn.toFixed(2)} round and ${out.toFixed(2)} out`);
      }
    }
    assert.deepEqual([...turned].sort(), all, `what you can take hold of in a ${kind}`);
  }
});

Deno.test("a knob moves on from what it's set to, even when that's past what its ring can show", () => {
  let base = firstLight();
  const first = (kind: Thing["kind"]) => base.things.find((each) => each.kind === kind)!.id;
  for (const kind of ["drive", "compressor"] as const) {
    base = addEffect(base, [{ strip: first("strip") }], characters[kind][0]!).song;
  }
  const seconds = limits.seconds,
    set = <K extends Turnable>(kind: K, to: Turn<K>) => ({
      id: first(kind),
      song: changeSettings(base, first(kind), kind, to),
    });
  const filter = first("filter"),
    sweep = (octaves: number) => ({
      id: filter,
      song: changeMove(base, filter, "sweep", octaves),
    });
  const cases = [
    ...seconds.flatMap((time) => [
      set("envelope", { rise: time }),
      set("envelope", { fall: time }),
      set("envelope", { tail: time }),
    ]),
    set("envelope", { hold: 0.01 }),
    ...limits.cutoff.map((cutoff) => set("filter", { cutoff })),
    ...limits.sweep.map(sweep),
    ...[0.001, 1].map((level) => set("drive", { level })),
    ...[0.001, limits.level[1]].map((level) => set("strip", { level, side: 0.5 })),
    ...limits.over.map((over) => set("compressor", { over })),
    set("compressor", { over: limits.over[0], ratio: limits.squeeze[1] }),
    ...limits.echo.map((steps) => set("echo", { steps })),
    ...limits.room.map((seconds) => set("room", { seconds })),
  ];
  for (const { id, song } of cases) {
    const { down, move, up, escape, inside, desk } = at(song, id), was = get(song, id);
    const ring = desk.layout.ring(id)!, touched = new Set<string>();
    for (let turn = 0.02; turn < 1; turn += 0.04) {
      for (let out = 0.3; out < 1; out += 0.05) {
        const from = inside(turn, out), past = { x: from.x + 1, y: from.y + 1 };
        down(from);
        move(past);
        for (const name of differences(was, get(desk.book.song, id))) {
          touched.add(name);
          const [old, now] = [was, get(desk.book.song, id)].map((each) => number(each, name));
          const near = Math.abs(now! - old!) < 0.3 || Math.abs(Math.log2(now! / old!)) < 0.3;
          assert.ok(near, `the ${was.kind}'s ${name} went from ${old} to ${now}, at ${ring.r.toFixed()}`);
        }
        move(from);
        assert.deepEqual(differences(was, get(desk.book.song, id)), []);
        escape();
        up(from);
      }
    }
    assert.ok(touched.size > 0, `nothing to take hold of in a ${was.kind}`);
  }
});

Deno.test("the rings for pitches stay where they are for as long as you're there, whatever you write", () => {
  // A bass that goes down with its chords, so what you write over one of them is lower over another.
  const phrase = addPhrase(emptySong(), "bass"), chords = addChords(phrase.song);
  const made = follow(addChord(chords.song, chords.id, 0, -3), phrase.id, chords.id);
  const { desk, look, press, cursor, book } = at(made.song, made.id);
  const thing = () => get(book.song, made.id, "follow"), ring = desk.layout.ring(made.id)!;
  const before = spanAt(look, book.song, thing()), steps = cycle(book.song, thing());
  const spot = (at: number, degree: number) => on(ring, at / steps, outOf(before, degree));
  for (const at of [0, 4, steps / 2 + 8]) {
    for (const degree of [before.low, before.high]) press(spot(at + (degree < 0 ? 0 : 2), degree));
  }
  const all = strikes(book.song, made.id), span = spanAt(look, book.song, thing());
  assert.equal(book.song.things.find((each) => each.kind === "phrase")!.notes.length, 6);
  assert.deepEqual(span, before);
  desk.go(made.id);
  assert.deepEqual(spanAt(look, book.song, thing()), before, "going to the ring you're at is staying there");

  // Some of them don't fit over the other chord. They're past the last ring, where you can still take hold of them.
  const past = all.filter(({ degree }) => degree < span.low || degree > span.high);
  assert.ok(past.length > 0);
  for (const strike of past) {
    const out = outOf(span, strike.degree);
    assert.ok(
      out > HUB + 0.02 && out < 0.95 && (out < outOf(span, span.low) || out > outOf(span, span.high)),
    );
    const head = on(ring, strike.at / steps, out);
    assert.equal(cursor(head), "grab");
    press(head, on(ring, (strike.at + 1) / steps, out), on(ring, (strike.at + 1) / steps, out));
    const now = strikes(book.song, made.id).filter(({ note }) => note === strike.note);
    assert.ok(
      now.some(({ at, degree }) => at === strike.at + 1 && degree === strike.degree),
      "it moved along only",
    );
    book.undo();
  }

  // Somewhere else and back, there's room for all of it.
  desk.go(null);
  desk.go(made.id);
  const again = spanAt(look, book.song, thing());
  assert.ok(all.every(({ degree }) => degree >= again.low && degree <= again.high));
});

Deno.test("the rings for pitches wait for you to let go of notes before they make room for where those went", () => {
  const hand = atMelody(), { desk, look, book, spot, press, down, move, up, notes } = hand;
  const near = look.near as Id, span = () => spanAt(look, book.song, get(book.song, near, "phrase"));
  const before = span();
  press(spot(0, before.low + 1));
  press(spot(8, before.high));
  desk.chooseAll();
  const from = spot(0, before.low + 1), to = spot(0, before.low + 4);
  down(from);
  move(to);
  assert.ok(notes().some(([, degree]) => degree! > before.high), "one of them went past the edge");
  assert.deepEqual(span(), before);
  up(to);
  assert.ok(span().high > before.high);
});

Deno.test("two fingers on the glass move the sky once, though Safari says what they do in two ways", () => {
  const apart = (says: boolean) => {
    const { finger, pinch, desk } = at(firstLight(), CORE), { layout } = desk, { x, y } = layout.centre;
    const before = layout.view.zoom, one = finger(1, { x: x - 50, y }), other = finger(2, { x: x + 50, y });
    other.move({ x: x + 70, y });
    if (says) pinch(1.2, { x, y });
    other.lift({ x: x + 70, y });
    one.lift({ x: x - 50, y });
    return layout.view.zoom / before;
  };
  assert.ok(apart(false) > 1.1);
  assert.equal(apart(true), apart(false));
});

/** A number in something, by the names on the way to it. */
function number(inside: unknown, name: string): number {
  const found = name.split(".").reduce((at, each) => isRecord(at) ? at[each] : undefined, inside);
  assert.ok(typeof found === "number", name);
  return found;
}

/** Every number that isn't the same in two songs with the same things in them. */
function differences(one: unknown, other: unknown, name = ""): string[] {
  if (typeof one === "number" && typeof other === "number") return Math.abs(one - other) < 1e-6 ? [] : [name];
  if (!isRecord(one) || !isRecord(other)) return one === other ? [] : [name];
  return [...new Set([...Object.keys(one), ...Object.keys(other)])]
    .flatMap((key) => differences(one[key], other[key], name ? `${name}.${key}` : key));
}
