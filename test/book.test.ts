import assert from "node:assert/strict";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { Book } from "../web/desk/book.ts";
import { Pocket, Shelf } from "../web/desk/shelf.ts";
import { addPhrase, emptySong, NEW } from "../web/song/edit.ts";
import { firstLight } from "../web/song/example.ts";
import { read, write } from "../web/song/file.ts";
import { limits, once, type Song } from "../web/song/model.ts";
import { rename, title, unused } from "../web/song/things.ts";
import { partId, thingId } from "./ids.ts";

/** Somewhere to keep things, as a browser has. It can be full. */
class Drawer extends Pocket {
  full = false;
  override setItem(key: string, value: string): void {
    if (this.full) throw new DOMException("There's no more room.", "QuotaExceededError");
    super.setItem(key, value);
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
const add = (book: Book, name: string) => book.change(sing(name));

Deno.test("another song never takes the place of the one you had", () => {
  const browser = new Browser(), { book, own, shelf } = browser.tab();
  add(book, "First");
  book.begin(emptySong("Another"));
  assert.equal(book.song.things.length, 0);
  add(book, "Second");
  assert.deepEqual(shelf.songs().map(({ name }) => name).toSorted(), ["Another", "New song"]);

  // This tab comes back to what it had, and a new one to what you changed last.
  assert.deepEqual(names(browser.tab(own).book.song), ["Second"]);
  const next = browser.tab().book;
  assert.deepEqual(names(next.song), ["Second"]);
  next.open(shelf.songs().find(({ name }) => name === "New song")!.place);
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

Deno.test("a tab comes back to the song it was at, even if you changed another one later", () => {
  const browser = new Browser(), { book, own } = browser.tab();
  add(book, "First");
  const first = book.place;
  book.begin(emptySong("Another"));
  add(book, "Second");
  book.open(first);
  assert.deepEqual(names(browser.tab(own).book.song), ["First"]);
  book.undo();
  assert.deepEqual(names(browser.tab(own).book.song), ["Second"]);
  book.undo();
  book.undo();
  assert.deepEqual(names(browser.tab(own).book.song), ["First"]);
});

Deno.test("what you changed last comes first, even if the clock is set back", () => {
  const browser = new Browser(), { book, shelf } = browser.tab(), clock = Date.now;
  add(book, "First");
  try {
    Date.now = () => clock() - 86_400_000;
    book.begin(emptySong("Another"));
    add(book, "Second");
  } finally {
    Date.now = clock;
  }
  assert.deepEqual(shelf.songs().map(({ name }) => name), ["Another", "New song"]);
});

Deno.test("a new song isn't listed until there's something to keep", () => {
  const browser = new Browser(), { book, own, shelf } = browser.tab();
  book.begin(emptySong(unused(new Set([NEW]), NEW)));
  assert.deepEqual(shelf.songs(), []);
  // A tempo and a scale to start from are something.
  book.change((song) => ({ ...song, tempo: 90, scale: "minor" }));
  const { tempo, scale } = browser.tab(own).book.song;
  assert.deepEqual([tempo, scale], [90, "minor"]);
  book.undo();
  assert.deepEqual(shelf.songs(), []);
});

Deno.test("a name you've thought of is kept before there's anything in the song, and after there isn't", () => {
  const browser = new Browser(), { book, own, shelf } = browser.tab();
  book.change((song) => title(song, "  Night train "));
  assert.equal(browser.tab(own).book.song.name, "Night train");
  add(book, "First");
  book.change((song) => ({ ...song, things: [] }));
  assert.deepEqual(shelf.songs().map(({ name }) => name), ["Night train"]);

  // A blank name, or the one it has already, isn't a change you'd have to undo twice.
  const { song } = book,
    { song: sung, id } = addPhrase(song),
    { name } = sung.things.find((each) => each.id === id)!;
  for (const same of ["Night train", " Night train ", "", "   "]) assert.equal(title(song, same), song);
  for (const same of [name, ` ${name}`, "", "   "]) assert.equal(rename(sung, id, same), sung);

  // Nobody gave these their names, so there's nothing in them to miss.
  book.begin(emptySong("New song 12"));
  assert.deepEqual(shelf.songs().map(({ name }) => name), ["Night train"]);
});

Deno.test("a song you open again just as it was isn't kept twice", () => {
  const { book, shelf } = new Browser().tab();
  book.begin(firstLight());
  const first = book.place;
  book.begin(emptySong());
  book.begin(firstLight());
  assert.equal(book.place, first);
  add(book, "Mine");
  book.begin(firstLight());
  assert.notEqual(book.place, first);
  assert.equal(shelf.songs().length, 2);
});

Deno.test("a song is the same one after you've closed it, changed it and changed it back", () => {
  const browser = new Browser();
  browser.tab().book.begin(firstLight());
  const { book, shelf } = browser.tab();
  book.change((song) => ({ ...song, tempo: 120 }));
  book.undo();
  book.begin(firstLight());
  assert.equal(shelf.songs().length, 1);
});

Deno.test("a song you remove is gone once you've left, and undo brings it back before that", () => {
  const browser = new Browser(), { book, shelf } = browser.tab();
  add(book, "First");
  book.change((song) => ({ ...song, tempo: 90 }));
  const { place } = book;
  book.remove();
  assert.deepEqual(shelf.songs(), []);
  assert.deepEqual(book.song, emptySong());
  assert.throws(() => browser.tab().book.open(place), /isn't here any more/);
  book.undo();
  assert.deepEqual(names(browser.tab().book.song), ["First"]);
  assert.equal(book.song.tempo, 90);
});

Deno.test("a song that can't be read stays where it is until it can be", () => {
  const browser = new Browser(), before = browser.tab();
  add(before.book, "From later");
  const { place } = before.book, text = browser.drawer.getItem(place)!;
  const newer = text.replace('"version": 1', '"version": 1000');
  assert.notEqual(newer, text);
  const listed = () => before.shelf.songs().map(({ name, wrong }) => [name, wrong?.includes("newer Aster")]);
  assert.deepEqual(listed(), [["New song", undefined]]);
  browser.drawer.setItem(place, newer);
  assert.deepEqual(listed(), [["New song", true]]);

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

Deno.test("a song that can't be read can only go once it's in a file, just as it is", () => {
  const browser = new Browser(), { book, shelf } = browser.tab();
  add(book, "Mine");
  const later = '{ "format": "aster", "version": 9000, "name": "From later" }', place = "aster:song:later";
  const leaves = () => book.songs.map(({ name, leaves }) => [name, leaves]);
  browser.drawer.setItem(place, later);
  assert.deepEqual(leaves(), [["New song", false], ["From later", false]]);
  book.clear(place);
  assert.equal(shelf.read(place), later);

  book.filed(later);
  assert.deepEqual(leaves(), [["New song", false], ["From later", true]]);
  // A newer Aster in another tab goes on with it, and the file doesn't have that.
  const changed = later.replace("later", "later still");
  browser.drawer.setItem(place, changed);
  assert.deepEqual(leaves(), [["New song", false], ["From later still", false]]);
  book.clear(place);
  assert.equal(shelf.read(place), changed);

  book.filed(changed);
  book.clear(place);
  assert.equal(shelf.read(place), null);
  assert.deepEqual(leaves(), [["New song", false]]);
  assert.deepEqual(names(book.song), ["Mine"]);

  // One you can open goes another way, which undo brings back.
  const { place: mine } = book;
  book.filed(write(book.song));
  book.clear(mine);
  assert.deepEqual(names(browser.tab().book.song), ["Mine"]);
});

Deno.test("taking away what a newer Aster left in your song's place leaves you with yours", () => {
  const browser = new Browser(), { book } = browser.tab();
  add(book, "Mine");
  const { place } = book, later = '{ "format": "aster", "version": 9000, "name": "From later" }';
  browser.drawer.setItem(place, later);
  book.filed(later);
  book.clear(place);
  assert.equal(browser.drawer.getItem(place), null);
  assert.deepEqual(names(book.song), ["Mine"]);
  add(book, "More");
  assert.deepEqual(names(browser.tab().book.song), ["Mine", "More"]);
});

Deno.test("a change that would leave a song that can't be opened isn't kept", () => {
  const browser = new Browser(), { book, said } = browser.tab();
  add(book, "First");
  const kept = book.song, broken = { ...kept, things: kept.things.filter(({ kind }) => kind !== "sound") };
  const complain = console.error, complaints: unknown[] = [];
  console.error = (...what) => complaints.push(what);
  try {
    const draft = book.draft();
    draft.show(broken);
    draft.keep();
  } finally {
    console.error = complain;
  }
  assert.equal(book.song, kept);
  assert.equal(complaints.length, 1);
  assert.match(said.join(), /couldn't keep that/);
  assert.deepEqual(names(browser.tab().book.song), ["First"]);
});

Deno.test("a pull that would ask for more notes than can be played stops, and nothing tries to play them", () => {
  const browser = new Browser(), { book, said } = browser.tab();
  add(book, "First");
  const kept = book.song, tune = kept.things.find((each) => each.kind === "phrase")!;
  const notes = Array.from({ length: limits.notes }, () => ({ at: 0, degree: 0, length: 1, force: 0.5 }));
  const part = { level: 1, through: [], octave: 0, silent: false };
  const parts = Array.from({ length: limits.parts }, (_, i) => ({
    ...part,
    id: partId(`part${i}`),
    stretches: [{ from: 0, plays: tune.id }],
  }));
  const full = (bars: number): Song => ({
    ...kept,
    things: [
      ...kept.things.map((each) => each === tune ? { ...tune, steps: 1, notes } : each),
      { kind: "section", id: thingId("section1"), name: "Verse", bars, parts },
    ],
  });
  book.change(() => full(1));
  assert.deepEqual(said, []);
  const before = book.song, pull = book.draft(), louder = { ...before, level: 0.5 };
  assert.equal(pull.show(louder), true);
  assert.deepEqual(said, []);
  assert.equal(pull.show(full(8)), false);
  assert.equal(book.song, louder);
  assert.match(said.at(-1)!, /more than Aster can play/);
  assert.equal(pull.show(louder), true);
  assert.equal(said.at(-1), "", "that goes once you've pulled it back");
  pull.drop();
  assert.equal(book.change(() => full(8)), false);
  assert.equal(book.song, before);
  assert.match(said.at(-1)!, /more than Aster can play/);
  assert.equal(browser.tab().book.song.things.length, before.things.length);
});

Deno.test("when there's no more room, what you had is still there, and the book says what isn't kept", () => {
  const browser = new Browser(), { book } = browser.tab();
  add(book, "First");
  assert.equal(book.unkept, undefined);
  browser.drawer.full = true;
  add(book, "Second");
  assert.equal(book.unkept, book.song);
  assert.deepEqual(names(book.song), ["First", "Second"]);
  assert.deepEqual(names(browser.tab().book.song), ["First"]);
  browser.drawer.full = false;
  add(book, "Third");
  assert.equal(book.unkept, undefined);
  assert.deepEqual(names(browser.tab().book.song), ["First", "Second", "Third"]);
});

Deno.test("a song there was no room for is kept as soon as there is, whichever you're at", () => {
  const browser = new Browser(), { book } = browser.tab(), other = browser.tab().book;
  add(other, "Big");
  browser.drawer.full = true;
  add(book, "First");
  const first = book.song, { place } = book;
  book.begin(emptySong());
  assert.equal(book.unkept, first);
  // Saving it makes it safe, until you change it again.
  book.filed(write(first));
  assert.equal(book.unkept, undefined);
  book.undo();
  assert.deepEqual(book.song, first);
  add(book, "Second");
  assert.equal(book.unkept, book.song);
  const second = book.song;
  book.begin(emptySong());

  browser.drawer.full = false;
  other.remove();
  book.follow();
  assert.equal(book.unkept, undefined);
  assert.equal(browser.drawer.getItem(place), write(second));
  assert.equal(book.song.things.length, 0);
});

Deno.test("the song you're at is the first to say it isn't kept, and any change makes the most of new room", () => {
  const browser = new Browser(), { book, own } = browser.tab();
  browser.drawer.full = true;
  add(book, "First");
  const { place, song: first } = book;
  book.begin(emptySong());
  add(book, "Second");
  assert.equal(book.unkept, book.song);
  browser.drawer.full = false;
  add(book, "Third");
  assert.equal(book.unkept, undefined);
  assert.equal(browser.drawer.getItem(place), write(first));

  // Which song a tab comes back to is only a convenience, so having no room for that is no loss.
  own.full = true;
  book.begin(emptySong());
  add(book, "Fourth");
  assert.equal(book.unkept, undefined);
});

Deno.test("a song there was no room for never goes over what another tab has done to it since", () => {
  const browser = new Browser(), { book, said } = browser.tab();
  add(book, "First");
  const other = browser.tab().book, { place } = book;
  browser.drawer.full = true;
  add(book, "Mine");
  const mine = book.song;
  book.begin(emptySong());
  browser.drawer.full = false;
  add(other, "Theirs");
  const theirs = browser.drawer.getItem(place);
  book.follow();
  assert.equal(browser.drawer.getItem(place), theirs);
  // There's room now, so yours is a song of its own beside theirs.
  assert.equal(book.unkept, undefined);
  const own = browser.tab().shelf.places().find((each) => each !== place)!;
  assert.equal(browser.drawer.getItem(own), write(mine));
  assert.match(said.join(), /New song was changed in another tab. Yours is now a song of its own/);

  // Going back to it gives you yours, and the menu still has theirs.
  book.undo();
  assert.equal(book.place, own);
  assert.deepEqual(names(book.song), ["First", "Mine"]);
  book.open(place);
  assert.deepEqual(names(book.song), ["First", "Theirs"]);
});

Deno.test("you carry on with yours if another tab changes the song while yours isn't kept", () => {
  const browser = new Browser(), { book, said, shelf } = browser.tab();
  add(book, "First");
  const other = browser.tab().book, { place } = book;
  browser.drawer.full = true;
  add(book, "Mine");
  add(book, "More");
  book.undo();
  browser.drawer.full = false;
  add(other, "Theirs");
  browser.drawer.full = true;
  book.follow();
  assert.deepEqual(names(book.song), ["First", "Mine"]);
  assert.match(said.join(), /a song of its own/);
  assert.equal(book.unkept, book.song);
  const unkept = new Map(book.songs.map(({ place, unkept }) => [place, unkept]));
  assert.deepEqual(unkept, new Map([[place, false], [book.place, true]]));

  const { place: own } = book;
  browser.drawer.full = false;
  book.redo();
  assert.equal(book.place, own);
  assert.deepEqual(names(browser.tab().book.song), ["First", "Mine", "More"]);
  assert.equal(shelf.places().length, 2);
  while (book.canUndo) book.undo();
  assert.notEqual(book.place, place);
  other.follow();
  assert.deepEqual(names(other.song), ["First", "Theirs"]);
});

Deno.test("a song there's no room for is in the menu as you left it, to go back to or be done with", () => {
  const browser = new Browser(), { book } = browser.tab();
  add(book, "First");
  const { place } = book;
  browser.drawer.full = true;
  add(book, "Second");
  book.begin(emptySong("Another"));
  add(book, "Third");
  assert.deepEqual(book.songs.map(({ name, unkept }) => [name, unkept]), [["Another", true], [
    "New song",
    true,
  ]]);
  book.open(place);
  assert.deepEqual(names(book.song), ["First", "Second"]);
  book.remove();
  assert.deepEqual(book.songs.map(({ name }) => name), ["Another"]);
  assert.deepEqual(names(book.unkept!), ["Third"]);
  book.filed(write(book.unkept!));
  assert.deepEqual(book.songs.map(({ unkept }) => unkept), [false]);
  book.undo();
  assert.deepEqual(names(book.song), ["First", "Second"]);

  // One you've undone your way out of is still there too.
  while (book.canUndo) book.undo();
  book.open(book.songs.find(({ name }) => name === "Another")!.place);
  book.remove();
  assert.deepEqual(book.songs.map(({ name }) => name).includes("Another"), false);
});

Deno.test("going back to a song another tab has just changed gives you theirs, and keeps yours beside it", () => {
  const browser = new Browser(), { book } = browser.tab();
  add(book, "First");
  const { place } = book, other = browser.tab().book;
  browser.drawer.full = true;
  add(book, "Mine");
  book.begin(emptySong("Another"));
  browser.drawer.full = false;
  add(other, "Theirs");
  // This tab hasn't heard about that yet.
  book.open(place);
  assert.deepEqual(names(book.song), ["First", "Theirs"]);
  book.follow();
  const all = browser.tab().book.songs.map(({ place }) => names(read(book.text(place)!)));
  assert.deepEqual(all.filter((each) => each.length), [["First", "Theirs"], ["First", "Mine"]]);
});

Deno.test("keeping what there was no room for leaves your songs in the order you changed them", () => {
  const browser = new Browser(), { book } = browser.tab(), other = browser.tab().book;
  other.begin(emptySong("Big"));
  add(other, "Much");
  add(book, "First");
  browser.drawer.full = true;
  add(book, "Second");
  browser.drawer.full = false;
  other.begin(emptySong("Later"));
  add(other, "Third");
  book.follow();
  assert.equal(book.unkept, undefined);
  assert.deepEqual(browser.tab().book.songs.map(({ name }) => name), ["Later", "New song", "Big"]);
  assert.deepEqual(names(browser.tab().book.song), ["Third"]);
});

Deno.test("opening the small song again goes to the one you have, and not to one you've changed", () => {
  const browser = new Browser(), { book } = browser.tab();
  browser.drawer.full = true;
  book.begin(firstLight());
  const { place } = book;
  book.begin(emptySong("Another"));
  book.begin(firstLight());
  assert.equal(book.place, place);
  add(book, "Mine");
  book.begin(firstLight());
  assert.notEqual(book.place, place);
  assert.equal(write(book.song), write(firstLight()));
});

Deno.test("a song in a file is safe for as long as it's just as it is there", () => {
  for (const lasts of [true, false]) {
    const drawer = new Drawer(), shelf = new Shelf(drawer, new Drawer(), lasts);
    const book = new Book(shelf, () => {}, (message) => assert.fail(message));
    book.restore();
    drawer.full = lasts;
    add(book, "First");
    book.filed(write(book.song));
    add(book, "Second");
    assert.equal(book.unkept, book.song);
    book.undo();
    assert.equal(book.unkept, undefined);
    book.begin(emptySong());
    book.undo();
    assert.equal(book.unkept, undefined);
    book.redo();
    add(book, "Third");
    assert.equal(book.unkept, book.song);
  }
});

Deno.test("the page hears about every song you see, and what it was before unless it's another one", () => {
  const heard: [string, number | null][] = [], shelf = new Shelf(new Drawer(), new Drawer());
  const book = new Book(
    shelf,
    ({ name }, before) => heard.push([name, before && names(before).length]),
    assert.fail,
  );
  const hears = (what: () => void) => {
    heard.length = 0;
    what();
    return heard.at(-1);
  };
  assert.deepEqual(hears(() => book.restore()), ["New song", null]);
  assert.deepEqual(hears(() => add(book, "First")), ["New song", 0]);
  assert.deepEqual(hears(() => book.begin(emptySong("Another"))), ["Another", null]);
  assert.deepEqual(hears(() => add(book, "Second")), ["Another", 0]);
  assert.deepEqual(hears(() => book.undo()), ["Another", 1]);
  assert.deepEqual(hears(() => book.undo()), ["New song", null]);
  assert.deepEqual(hears(() => book.redo()), ["Another", null]);
  assert.deepEqual(hears(() => book.open(shelf.places()[1]!)), ["New song", null]);
  assert.deepEqual(hears(() => book.remove()), ["New song", null]);
  assert.deepEqual(hears(() => book.undo()), ["New song", 0]);
});

Deno.test("a song there was no room for still says so once a newer Aster has its place", () => {
  const browser = new Browser(), { book } = browser.tab();
  add(book, "First");
  const text = browser.drawer.getItem(book.place)!;
  browser.drawer.full = true;
  add(book, "Second");
  browser.drawer.full = false;
  browser.drawer.setItem(book.place, text.replace('"version": 1', '"version": 1000'));
  browser.drawer.full = true;
  book.follow();
  assert.equal(book.unkept, book.song);
});

Deno.test("undoing your way back to a song keeps it as you see it, even if another tab had changed it", () => {
  const browser = new Browser(), { book } = browser.tab();
  add(book, "First");
  const { place } = book, other = browser.tab().book;
  book.begin(emptySong("Another"));
  add(other, "Theirs");
  book.open(place);
  assert.deepEqual(names(book.song), ["First", "Theirs"]);
  book.undo();
  book.undo();
  assert.deepEqual(names(book.song), ["First"]);
  assert.equal(browser.drawer.getItem(place), write(book.song));
});

Deno.test("when songs only last as long as the page, each says so until it's in a file", () => {
  const shelf = new Shelf(new Pocket(), new Pocket(), false);
  const book = new Book(shelf, () => {}, (message) => assert.fail(message));
  book.restore();
  assert.equal(book.unkept, undefined);
  add(book, "First");
  assert.equal(book.unkept, book.song);
  book.filed(write(book.song));
  assert.equal(book.unkept, undefined);
  add(book, "Second");
  assert.equal(book.unkept, book.song);
  book.remove();
  assert.equal(book.unkept, undefined);
});

Deno.test("a song there was no room for is still an undo away once you've started another", () => {
  const browser = new Browser(), { book } = browser.tab();
  browser.drawer.full = true;
  add(book, "First");
  book.begin(emptySong("Another"));
  book.undo();
  assert.deepEqual(names(book.song), ["First"]);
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
  const held = sing("Held")(one.book.song), draft = one.book.draft();
  draft.show(held);
  add(two.book, "Second");
  one.book.follow();
  assert.equal(one.book.song, held);
  draft.keep();
  assert.deepEqual(names(one.book.song), ["First", "Held"]);
  one.book.undo();
  assert.deepEqual(names(one.book.song), ["First", "Second"]);

  // If you put it down again instead, there's nothing left to wait for.
  const again = one.book.draft();
  again.show(sing("Held")(again.from));
  add(two.book, "Third");
  one.book.follow();
  again.drop();
  assert.deepEqual(names(one.book.song), names(two.book.song));
});

Deno.test("another tab's change puts away what you'd begun on the song before it", () => {
  const browser = new Browser(), one = browser.tab();
  add(one.book, "First");
  const two = browser.tab(), draft = one.book.draft();
  add(two.book, "Second");
  one.book.follow();
  assert.equal(draft.open, false);
  draft.show(sing("Late")(draft.from));
  draft.keep();
  assert.deepEqual(names(one.book.song), ["First", "Second"]);
});

Deno.test("only what began a change can keep it, and something else beginning ends it", () => {
  const { book } = new Browser().tab();
  add(book, "First");
  // A scroll that hasn't settled is yours, so it's kept before anything else begins.
  const scroll = book.draft("keep");
  scroll.show(sing("Louder")(scroll.song));
  const choice = book.draft();
  assert.deepEqual(names(choice.from), ["First", "Louder"]);
  choice.show(sing("Maybe")(choice.from));
  // It settles late, and that has nothing to do with the choice.
  scroll.keep();
  scroll.drop();
  assert.deepEqual(names(book.song), ["First", "Louder", "Maybe"]);
  assert.equal(choice.open, true);
  // A choice isn't yours until you keep it, whatever you do next.
  add(book, "Next");
  choice.keep();
  assert.deepEqual(names(book.song), ["First", "Louder", "Next"]);
  for (const left of [["First", "Louder"], ["First"]]) {
    book.draft().show(emptySong("Trying"));
    book.undo();
    assert.deepEqual(names(book.song), left);
  }
  book.draft().show(emptySong("Trying"));
  book.redo();
  assert.deepEqual(names(book.song), ["First", "Louder"]);
  book.draft().show(emptySong("Trying"));
  book.remove();
  book.undo();
  assert.deepEqual(names(book.song), ["First", "Louder"]);
  book.draft().show(emptySong("Trying"));
  book.begin(emptySong("Another"));
  book.undo();
  assert.deepEqual(names(book.song), ["First", "Louder"]);
  // Any other change comes after the scroll, and doesn't undo it.
  book.draft("keep").show(sing("Softer")(book.song));
  add(book, "Last");
  assert.deepEqual(names(book.song), ["First", "Louder", "Softer", "Last"]);

  // Going somewhere else keeps the scroll too, in the song it was in.
  const { place } = book;
  const goes = [() => book.begin(emptySong("Another")), () => book.open(place), () => book.remove()];
  for (const go of goes) {
    const at = names(book.song), more = book.draft("keep");
    more.show(sing("More")(more.from));
    go();
    assert.equal(more.show(sing("Late")(more.from)), false);
    assert.equal(more.keep(), false);
    book.undo();
    assert.deepEqual(names(book.song), [...at, "More"]);
    book.undo();
    assert.deepEqual(names(book.song), at);
    book.redo();
    book.redo();
  }
});

Deno.test("looking away keeps a scroll as far as it went, and what you're holding waits for you", () => {
  const browser = new Browser(), { book } = browser.tab();
  const held = book.draft();
  held.show(sing("Held")(held.from));
  book.leave();
  assert.equal(held.open, true);
  assert.equal(browser.tab().book.song.things.length, 0);
  assert.equal(held.keep(), true);
  const scroll = book.draft("keep");
  scroll.show(sing("Scrolled")(scroll.from));
  book.leave();
  assert.deepEqual(names(browser.tab().book.song), ["Held", "Scrolled"]);
  assert.equal(scroll.open, false);
});

Deno.test("what another tab does leaves you everything you could do again", () => {
  const browser = new Browser(), one = browser.tab();
  for (const name of ["First", "Second", "Third"]) add(one.book, name);
  one.book.undo();
  one.book.undo();
  const two = browser.tab();
  add(two.book, "Other");
  one.book.follow();
  assert.deepEqual(names(one.book.song), ["First", "Other"]);
  one.book.redo();
  assert.deepEqual(names(one.book.song), ["First", "Second"]);
  one.book.redo();
  assert.deepEqual(names(one.book.song), ["First", "Second", "Third"]);
  assert.ok(!one.book.canRedo);
  add(two.book, "Again");
  one.book.redo();
  assert.deepEqual(names(one.book.song), names(two.book.song));
});

Deno.test("undo looks at what another tab has done before it changes anything", () => {
  const browser = new Browser(), one = browser.tab();
  add(one.book, "First");
  add(one.book, "Second");
  const first = one.book.place, two = browser.tab();
  // Neither of these reached the first tab, as when it's asleep.
  add(two.book, "Third");
  one.book.undo();
  assert.deepEqual(names(one.book.song), ["First", "Second"]);
  one.book.redo();
  assert.deepEqual(names(one.book.song), ["First", "Second", "Third"]);

  one.book.begin(emptySong("Another"));
  add(one.book, "Elsewhere");
  two.book.follow();
  add(two.book, "Fourth");
  one.book.undo();
  one.book.undo();
  assert.equal(one.book.place, first);
  assert.deepEqual(names(one.book.song), ["First", "Second", "Third", "Fourth"]);
  one.book.undo();
  assert.deepEqual(names(one.book.song), ["First", "Second", "Third"]);
});

Deno.test("a tab that only follows remembers as many steps as one you work in", () => {
  const browser = new Browser(), one = browser.tab();
  add(one.book, "First");
  const two = browser.tab(),
    steps = ({ book }: typeof one) => {
      let count = 0;
      for (; book.canUndo; count++) book.undo();
      return count;
    };
  for (let tempo = 40; tempo < 220; tempo += 0.8) {
    two.book.change((song) => ({ ...song, tempo }));
    one.book.follow();
  }
  assert.equal(steps(one), steps(two));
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

  // Undo and redo stay in the song that's yours now.
  said.length = 0;
  const { place: own } = book;
  book.undo();
  book.undo();
  book.redo();
  assert.deepEqual(said, []);
  assert.equal(book.place, own);
  assert.deepEqual(names(browser.tab().book.song), ["First"]);
  assert.equal(browser.drawer.getItem(place), newer);
});

Deno.test("a song a newer Aster took over opens again as soon as you have that Aster", () => {
  const browser = new Browser(), one = browser.tab(), two = browser.tab();
  add(one.book, "First");
  const { place } = one.book;
  two.book.open(place);
  add(two.book, "Later");
  const text = browser.drawer.getItem(place)!;
  browser.drawer.setItem(place, text.replace('"version": 1', '"version": 1000'));
  one.book.follow();
  assert.match(one.said.join(), /song of its own/);
  assert.deepEqual(names(one.book.song), ["First"]);
  browser.drawer.setItem(place, text);
  assert.deepEqual(names(browser.tab(one.own).book.song), ["First", "Later"]);

  // Going back into it from another song gives you yours, kept somewhere of its own.
  const three = browser.tab();
  three.book.open(place);
  add(three.book, "Mine");
  three.book.begin(emptySong("Another"));
  const newer = browser.drawer.getItem(place)!.replace('"version": 1', '"version": 1000');
  browser.drawer.setItem(place, newer);
  three.book.undo();
  assert.deepEqual(names(browser.tab(three.own).book.song), ["First", "Later", "Mine"]);
  assert.equal(browser.drawer.getItem(place), newer);
});

Deno.test("whenever there's room and whenever there isn't, no melody goes without a word", () => {
  for (let seed = 1; seed <= 300; seed++) {
    let state = seed;
    const pick = (count: number) => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return Math.floor(state / 2 ** 32 * count);
    };
    const browser = new Browser(), tabs = Array.from({ length: 1 + pick(3) }, () => browser.tab().book);
    const made: string[] = [];
    // Each tab hears what the others did before you do anything else, and that can lead one of them to do more.
    const follow = () => [...tabs, ...tabs].forEach((book) => book.follow());
    for (let i = 0; i < 12; i++) {
      browser.drawer.full = pick(2) === 0;
      follow();
      const book = tabs[pick(tabs.length)]!, what = pick(6), { songs } = book;
      if (what < 3) {
        add(book, `Melody ${i}`);
        made.push(`Melody ${i}`);
      } else if (what === 3) book.begin(emptySong(`Song ${i}`));
      else if (songs.length) book.open(songs[pick(songs.length)]!.place);
      follow();
    }
    const safe = new Set(tabs[0]!.songs.flatMap(({ place }) => names(read(tabs[0]!.text(place)!))));
    for (const book of tabs) {
      for (let { unkept } = book; unkept; { unkept } = book) {
        names(unkept).forEach((each) => safe.add(each));
        book.filed(write(unkept));
      }
    }
    assert.deepEqual(made.filter((each) => !safe.has(each)), [], `lost from seed ${seed}`);
  }
});

Deno.test("whatever two tabs do, everything you kept is in the browser or an undo away", () => {
  for (let seed = 1; seed <= 100; seed++) {
    let state = seed;
    const pick = (count: number) => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return Math.floor(state / 2 ** 32 * count);
    };
    const browser = new Browser(), tabs = [browser.tab(), browser.tab()], kept = new Set<string>();
    for (let i = 0; i < 40; i++) {
      const { book, shelf } = tabs[pick(2)]!, what = pick(13);
      browser.drawer.full = seed % 2 === 0 && pick(3) === 0;
      if (what < 3) book.undo();
      else if (what < 5) book.redo();
      else if (what < 7) book.follow();
      // Anything new lets go of what you could do again, so do all that first.
      else while (book.canRedo) book.redo();
      if (what === 7) book.begin(emptySong(`Song ${i}`));
      else if (what === 8 && shelf.songs().length) {
        book.open(shelf.songs()[pick(shelf.songs().length)]!.place);
      } else if (what === 9) book.remove();
      else if (what > 9) {
        add(book, `Melody ${i}`);
        kept.add(write(book.song));
      }
      // What you see is what's kept, or else the book says it isn't.
      book.follow();
      const there = browser.drawer.getItem(book.place), here = write(book.song);
      assert.ok(
        there === here || there === null && !book.song.things.length || book.unkept,
        `what's kept isn't what you see, from seed ${seed}`,
      );
    }
    browser.drawer.full = false;
    for (const place of tabs[0]!.shelf.places()) kept.delete(browser.drawer.getItem(place)!);
    for (const { book } of tabs) {
      while (book.canRedo) {
        book.redo();
        kept.delete(write(book.song));
      }
      while (book.canUndo) {
        kept.delete(write(book.song));
        book.undo();
      }
      kept.delete(write(book.song));
    }
    assert.equal(kept.size, 0, `two tabs lost ${kept.size} of what was kept, from seed ${seed}`);
  }
});

Deno.test("undo remembers every song, and not all that was worked out from them", async () => {
  setFlagsFromString("--expose-gc");
  const tidy = runInNewContext("gc") as () => void;
  const notes = once((_: Song) => ({ list: [] })), made: WeakRef<object>[] = [];
  const pockets = [new Pocket(), new Pocket()] as const;
  const book = new Book(new Shelf(...pockets), (song) => made.push(new WeakRef(notes(song))), assert.fail);
  for (let i = 0; i < 20; i++) add(book, `m${i}`);
  // What you've only just made is never tidied away.
  await new Promise((done) => setTimeout(done));
  tidy();
  const left = made.filter((each) => each.deref()).length;
  assert(left <= 1, `${left} are still here`);
  for (let i = 0; i < 20; i++) book.undo();
  assert.deepEqual(names(book.song), []);
});

Deno.test("a scroll you haven't finished can be undone, and there's nothing left to redo", () => {
  const { book } = new Browser().tab();
  add(book, "First");
  add(book, "Second");
  book.undo();
  book.undo();
  assert.deepEqual([book.canUndo, book.canRedo], [false, true]);
  const before = book.song, draft = book.draft("keep");
  assert.deepEqual([book.canUndo, book.canRedo], [false, true], "it hasn't done anything yet");
  draft.show({ ...before, tempo: 91 });
  assert.deepEqual([book.canUndo, book.canRedo], [true, false]);
  book.undo();
  assert.deepEqual(book.song, before);
  const dropped = book.draft();
  dropped.show({ ...before, tempo: 92 });
  assert.equal(book.canUndo, false, "what you're only trying goes back by itself");
});
