// What you're working on and where you are in it. Everything in the sky and on the page shares one
// of these. It knows nothing about the page it's on, so it's the same in a test.
import { choose, isWritten, nothing } from "../sky/chosen.ts";
import { taking } from "../sky/taking.ts";
import { strikes } from "../song/strikes.ts";
import { spotAt } from "../song/visits.ts";
import { Book } from "./book.ts";
import type { Player } from "../sound/player.ts";
import { CORE, find, type Id, type Song, type Where } from "../song/model.ts";
import type { Layout } from "../sky/layout.ts";
import { blank, keepUp, type Look } from "../sky/look.ts";
import { writtenIn } from "../sky/ring.ts";
import type { ByHand } from "../song/byhand.ts";
import type { Made } from "../song/things.ts";
import { whyOf } from "../why.ts";
import { Choosing } from "./choosing.ts";
import { Listening } from "./listening.ts";
import { Piano } from "./piano.ts";
import type { Shelf } from "./shelf.ts";

/** How many rings back you can go. */
const DEEPEST = 24;

/** Where in a ring to go to. */
interface Inside {
  readonly item?: number;
  readonly visit?: number | null;
}

/** What the desk tells the page it's on. */
export interface Page {
  /** You're about to be somewhere else, so whatever you're typing is finished. */
  leaving(): void;
  /** The song changed, or it's another song altogether. */
  changed(another: boolean): void;
  say(message: string): void;
  /** Something on screen changed without the song changing. */
  refresh(): void;
}

export class Desk {
  readonly look: Look = blank();
  readonly layout: Layout;
  readonly book: Book;
  /** What's playing. To play something by hand, use `hear` or `preview`. */
  readonly player: Pick<Player, "stopped" | "what" | "position" | "seek">;
  readonly listening: Listening;
  readonly choosing: Choosing;
  readonly piano: Piano;
  readonly #player: Player;
  readonly #page: Page;
  readonly #shelf: Shelf;
  /** The rings you came through, so you can go back the way you came. */
  #trail: { readonly id: Where; readonly visit: number | null }[] = [];

