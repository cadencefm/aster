// The song on the desk. A gesture tries changes freely and keeps at most one
// step of history. What you keep is saved in this browser straight away.
import { emptySong } from "./song/edit.ts";
import { read, write } from "./song/file.ts";
import type { Song } from "./song/model.ts";

const shelf = "aster:song", aside = "aster:song:unread";
const DEEPEST = 200;

export class Book {
  #song: Song;
  #kept: Song;
  #past: Song[] = [];
  #future: Song[] = [];
  readonly #onChange: (song: Song) => void;
  readonly #onError: (message: string) => void;

  constructor(onChange: (song: Song) => void, onError: (message: string) => void) {
    this.#onChange = onChange;
    this.#onError = onError;
    this.#song = this.#kept = emptySong();
  }

  /** Pick up where this browser left off. */
  restore(): void {
    const text = localStorage.getItem(shelf);
    if (text) {
      try {
        this.#song = this.#kept = read(text);
      } catch (error) {
        // Set the unreadable copy aside. The next save would write over it.
        localStorage.setItem(aside, text);
        this.#onError(error instanceof Error ? error.message : String(error));
        return this.#onChange(this.#song);
      }
    }
    this.#retrieve();
    this.#onChange(this.#song);
  }

  /** Bring back a song that was set aside, once it can be read. Undo returns to the one it takes over from. */
  #retrieve(): void {
    const text = localStorage.getItem(aside);
    if (!text) return;
    if (text === localStorage.getItem(shelf)) return localStorage.removeItem(aside);
    let song: Song;
    try {
      song = read(text);
    } catch {
      return;
    }
    if (this.#song.things.length) this.#past.push(this.#song);
    this.#settle(this.#song = song);
    if (localStorage.getItem(shelf) === write(song)) localStorage.removeItem(aside);
    this.#onError(
      this.canUndo
        ? "Here's the song Aster couldn't open before. Undo to go back to the other one."
        : "Here's the song Aster couldn't open before.",
    );
  }

  get song(): Song {
    return this.#song;
  }
  /** The song as it was before the gesture in progress. */
  get kept(): Song {
    return this.#kept;
  }
  get canUndo(): boolean {
    return this.#past.length > 0;
  }
  get canRedo(): boolean {
    return this.#future.length > 0;
  }

  /** Hear and see a change without keeping it. */
  attempt(song: Song): void {
    if (song === this.#song) return;
    this.#song = song;
    this.#onChange(song);
  }

  keep(song: Song = this.#song): void {
    this.#song = song;
    if (song !== this.#kept) {
      this.#past.push(this.#kept);
      if (this.#past.length > DEEPEST) this.#past.shift();
      this.#future = [];
      this.#settle(song);
    }
    this.#onChange(song);
  }

  drop(): void {
    this.attempt(this.#kept);
  }

  undo(): void {
    this.#step(this.#past, this.#future);
  }
  redo(): void {
    this.#step(this.#future, this.#past);
  }

  #step(from: Song[], to: Song[]): void {
    const song = from.pop();
    if (!song) return;
    to.push(this.#kept);
    this.#settle(song);
    this.#onChange(this.#song = song);
  }

  #settle(song: Song): void {
    this.#kept = song;
    try {
      localStorage.setItem(shelf, write(song));
    } catch {
      this.#onError("This browser couldn't save the song. Save it to a file before you close the page.");
    }
  }
}
