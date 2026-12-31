// The song on the desk. A gesture tries changes freely and keeps at most one
// step of history. What you keep is saved in this browser straight away.
import { emptySong } from "./song/edit.ts";
import { read, write } from "./song/file.ts";
import type { Song } from "./song/model.ts";

const shelf = "aster:song";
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
        localStorage.setItem(`${shelf}:unread`, text);
        this.#onError(error instanceof Error ? error.message : String(error));
      }
    }
    this.#onChange(this.#song);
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
