// The song on the desk. Whatever tries a change holds a draft of it, and keeps at most one step of
// history. What you keep is saved in this browser straight away.
import type { Shelf } from "./shelf.ts";
import { emptySong, isNamed } from "./song/edit.ts";
import { read, write } from "./song/file.ts";
import { limits, type Song } from "./song/model.ts";
import { busiest } from "./song/play.ts";

const DEEPEST = 200;

/** A song as it was, and the place it's kept. Undo can go back to a different song. */
interface Step {
  readonly place: string;
  readonly song: Song;
}

/** A song, just as it's kept. An empty sky has no text, because there's nothing of it to keep. */
interface Written {
  readonly song: Song;
  readonly text: string | null;
}

/** A song the browser wouldn't keep. */
interface Loose extends Written {
  /** What was in its place. Anything else there now is newer, and this can't go over it. */
  readonly over: Written | undefined;
  /** Whether you've saved it to a file, so it's safe there. */
  readonly filed: boolean;
}

/** A change you're trying. Only what began it can keep it, and it's over once something else begins. */
export interface Draft {
  /** The song as it was before. */
  readonly from: Song;
  /** The song as you have it now. */
  readonly song: Song;
  /** Whether it can still be changed and kept. Once it's over, asking does nothing. */
  readonly open: boolean;
  /** Hear and see a change without keeping it. */
  show(song: Song): void;
  keep(song?: Song): void;
  drop(): void;
}

/** What's kept of a song. There's nothing to keep of an empty sky you haven't changed or named. */
function textOf(song: Song): string | null {
  const text = write(song);
  return !song.things.length && !isNamed(song) && text === write(emptySong(song.name)) ? null : text;
}

export class Book {
  readonly #shelf: Shelf;
  #kept: Song;
  /** What's being tried, and what becomes of it if something else begins first. */
  #trying: { song: Song; readonly left: "keep" | "drop" } | null = null;
  #place: string;
  /** What was in each place when we last looked. If it's something else, another tab put it there. */
  readonly #seen = new Map<string, Written>();
  /** The latest of each song that's only in this page, by the place it would be kept. */
  readonly #loose = new Map<string, Loose>();
  #past: Step[] = [];
  #future: Step[] = [];
  readonly #onChange: (song: Song) => void;
  readonly #onError: (message: string) => void;

  constructor(shelf: Shelf, onChange: (song: Song) => void, onError: (message: string) => void) {
    this.#shelf = shelf;
    this.#onChange = onChange;
    this.#onError = onError;
    this.#place = shelf.fresh();
    this.#kept = emptySong();
  }

  /** Pick up where this tab left off. A song that can't be read stays where it is, and you start another. */
  restore(): void {
    const { here } = this.#shelf;
    try {
      if (here !== undefined) this.#enter(here);
    } catch (error) {
      this.#onError(error instanceof Error ? error.message : String(error));
    }
    this.#onChange(this.#kept);
  }