  constructor(shelf: Shelf, layout: Layout, player: Player, page: Page) {
    this.layout = layout;
    this.player = this.#player = player;
    this.#page = page;
    this.#shelf = shelf;
    layout.closeness = shelf.closeness;
    this.book = new Book(shelf, (song, before) => this.#changed(song, before), (why) => this.say(why));
    this.listening = new Listening(this, player);
    this.choosing = new Choosing(this, this.listening);
    this.piano = new Piano(this, player);
  }

  // ---- Where you are ------------------------------------------------------

  /** Go to a ring, or step back to the whole sky with null. */
  go(id: Where | null, inside: Inside = {}): void {
    const { near, visit } = this.look;
    if (near && near !== id && id !== null) {
      this.#trail.push({ id: near, visit });
      if (this.#trail.length > DEEPEST) this.#trail.shift();
    }
    this.layout.go(id);
    this.#arrive(id, inside);
  }

  /** Moving the view can take you to a ring, or away from the one you were at. */
  follow(): void {
    if (this.layout.near !== this.look.near) this.#arrive(this.layout.near);
  }

  #arrive(id: Where | null, { item, visit }: Inside = {}): void {
    const { look, book } = this;
    this.#page.leaving();
    this.close();
    if (id === null) this.#trail = [];
    const near = find(book.song, id);
    if (look.written?.id !== id) {
      look.written = near ? { id: near.id, range: writtenIn(book.song, near) } : null;
    }
    look.near = id;
    look.item = item ?? null;
    look.bar = 0;
    look.chosen = nothing;
    look.visit = visit ?? null;
    look.spot = id === null && !book.song.things.length ? { x: 0, y: 0 } : null;
    look.hover = null;
    if (id === CORE) look.item ??= spotAt(book.song, this.#player.place)?.index ?? 0;
    if (this.#player.stopped) this.#player.home();
    this.piano.arrive();
    this.refresh();
  }

  /** The ring you were at before this one. */
  get came(): Where | null {
    return this.#trail.at(-1)?.id ?? null;
  }

  /** Put away what's open or chosen, then go back the way you came. */
  back(): void {
    const { look } = this;
    if (this.choosing.open) return this.close();
    if (look.item !== null && look.near !== CORE) {
      look.item = null;
      return this.refresh();
    }
    if (look.chosen.notes.length) return this.#letGo();
    const from = this.#trail.pop();
    if (!from || !this.#there(from.id)) return this.out();
    this.layout.go(from.id);
    this.#arrive(from.id, { visit: from.visit });
  }

  /** From a ring to the sky, then from part of the sky to all of it. */
  out(): void {
    const { look } = this;
    if (look.chosen.notes.length) return this.#letGo();
    if (look.near) return this.go(null);
    if (!look.spot || !this.book.song.things.length) return this.fit();
    look.spot = null;
    this.refresh();
  }

  /** Put the view back where it was before you moved it. */
  fit(): void {
    this.layout.fit();
    this.refresh();
  }

  /** You're looking at something else now, and may not be back. */
  leave(): void {
    this.book.leave();
    this.#shelf.closeness = this.layout.closeness;
  }

  #there(id: Where): boolean {
    return id === CORE ? this.book.song.visits.length > 0 : find(this.book.song, id) !== undefined;
  }

  // ---- What you've chosen -------------------------------------------------

  /** Choose every note in the ring you're at. */
  chooseAll(): void {
    const { look, layout, book: { song } } = this, thing = find(song, look.near);
    if (isWritten(thing) && layout.within(thing.id)) {
      look.chosen = choose(song, thing, strikes(song, thing.id));
    }
    this.refresh();
  }

  #letGo(): void {
    this.look.chosen = nothing;
    this.refresh();
  }

  /** Put the choices away and leave the song as it was. */
  close(): void {
    this.choosing.close();
  }

  // ---- Changing the song --------------------------------------------------

  /** Keep a change. A change that can't be made says why, leaves the song alone and gives false. */
  keep(change: (song: Song) => Song): boolean {
    try {
      return this.book.change(change);
    } catch (error) {
      this.say(whyOf(error));
      return false;
    }
  }

  /** Make something and go to it. */
  make(change: (song: Song) => Made): void {
    let made: Id | null = null;
    const kept = this.keep((song) => {
      const result = change(song);
      made = result.id;
      return result.song;
    });
    if (kept) this.go(made);
  }

  /** Take away what you have here, or say why it stays. */
  take(): void {
    const what = taking(this);
    if (what && "act" in what) what.act();
    else if (what) this.say(what.stays);
  }

  undo(): void {
    this.#travel("undo");
  }
  redo(): void {
    this.#travel("redo");
  }

  /** Chosen notes stay chosen, but the stretch of rim you chose may not be where they are any more. */
  #travel(way: "undo" | "redo"): void {
    this.look.chosen = { ...this.look.chosen, slice: null };
    // What was said was about the song as it is now.
    this.say("");
    this.book[way]();
  }

  /** What you see changed. Without a song before it, it's a different song, so look at all of it from its start. */
  #changed(song: Song, before: Song | null): void {
    const { look } = this;
    if (!before) {
      this.piano.leave();
      this.#player.leave();
      this.layout.reset();
      this.go(null);
    }
    this.choosing.keepUp();
    if (look.near && !this.#there(look.near)) this.go(null);
    if (before) keepUp(look, song, before);
    // With choices open you're trying one after another, so each makes way for the next.
    this.#player.load(song, this.choosing.open ? "cut" : "ring");
    this.piano.follow(song);
    this.#page.changed(before === null);
    this.refresh();
  }

  // ---- What you hear and what you're told ---------------------------------

  /** Play something by hand, whether or not anything else is playing. */
  hear(notes: ByHand | undefined): void {
    if (notes) this.#player.byHand(notes);
  }

  /** Hear what you've just changed. While something plays, you hear the change in that. */
  preview(notes: ByHand | undefined): void {
    if (this.#player.stopped && !(notes && this.piano.holds(notes))) this.hear(notes);
  }

  say(message: string): void {
    this.#page.say(message);
  }

  /** Something on screen changed without the song changing. */
  refresh(): void {
    this.#page.refresh();
  }
}
