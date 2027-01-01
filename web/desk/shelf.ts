// Where your songs are kept in this browser. Each has a place of its own, so starting
// or opening one never writes over another.

import { read } from "../song/file.ts";
import { isRecord } from "../song/records.ts";
import { whyOf } from "../why.ts";

/** Every place that starts like this holds one song, just as it would be in a file. */
const PLACE = "aster:song",
  WHEN = "aster:when",
  HERE = "aster:here",
  CLOSENESS = "aster:closeness",
  PORTS = "aster:ports";

/** A song that's in this browser. */
export interface Shelved {
  readonly place: string;
  /** Null if Aster can't tell. */
  readonly name: string | null;
  /** Why it can't be opened, if it can't. */
  readonly wrong: string | null;
  /** When you last changed it, in milliseconds, or 0 if that isn't known. */
  readonly when: number;
}

/** What to call a song that may not say. */
export const called = ({ name }: Pick<Shelved, "name">) => name ?? "A song Aster can't read";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

/** Keeps things for as long as the page is open, when a browser won't keep them any longer. */
export class Pocket implements Store {
  readonly #all = new Map<string, string>();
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
    this.#all.set(key, value);
  }
  removeItem(key: string): void {
    this.#all.delete(key);
  }
}

/** What a song is called, and what's wrong with it if anything is. */
function look(text: string): Pick<Shelved, "name" | "wrong"> {
  try {
    return { name: read(text).name, wrong: null };
  } catch (error) {
    const { name } = parsed(text);
    return { name: typeof name === "string" ? name : null, wrong: whyOf(error) };
  }
}

function parsed(text: string | null): Readonly<Record<string, unknown>> {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
}

export class Shelf {
  readonly #songs: Store;
  readonly #tab: Store;
  /** What each song is called, for as long as it says the same, because reading a big one takes a moment. */
  readonly #looked = new Map<
    string,
    { readonly text: string; readonly is: Pick<Shelved, "name" | "wrong"> }
  >();
  /** Whether songs are still here after you close the page. */
  readonly lasts: boolean;

  /** Songs are shared by every tab. Which one is open is up to each. */
  constructor(songs: Store, tab: Store, lasts = true) {
    this.#songs = songs;
    this.#tab = tab;
    this.lasts = lasts;
  }

  /** The songs in this browser. Some people set theirs to keep nothing, and only asking is an error then. */
  static ofBrowser(): Shelf {
    try {
      return new Shelf(localStorage, sessionStorage);
    } catch {
      return new Shelf(new Pocket(), new Pocket(), false);
    }
  }

  /** Every place with a song in it, with the one you changed last first. */
  places(): string[] {
    const keys = Array.from({ length: this.#songs.length }, (_, i) => this.#songs.key(i)!);
    const when = this.#when();
    return keys.filter((key) => key.startsWith(PLACE)).toSorted((a, b) => when(b) - when(a));
  }

  songs(): Shelved[] {
    const when = this.#when();
    return this.places().map((place) => {
      const text = this.read(place)!;
      let known = this.#looked.get(place);
      if (known?.text !== text) this.#looked.set(place, known = { text, is: look(text) });
      return { place, ...known.is, when: when(place) };
    });
  }

  #when(): (place: string) => number {
    const when = parsed(this.#songs.getItem(WHEN));
    return (place) => typeof when[place] === "number" ? when[place] : 0;
  }

  /** The place this tab was at, or else the one you changed last. */
  get here(): string | undefined {
    return this.#tab.getItem(HERE) ?? this.places()[0];
  }
  set here(place: string) {
    try {
      this.#tab.setItem(HERE, place);
    } catch {
      // The song is safe. All that's lost is which one this tab comes back to.
    }
  }

  /** How close you like to be to a ring, where 1 is as it comes. */
  get closeness(): number {
    return Number(this.#songs.getItem(CLOSENESS)) || 1;
  }
  set closeness(closeness: number) {
    try {
      this.#songs.setItem(CLOSENESS, String(closeness));
    } catch {
      // It starts as it comes next time.
    }
  }

  /** Which MIDI ports you've turned on or off, by their names. */
  get ports(): Readonly<Record<string, boolean>> {
    const ports = Object.entries(parsed(this.#songs.getItem(PORTS)));
    return Object.fromEntries(
      ports.filter((each): each is [string, boolean] => typeof each[1] === "boolean"),
    );
  }
  set ports(ports: Readonly<Record<string, boolean>>) {
    try {
      this.#songs.setItem(PORTS, JSON.stringify(ports));
    } catch {
      // They're as they come next time.
    }
  }

  /** A place no other tab could pick as well. */
  fresh(): string {
    return `${PLACE}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }

  read(place: string): string | null {
    return this.#songs.getItem(place);
  }

  /** The time now, or later if a song here says it's from later than that. Someone may have set the clock back. */
  now(): number {
    const [latest] = this.places();
    return Math.max(Date.now(), latest === undefined ? 0 : this.#when()(latest) + 1);
  }

  /** Put a song in its place, or leave nothing there. This fails if the browser has no more room. */
  write(place: string, text: string | null, when: number): void {
    if (text === null) return this.#songs.removeItem(place);
    this.#songs.setItem(place, text);
    const before = this.#when();
    const all = { ...Object.fromEntries(this.places().map((each) => [each, before(each)])), [place]: when };
    try {
      this.#songs.setItem(WHEN, JSON.stringify(all));
    } catch {
      // The song is safe. All that's lost is its place in the order.
    }
  }
}
