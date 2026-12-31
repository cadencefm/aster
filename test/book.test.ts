import assert from "node:assert/strict";
import { Book } from "../web/book.ts";
import { Shelf } from "../web/shelf.ts";
import { addPhrase, emptySong, rename } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { write } from "../web/song/file.ts";
import type { Song } from "../web/song/model.ts";

/** Somewhere to keep things, as a browser has. It can be full. */
class Drawer {
  readonly #all = new Map<string, string>();
  full = false;
  get length(): number {
    return this.#all.size;
  }
  key(index: number): string | null {
    return [...this.#all.keys()][index] ?? null;
  }
  getItem(key: string): string | null {
    return this.#all.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.full) throw new DOMException("There's no more room.", "QuotaExceededError");
    this.#all.set(key, value);
  }
  removeItem(key: string): void {
    this.#all.delete(key);
  }
}

class Browser {
  readonly drawer = new Drawer();
  /** Open Aster in a tab, or open one again that you had before. */
  tab(own = new Drawer()) {
    const said: string[] = [], shelf = new Shelf(this.drawer, own);
    const book = new Book(shelf, () => {}, (message) => said.push(message));
    book.restore();
    return { book, said, own, shelf };
  }
}

const names = (song: Song) => song.things.filter(({ kind }) => kind === "phrase").map(({ name }) => name);
/** Add a melody with this name. */
const sing = (name: string) => (song: Song): Song => {
  const made = addPhrase(song);
  return rename(made.song, made.id, name);
};
const add = (book: Book, name: string) => book.keep(sing(name)(book.song));

Deno.test("another song never takes the place of the one you had", () => {
  const browser = new Browser(), { book, own } = browser.tab();
  add(book, "First");
  book.begin(emptySong("Another"));
  assert.equal(book.song.things.length, 0);
  add(book, "Second");
  assert.deepEqual(book.songs.map(({ name }) => name).toSorted(), ["Another", "New song"]);

  // This tab comes back to what it had, and a new one to what you changed last.
  assert.deepEqual(names(browser.tab(own).book.song), ["Second"]);
  const next = browser.tab().book;
  assert.deepEqual(names(next.song), ["Second"]);
  next.open(next.songs.find(({ name }) => name === "New song")!.place);
  assert.deepEqual(names(next.song), ["First"]);

  // Undo goes back through the new song to the one before it, and redo comes forward again.
  book.undo();
  assert.equal(book.song.things.length, 0);
  book.undo();
  assert.deepEqual(names(book.song), ["First"]);
  book.redo();
  book.redo();
  assert.deepEqual(names(book.song), ["Second"]);
  assert.deepEqual(names(browser.tab(own).book.song), ["Second"]);
});

Deno.test("a song you open again just as it was isn't kept twice", () => {
  const { book } = new Browser().tab();
  book.begin(firstLight());
  const first = book.place;
  book.begin(emptySong());
  book.begin(firstLight());
  assert.equal(book.place, first);
  add(book, "Mine");
  book.begin(firstLight());
  assert.notEqual(book.place, first);
  assert.equal(book.songs.length, 2);
});

Deno.test("a song you remove is gone once you've left, and undo brings it back before that", () => {
  const browser = new Browser(), { book } = browser.tab();
  add(book, "First");
  book.keep(emptySong());
  assert.deepEqual(book.songs, []);
  book.undo();
  assert.deepEqual(names(browser.tab().book.song), ["First"]);
});

Deno.test("a song that can't be read stays where it is until it can be", () => {
  const browser = new Browser(), before = browser.tab();
  add(before.book, "From later");
  const { place } = before.book, text = browser.drawer.getItem(place)!;
  const newer = text.replace('"version": 1', '"version": 1000');
  assert.notEqual(newer, text);
  browser.drawer.setItem(place, newer);

  const { book, said, own } = browser.tab(before.own);
  assert.match(said.join(), /newer Aster/);
  assert.equal(book.song.things.length, 0);
  // Until you start something else, the tab still looks for it.
  browser.drawer.setItem(place, text);
  assert.deepEqual(names(browser.tab(own).book.song), ["From later"]);
  browser.drawer.setItem(place, newer);

  add(book, "Meanwhile");
  assert.equal(browser.drawer.getItem(place), newer);
  assert.throws(() => book.open(place), /newer Aster/);
  assert.deepEqual(names(book.song), ["Meanwhile"]);
  browser.drawer.setItem(place, text);
  book.open(place);
  assert.deepEqual(names(book.song), ["From later"]);
});

Deno.test("a change that would leave a song that can't be opened isn't kept", () => {
  const browser = new Browser(), { book, said } = browser.tab();
  add(book, "First");
  const kept = book.song, broken = { ...kept, things: kept.things.filter(({ kind }) => kind !== "sound") };
  const complain = console.error, complaints: unknown[] = [];
  console.error = (...what) => complaints.push(what);
  try {
    book.attempt(broken);
    book.keep();
  } finally {
    console.error = complain;
  }
  assert.equal(book.song, kept);
  assert.equal(book.kept, kept);
  assert.equal(complaints.length, 1);
  assert.match(said.join(), /couldn't keep that/);
  assert.deepEqual(names(browser.tab().book.song), ["First"]);
});

Deno.test("when there's no more room, what you had is still there", () => {
  const browser = new Browser(), { book, said } = browser.tab();
  add(book, "First");
  browser.drawer.full = true;
  add(book, "Second");
  assert.match(said.join(), /Save it to a file/);
  assert.deepEqual(names(book.song), ["First", "Second"]);
  assert.deepEqual(names(browser.tab().book.song), ["First"]);
  browser.drawer.full = false;
  add(book, "Third");
  assert.deepEqual(names(browser.tab().book.song), ["First", "Second", "Third"]);
});

Deno.test("two tabs with the same song follow each other", () => {
  const browser = new Browser(), one = browser.tab();
  add(one.book, "First");
  const two = browser.tab();
  add(two.book, "Second");
  one.book.follow();
  assert.deepEqual(names(one.book.song), ["First", "Second"]);
  one.book.undo();
  two.book.follow();
  assert.deepEqual(names(two.book.song), ["First"]);
  two.book.undo();
  assert.deepEqual(names(two.book.song), ["First", "Second"]);

  // A different song in the same browser is nothing to do with it.
  two.book.begin(emptySong("Another"));
  add(two.book, "Third");
  one.book.follow();
  assert.deepEqual(names(one.book.song), ["First", "Second"]);
});

Deno.test("a tab doesn't let go of what's in your hand to follow another", () => {
  const browser = new Browser(), one = browser.tab();
  add(one.book, "First");
  const two = browser.tab();
  const held = sing("Held")(one.book.song);
  one.book.attempt(held);
  add(two.book, "Second");
  one.book.follow();
  assert.equal(one.book.song, held);
  one.book.keep();
  assert.deepEqual(names(one.book.song), ["First", "Held"]);
  one.book.undo();
  assert.deepEqual(names(one.book.song), ["First", "Second"]);
});

Deno.test("a tab with an older Aster doesn't write over what a newer one did", () => {
  const browser = new Browser(), { book, said } = browser.tab();
  add(book, "First");
  const { place } = book, newer = write(book.song).replace('"version": 1', '"version": 1000');
  browser.drawer.setItem(place, newer);
  add(book, "Second");
  assert.match(said.join(), /song of its own/);
  assert.equal(browser.drawer.getItem(place), newer);
  assert.notEqual(book.place, place);
  assert.deepEqual(names(browser.tab().book.song), ["First", "Second"]);
});

Deno.test("whatever two tabs do, everything you kept is in the browser or an undo away", () => {
  for (let seed = 1; seed <= 40; seed++) {
    let state = seed;
    const pick = (count: number) => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return Math.floor(state / 2 ** 32 * count);
    };
    const browser = new Browser(), tabs = [browser.tab(), browser.tab()], kept = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const { book } = tabs[pick(2)]!, what = pick(8);
      if (what === 0) book.begin(emptySong(`Song ${i}`));
      else if (what === 1 && book.songs.length) book.open(book.songs[pick(book.songs.length)]!.place);
      else if (what < 4) book.follow();
      else {
        add(book, `Melody ${i}`);
        kept.add(write(book.song));
      }
    }
    for (const place of tabs[0]!.shelf.places()) kept.delete(browser.drawer.getItem(place)!);
    for (const { book } of tabs) {
      while (book.canUndo) {
        kept.delete(write(book.song));
        book.undo();
      }
      kept.delete(write(book.song));
    }
    assert.equal(kept.size, 0, `two tabs lost ${kept.size} of what was kept, from seed ${seed}`);
  }
});
