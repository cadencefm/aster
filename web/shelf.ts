// Where your songs are kept in this browser. Each has a place of its own, so starting
// or opening one never writes over another.

/** Every place that starts like this holds one song, just as it would be in a file. */
const PLACE = "aster:song", WHEN = "aster:when", HERE = "aster:here";

export interface Kept {
  readonly place: string;
  /** Null if Aster can't tell. */
  readonly name: string | null;
  /** When you last changed it, in milliseconds, or 0 if that isn't known. */
  readonly when: number;
}

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;

function parsed(text: string | null): Record<string, unknown> {
  try {
    const value: unknown = JSON.parse(text ?? "");
    return typeof value === "object" && value !== null ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

export class Shelf {
  readonly #songs: Store;
  readonly #tab: Store;

  /** Songs are shared by every tab. Which one is open is up to each. */
  constructor(songs: Store, tab: Store) {
    this.#songs = songs;
    this.#tab = tab;
  }

  /** Every place with a song in it, with the one you changed last first. */
  places(): string[] {
    const keys = Array.from({ length: this.#songs.length }, (_, i) => this.#songs.key(i)!);
    const when = this.#when();
    return keys.filter((key) => key.startsWith(PLACE)).toSorted((a, b) => when(b) - when(a));
  }

  songs(): Kept[] {
    const when = this.#when();
    return this.places().map((place) => {
      const { name } = parsed(this.read(place));
      return { place, name: typeof name === "string" ? name : null, when: when(place) };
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
    this.#tab.setItem(HERE, place);
  }

  /** A place no other tab could pick as well. */
  fresh(): string {
    return `${PLACE}:${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  }

  read(place: string): string | null {
    return this.#songs.getItem(place);
  }

  /** Put a song in its place, or leave nothing there. This fails if the browser has no more room. */
  write(place: string, text: string | null): void {
    if (text === null) return this.#songs.removeItem(place);
    this.#songs.setItem(place, text);
    const when = this.#when(), places = this.places();
    // This is the latest, whatever the clock says. Someone may have set it back.
    const now = Math.max(Date.now(), when(places[0]!) + 1);
    const all = { ...Object.fromEntries(places.map((each) => [each, when(each)])), [place]: now };
    try {
      this.#songs.setItem(WHEN, JSON.stringify(all));
    } catch {
      // The song is safe. All that's lost is its place in the order.
    }
  }
}