  /** The song as you see and hear it, with whatever you're trying. */
  get song(): Song {
    return this.#trying?.song ?? this.#kept;
  }
  /** Where this song is kept. It's the same place for as long as it's the same song. */
  get place(): string {
    return this.#place;
  }
  /** A song you'd lose if you closed the page: this one, or one you've been at since you opened it. */
  get unkept(): Song | undefined {
    const here = this.#loose.get(this.#place);
    return [...here ? [here] : [], ...this.#loose.values()].find(({ filed }) => !filed)?.song;
  }
  get canUndo(): boolean {
    return this.#past.length > 0;
  }
  get canRedo(): boolean {
    return this.#future.length > 0;
  }

  /** Begin trying something. If something else begins before you've kept it, `left` says what becomes of it. */
  draft(left: "keep" | "drop" = "drop"): Draft {
    this.finish();
    const from = this.#kept, trying = { song: from, left }, open = () => this.#trying === trying;
    this.#trying = trying;
    return {
      from,
      get song() {
        return trying.song;
      },
      get open() {
        return open();
      },
      show: (song) => {
        if (!open() || song === trying.song || !this.#fits(song)) return;
        this.#onChange(trying.song = song);
      },
      keep: (song = trying.song) => {
        if (open()) this.#keep(song);
      },
      drop: () => {
        if (open()) this.#keep(from);
      },
    };
  }

  /** Finish whatever is being tried, because something else is about to begin. */
  finish(): void {
    if (this.#trying) this.#keep(this.#trying.left === "keep" ? this.#trying.song : this.#kept);
  }

  /** Change the song for good. */
  change(to: (song: Song) => Song): void {
    this.finish();
    this.#keep(to(this.#kept));
  }

  /** You've saved this song to a file, so it's safe whatever becomes of this page. */
  filed(song: Song): void {
    for (const [place, each] of this.#loose) {
      if (each.song === song) this.#loose.set(place, { ...each, filed: true });
    }
  }

  /** Take this song out of the browser. That leaves an empty sky, and undo brings the song back. */
  remove(): void {
    this.finish();
    this.#meet();
    this.#remember();
    this.#settle(emptySong());
    this.#onChange(this.#kept);
  }

  /** Start a song in a place of its own. One that's here already, just as it is, isn't kept twice. */
  begin(song: Song): void {
    this.finish();
    const text = textOf(song);
    const already = text === null
      ? undefined
      : this.#shelf.places().find((each) => this.#shelf.read(each) === text);
    if (already !== undefined) return this.open(already);
    this.#remember();
    this.#place = this.#shelf.fresh();
    this.#settle(song);
    this.#onChange(this.#kept);
  }

  /** Go to a song you have. If it can't be read, you stay where you are. */
  open(place: string): void {
    if (place === this.#place) return;
    if (this.#shelf.read(place) === null) throw new Error("That song isn't here any more.");
    this.finish();
    const from = this.#here();
    this.#enter(place);
    this.#remember(from);
    this.#onChange(this.#kept);
  }

  undo(): void {
    this.#step("back");
  }
  redo(): void {
    this.#step("on");
  }

  /** Follow what another tab did to this song. If you're in the middle of changing it, that waits. */
  follow(): void {
    // It may have made room as well.
    const gathered = this.#gather();
    if (this.song !== this.#kept || !this.#meet() && !gathered) return;
    this.#trying = null;
    this.#onChange(this.#kept);
  }

  /** Make this the song, unless it can't be kept. Either way, nothing is being tried any more. */
  #keep(song: Song): void {
    this.#trying = null;
    const text = song === this.#kept ? undefined : this.#written(song);
    this.#meet();
    if (text !== undefined) {
      this.#remember();
      this.#settle(song, text);
    }
    this.#onChange(this.#kept);
  }

  /** What to keep of a song. If it can't be kept, this says why and gives nothing. */
  #written(song: Song): string | null | undefined {
    if (!this.#fits(song)) return undefined;
    try {
      return textOf(song);
    } catch (error) {
      // A mistake of ours. It costs you this one change, and not the song.
      console.error(error);
      this.#onError(
        "Aster couldn't keep that, because the song wouldn't open again. It's back to how it was.",
      );
      return undefined;
    }
  }

  /** Make what another tab left here the latest step, so nothing either of you did is lost. */
  #meet(): boolean {
    const text = this.#shelf.read(this.#place);
    if (!this.#moved(this.#place)) return false;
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
      const loose = this.#loose.get(this.#place);
      if (loose) this.#loose.set(place, { ...loose, over: undefined });
      this.#loose.delete(this.#place);
      this.#place = place;
      return false;
    }
    this.#push(this.#here());
    this.#kept = song;
    this.#seen.set(this.#place, { song, text });
    return true;
  }

  /** Whether another tab has changed what's in a place since we looked. */
  #moved(place: string): boolean {
    return this.#shelf.read(place) !== (this.#seen.get(place)?.text ?? null);
  }

  /** One pull can turn a few notes into millions, so that stops before anything tries to play them. */
  #fits(song: Song): boolean {
    const fits = busiest(song) <= limits.plays;
    if (!fits) this.#onError("That's more notes than Aster can play.");
    return fits;
  }

  #here(): Step {
    return { place: this.#place, song: this.#kept };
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
    this.#kept = text === null ? emptySong() : read(text);
    this.#seen.set(place, { song: this.#kept, text });
    this.#place = this.#shelf.here = place;
  }

  #step(way: "back" | "on"): void {
    this.finish();
    this.#meet();
    const step = (way === "back" ? this.#past : this.#future).pop();
    if (step) {
      if (way === "back") this.#future.push(this.#here());
      else this.#push(this.#here());
      if (step.place === this.#place) this.#settle(step.song);
      else this.#return(step);
    }
    this.#onChange(this.#kept);
  }

  /** Go back to a different song, as it was or as another tab has left it since. */
  #return({ place, song }: Step): void {
    this.#place = place;
    this.#kept = song;
    this.#meet();
    // What's in its place may be a later one that you've just undone. If a newer Aster has that
    // place, this is a song of its own now.
    if (this.#seen.get(this.#place)?.song === this.#kept) this.#shelf.here = place;
    else this.#settle(this.#kept);
  }

  /** Keep this as the song, in the browser if it will have it and in this page if it won't. */
  #settle(song: Song, text = textOf(song)): void {
    const place = this.#place;
    this.#kept = song;
    if (!this.#put(place, { song, text })) {
      this.#loose.set(place, { song, text, over: this.#seen.get(place), filed: false });
    } else {
      this.#loose.delete(place);
      this.#gather();
    }
  }

  /** Put a song in its place. Gives whether it will still be there once you've closed the page. */
  #put(place: string, { song, text }: Written): boolean {
    try {
      this.#shelf.write(place, text);
      this.#seen.set(place, { song, text });
      if (place === this.#place) this.#shelf.here = place;
      return this.#shelf.lasts || text === null;
    } catch {
      return false;
    }
  }

  /** Keep whatever there was no room for before, if there is now. Gives whether any of it was. */
  #gather(): boolean {
    let any = false;
    for (const [place, each] of this.#loose) {
      if (this.#seen.get(place) !== each.over || this.#moved(place) || !this.#put(place, each)) continue;
      this.#loose.delete(place);
      any = true;
    }
    return any;
  }
}
