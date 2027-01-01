// The song on the desk. A gesture tries changes freely and keeps at most one
// step of history. What you keep is saved in this browser straight away.
import type { Kept, Shelf } from "./shelf.ts";
import { emptySong, isNamed } from "./song/edit.ts";
import { read, write } from "./song/file.ts";
import { limits, type Song } from "./song/model.ts";
import { busiest } from "./song/play.ts";

const DEEPEST = 200;

/** A song as it was, and the place it's kept. Undo can go back to a different song. */
interface Step {
  readonly place: string;
  readonly song: Song;
  /** What was in that place. */
  readonly seen: string | null;
}

/** What's kept of a song. There's nothing to keep of an empty sky you haven't changed or named. */
function textOf(song: Song): string | null {
  const text = write(song);
  return !song.things.length && !isNamed(song) && text === write(emptySong(song.name)) ? null : text;
}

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
    if (song === this.#song || !this.#fits(song)) return;
    this.#song = song;
    this.#onChange(song);
  }

  keep(song: Song = this.#song): void {
    if (song !== this.#kept) {
      if (!this.#fits(song)) return this.drop();
      let text: string | null;
      try {
        text = textOf(song);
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
      this.#settle(song, text);
    }
    this.#song = song;
    this.#onChange(song);
  }

  drop(): void {
    this.attempt(this.#kept);
    this.follow();
  }

  /** Take this song out of the browser. That leaves an empty sky, and undo brings the song back. */
  remove(): void {
    this.#meet();
    this.#remember();
    this.#settle(emptySong());
    this.#onChange(this.#song = this.#kept);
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
    if (this.#shelf.read(place) === null) throw new Error("That song isn't here any more.");
    const from = this.#here();
    this.#enter(place);
    this.#remember(from);
    this.#onChange(this.#song);
  }

  undo(): void {
    this.#step("back");
  }
  redo(): void {
    this.#step("on");
  }

  /** Follow what another tab did to this song. In the middle of a gesture, that waits until you keep it. */
  follow(): void {
    if (this.#song !== this.#kept || !this.#meet()) return;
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
      // Everything you did to it is yours. Nothing says this tab is there until you've kept
      // something, so if you reload to get the newer Aster, it's the newer song that opens.
      const place = this.#shelf.fresh();
      const moved = (step: Step) => step.place === this.#place ? { ...step, place } : step;
      this.#past = this.#past.map(moved);
      this.#future = this.#future.map(moved);
      this.#place = place;
      this.#seen = null;
      return false;
    }
    this.#push(this.#here());
    this.#kept = song;
    this.#seen = text;
    return true;
  }

  /** One pull can turn a few notes into millions, so that stops before anything tries to play them. */
  #fits(song: Song): boolean {
    const fits = busiest(song) <= limits.plays;
    if (!fits) this.#onError("That's more notes than Aster can play.");
    return fits;
  }

  #here(): Step {
    return { place: this.#place, song: this.#kept, seen: this.#seen };
  }

  #push(step: Step): void {
    this.#past.push(step);
    if (this.#past.length > DEEPEST) this.#past.shift();
  }

  /** You're about to do something new, so what you could do again goes. */
  #remember(step = this.#here()): void {
    this.#push(step);
    this.#future = [];
  }

  #enter(place: string): void {
    const text = this.#shelf.read(place);
    this.#song = this.#kept = text === null ? emptySong() : read(text);
    this.#seen = text;
    this.#place = this.#shelf.here = place;
  }

  #step(way: "back" | "on"): void {
    this.#meet();
    const step = (way === "back" ? this.#past : this.#future).pop();
    if (step) {
      if (way === "back") this.#future.push(this.#here());
      else this.#push(this.#here());
      if (step.place === this.#place) this.#settle(step.song);
      else this.#return(step);
    }
    this.#onChange(this.#song = this.#kept);
  }

  /** Go back to a different song, as it was or as another tab has left it since. */
  #return({ place, song, seen }: Step): void {
    this.#place = place;
    this.#kept = song;
    this.#seen = seen;
    this.#meet();
    if (this.#place === place) this.#shelf.here = place;
    // A newer Aster has that place, so this is a song of its own now.
    else this.#settle(song);
  }

  #settle(song: Song, text = textOf(song)): void {
    this.#kept = song;
    try {
      this.#shelf.write(this.#place, text);
      this.#shelf.here = this.#place;
      this.#seen = text;
    } catch {
      this.#onError("This browser couldn't save the song. Save it to a file before you close the page.");
    }
  }
}
