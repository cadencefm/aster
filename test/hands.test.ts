import assert from "node:assert/strict";
import { Book } from "../web/book.ts";
import type { Desk } from "../web/desk.ts";
import { Pocket, Shelf } from "../web/shelf.ts";
import { nothing } from "../web/sky/chosen.ts";
import { Hands } from "../web/sky/hands.ts";
import { Layout } from "../web/sky/layout.ts";
import { blank } from "../web/sky/look.ts";
import { on, outOf, type Point, spanOf } from "../web/sky/ring.ts";
import { addPhrase, emptySong, resize } from "../web/song/edit.ts";
import { read } from "../web/song/file.ts";
import { find, get, type Id, type Song } from "../web/song/model.ts";
import { cycle } from "../web/song/strikes.ts";
import { addShape } from "../web/song/shaping.ts";

/** A hand at a ring that fills the window. */
function at(song: Song, id: Id) {
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
  const shelf = new Shelf(new Pocket(), new Pocket()), look = blank(), layout = new Layout();
  const written = (song: Song) => {
    const thing = find(song, id);
    return thing?.kind === "phrase" ? thing.notes : [];
  };
  let count = 0;
  const book = new Book(shelf, (song) => {
    if (written(song).length !== count) look.chosen = nothing;
    count = written(song).length;
    layout.advance(song, null, 1);
  }, assert.fail);
  book.change(() => song);
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: "" },
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const desk = {
    book,
    look,
    layout,
    say: assert.fail,
    player: { playing: false },
    hear: () => {},
    preview: () => {},
    refresh: () => {},
    keep: (change: (song: Song) => Song) => book.change(change),
  };
  const hands = new Hands(canvas as unknown as HTMLCanvasElement, desk as unknown as Desk);
  layout.resize({ width: 1280, height: 800, top: 64, bottom: 112 });
  layout.go(look.near = id);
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
    look,
    book,
    /** What's in the browser, and not only on the screen. */
    kept: () => read(shelf.read(book.place)!),
    /** A place in the ring, by how far round and how far out it is. */
    inside: (turn: number, out: number) => on(layout.ring(id)!, turn, out),
    /** What a hand does, one thing at a time. */
    down: (at: Point) => fire("pointerdown", at),
    move: (at: Point) => fire("pointermove", at),
    up: (at: Point) => fire("pointerup", at),
    escape: () => hands.cancel(),
    scroll: (at: Point, deltaY: number, more = {}) => fire("wheel", at, 0, { deltaX: 0, deltaY, ...more }),
    /** Press on the first of these and go through the rest before letting go. */
    press(...way: Point[]) {
      fire("pointerdown", way[0]!);
      for (const at of way.slice(1)) fire("pointermove", at);
      fire("pointerup", way.at(-1)!);
    },
    erase: (at: Point) => fire("contextmenu", at, 2),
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
      return hand.inside(at / cycle(book.song, phrase), outOf(spanOf(book.song, phrase), degree));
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
