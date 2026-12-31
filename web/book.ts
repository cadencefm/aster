// The song on the desk. A gesture tries changes freely and keeps at most one
// step of history. What you keep is saved in this browser straight away.
import type { Kept, Shelf } from "./shelf.ts";
import { emptySong } from "./song/edit.ts";
import { read, write } from "./song/file.ts";
import type { Song } from "./song/model.ts";

const DEEPEST = 200;

/** A song as it was, and the place it's kept. Undo can go back to a different song. */
interface Step {
  readonly place: string;
  readonly song: Song;
}

/** What's kept of a song. There's nothing to keep of an empty sky. */
const textOf = (song: Song) => song.things.length ? write(song) : null;

export class Book {
  readonly #shelf: Shelf;
  #song: Song;
  #kept: Song;
  #place: string;
  /** What was in this place when we last looked. If it's something else, another tab put it there. */
  #seen: string | null = null;
  #past: Step[] = [];
  #future: Step[] = [];
  readonly #onChange: (song: Song) => void;
  readonly #onError: (message: string) => void;

  constructor(shelf: Shelf, onChange: (song: Song) => void, onError: (message: string) => void) {
    this.#shelf = shelf;
    this.#onChange = onChange;
    this.#onError = onError;
    this.#place = shelf.fresh();
    this.#song = this.#kept = emptySong();
  }

  /** Pick up where this tab left off. A song that can't be read stays where it is, and you start another. */
  restore(): void {
    const { here } = this.#shelf;
    try {
      if (here !== undefined) this.#enter(here);
    } catch (error) {
      this.#onError(error instanceof Error ? error.message : String(error));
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
  /** Where this song is kept. It's the same place for as long as it's the same song. */
  get place(): string {
    return this.#place;
  }
  /** Every song in this browser, with the one you changed last first. */
  get songs(): readonly Kept[] {
    return this.#shelf.songs();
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
    if (song !== this.#kept) {
      try {
        read(write(song));
      } catch (error) {
        // A mistake of ours. It costs you this one change, and not the song.
        console.error(error);
        this.#onError(
          "Aster couldn't keep that, because the song wouldn't open again. It's back to how it was.",
        );
        return this.drop();
      }
      this.#meet();
      this.#remember();
      this.#settle(song);
    }
    this.#song = song;
    this.#onChange(song);
  }

  drop(): void {
    this.attempt(this.#kept);
  }

  /** Start a song in a place of its own. One that's here already, just as it is, isn't kept twice. */
  begin(song: Song): void {
    const text = textOf(song);
    const already = text === null
      ? undefined
      : this.#shelf.places().find((each) => this.#shelf.read(each) === text);
    if (already !== undefined) return this.open(already);
    this.#remember();
    this.#place = this.#shelf.fresh();
    this.#seen = null;
    this.#settle(song);
    this.#onChange(this.#song = song);
  }

  /** Go to a song you have. If it can't be read, you stay where you are. */
  open(place: string): void {
    if (place === this.#place) return;
    const from = { place: this.#place, song: this.#kept };
    this.#enter(place);
    this.#remember(from);
    this.#onChange(this.#song);
  }

  undo(): void {
    this.#step(this.#past, this.#future);
  }
  redo(): void {
    this.#step(this.#future, this.#past);
  }

  /** Follow what another tab did to this song. In the middle of a gesture, that waits until you keep it. */
  follow(): void {
    if (this.#song !== this.#kept || !this.#meet()) return;
    this.#future = [];
    this.#onChange(this.#song = this.#kept);
  }

  /** Make what another tab left here the latest step, so nothing either of you did is lost. */
  #meet(): boolean {
    const text = this.#shelf.read(this.#place);
    if (text === this.#seen) return false;
    let song: Song;
    try {
      song = text === null ? emptySong() : read(text);
    } catch {
      this.#onError(
        "A newer Aster changed this song in another tab. What you do here is now a song of its own.",
      );
      this.#place = this.#shelf.here = this.#shelf.fresh();
      this.#seen = null;
      return false;
    }
    this.#past.push({ place: this.#place, song: this.#kept });
    this.#kept = song;
    this.#seen = text;
    return true;
  }

  #remember(step: Step = { place: this.#place, song: this.#kept }): void {
    this.#past.push(step);
    if (this.#past.length > DEEPEST) this.#past.shift();
    this.#future = [];
  }

  #enter(place: string): void {
    const text = this.#shelf.read(place);
    this.#song = this.#kept = text === null ? emptySong() : read(text);
    this.#seen = text;
    this.#place = this.#shelf.here = place;
  }

  #step(from: Step[], to: Step[]): void {
    this.#meet();
    const step = from.pop();
    if (!step) return;
    to.push({ place: this.#place, song: this.#kept });
    if (step.place === this.#place) this.#settle(step.song);
    else {
      this.#place = this.#shelf.here = step.place;
      this.#kept = step.song;
      this.#seen = textOf(step.song);
      this.#meet();
    }
    this.#onChange(this.#song = this.#kept);
  }

  #settle(song: Song): void {
    this.#kept = song;
    const text = textOf(song);
    try {
      this.#shelf.write(this.#place, text);
      this.#shelf.here = this.#place;
      this.#seen = text;
    } catch {
      this.#onError("This browser couldn't save the song. Save it to a file before you close the page.");
    }
  }
}
