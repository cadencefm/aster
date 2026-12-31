import assert from "node:assert/strict";
import { Book } from "../web/book.ts";
import type { Desk } from "../web/desk.ts";
import { Shelf } from "../web/shelf.ts";
import { nothing } from "../web/sky/chosen.ts";
import { Hands } from "../web/sky/hands.ts";
import { Layout } from "../web/sky/layout.ts";
import { blank } from "../web/sky/look.ts";
import { on, outOf, type Point, spanOf } from "../web/sky/ring.ts";
import { addPhrase, emptySong } from "../web/song/edit.ts";
import { get } from "../web/song/model.ts";
import { cycle } from "../web/song/play.ts";

/** A hand at an empty melody that fills the window. */
function atMelody() {
  Object.assign(globalThis, { matchMedia: () => ({ matches: true }) });
  const pocket = () => {
    const kept = new Map<string, string>();
    return {
      get length() {
        return kept.size;
      },
      key: (i: number) => [...kept.keys()][i] ?? null,
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => void kept.set(key, value),
      removeItem: (key: string) => void kept.delete(key),
    };
  };
  const { song, id } = addPhrase(emptySong()), look = blank(), layout = new Layout();
  const book = new Book(new Shelf(pocket(), pocket()), (song) => {
    if (notes().length !== count) look.chosen = nothing;
    count = notes().length;
    layout.advance(song, null, 1);
  }, assert.fail);
  const notes = () => {
    const thing = book.song.things.find((each) => each.id === id);
    return thing?.kind === "phrase" ? thing.notes : [];
  };
  let count = 0;
  book.keep(song);
  const canvas = Object.assign(new EventTarget(), {
    style: { cursor: "" },
    setPointerCapture: () => {},
    getBoundingClientRect: () => ({ left: 0, top: 0 }),
  });
  const quiet = { hear: () => {}, refresh: () => {}, say: assert.fail, player: { playing: false } };
  new Hands(canvas as unknown as HTMLCanvasElement, { book, look, layout, ...quiet } as unknown as Desk);
  layout.resize({ width: 1280, height: 800, top: 64, bottom: 112 });
  layout.go(look.near = id);
  while (!layout.advance(book.song, null, 1));

  const fire = (type: string, { x, y }: Point) =>
    canvas.dispatchEvent(
      Object.assign(new Event(type), {
        pointerId: 1,
        button: 0,
        pointerType: "mouse",
        clientX: x,
        clientY: y,
      }),
    );
  /** Where a note is written, or would be. */
  const spot = (at: number, degree: number): Point => {
    const phrase = get(book.song, id, "phrase");
    return on(layout.ring(id)!, at / cycle(book.song, phrase), outOf(spanOf(book.song, phrase), degree));
  };
  return {
    look,
    notes: () => notes().map(({ at, degree, length }) => [at, degree, length]),
    spot,
    /** Press on the first of these and go through the rest before letting go. */
    press(...way: Point[]) {
      fire("pointerdown", way[0]!);
      for (const at of way.slice(1)) fire("pointermove", at);
      fire("pointerup", way.at(-1)!);
    },
    cursor(at: Point) {
      fire("pointermove", at);
      return canvas.style.cursor;
    },
  };
}

Deno.test("you can tap the same note over and over, each beginning where the last one ends", () => {
  // Nobody presses exactly on a step.
  for (const off of [0, -0.4, 0.4]) {
    const { press, spot, notes } = atMelody();
    for (let at = 0; at < 16; at += 2) press(spot(at + off, 2));
    assert.deepEqual(notes(), [0, 2, 4, 6, 8, 10, 12, 14].map((at) => [at, 2, 2]), `${off} of a step off`);
  }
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
});
