// The song on the desk. Whatever tries a change holds a draft of it, and keeps at most one step of
// history. What you keep is saved in this browser straight away.
import { called, type Shelf, type Shelved } from "./shelf.ts";
import { emptySong, isNamed } from "../song/edit.ts";
import { read, write } from "../song/file.ts";
import type { Song } from "../song/model.ts";
import { playable } from "../song/plan.ts";
import { whyOf } from "../why.ts";

const DEEPEST = 200;

/** A song that isn't in the browser, just as it would be kept. It can be one that can't be opened here. */
export interface Copy extends Shelved {
  readonly text: string;
}

/** The song as it was, and the place it's kept. Undo can go back to a different one. */
interface Was {
  readonly place: string;
  readonly song: Song;
}

/** Something to undo or do again: a change to the song you're at, or another one you removed. */
type Step = Was | Copy;

/** A song you have, as the menu lists it. */
export interface Listed extends Shelved {
  /** Whether closing the page would lose it. */
  readonly unkept: boolean;
}

/** A change you're trying. Only what began it can keep it, and it's over once something else begins. */
export interface Draft {
  /** The song as it was before. */
  readonly from: Song;
  /** The song as you have it now. */
  readonly song: Song;
  /** Whether it can still be changed and kept. Once it's over, asking does nothing. */
  readonly open: boolean;
  /**
   * Hear and see a change without keeping it. If it's more than Aster can play this gives false, and you see
   * `instead`, or what you saw last.
   */
  show(song: Song, instead?: Song): boolean;
  /** Keep what you see. Gives whether it was kept. */
  keep(): boolean;
  drop(): void;
}

/** Hears about every song you see, and what it was before. That's nothing when it's another song and not a change. */
type Listener = (song: Song, before: Song | null) => void;

/** What's kept of a song. There's nothing to keep of an empty sky you haven't changed or named. */
function textOf(song: Song): string | null {
  const text = write(song);
  return !song.things.length && !isNamed(song) && text === write(emptySong(song.name)) ? null : text;
}

/** A song from its text, or null if this Aster can't read it. */
function opened(text: string | null): Song | null {
  try {
    return text === null ? emptySong() : read(text);
  } catch {
    return null;
  }
}

export class Book {
  readonly #shelf: Shelf;
  #kept: Song;
  /** What's being tried, and what becomes of it if something else begins first. */
  #trying: { song: Song; readonly left: "keep" | "drop" } | null = null;
  #place: string;
  /** What was in each place when we last looked. If it's something else now, another tab put it there. */
  readonly #seen = new Map<string, string | null>();
  /** The latest of each song that's only in this page, by the place it would be kept. */
  readonly #loose = new Map<string, Copy>();
  /** Everything you've saved to a file. That's safe, whatever becomes of this page. */
  readonly #filed = new Set<string>();
  #past: Step[] = [];
  #future: Step[] = [];
  /** The song the page last heard about. */
  #told: Song;
  /** Whether the last you've been told is that something is too much. */
  #over = false;
  readonly #onChange: Listener;
  readonly #onError: (message: string) => void;

  constructor(shelf: Shelf, onChange: Listener, onError: (message: string) => void) {
    this.#shelf = shelf;
    this.#onChange = onChange;
    this.#onError = onError;
    this.#place = shelf.fresh();
    this.#told = this.#kept = emptySong();
  }

  /** Pick up where this tab left off. A song that can't be read stays where it is, and you start another. */
  restore(): void {
    const { here } = this.#shelf;
    try {
      if (here !== undefined) this.#enter(here);
    } catch (error) {
      this.#say(whyOf(error));
    }
    this.#tell(true);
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
  get unkept(): Copy | undefined {
    const here = this.#loose.get(this.#place);
    return [...here ? [here] : [], ...this.#loose.values()].find(({ text }) => !this.#filed.has(text));
  }
  /** Every song you have, with the one you changed last first. Some may only be in this page. */
  get songs(): readonly Listed[] {
    const loose = Array.from(this.#loose.values(), ({ text, ...each }) => {
      return { ...each, unkept: !this.#filed.has(text) };
    });
    const shelved = this.#shelf.songs().filter(({ place }) => !this.#loose.has(place));
    return [...shelved.map((each) => ({ ...each, unkept: false })), ...loose]
      .toSorted((a, b) => b.when - a.when);
  }
  /** Whether what you make is still here after you close the page, when there's room for it. */
  get lasts(): boolean {
    return this.#shelf.lasts;
  }
  get canUndo(): boolean {
    return this.#past.length > 0 || this.#scrolled;
  }
  get canRedo(): boolean {
    return this.#future.length > 0 && !this.#scrolled;
  }
  /** Whether there's a change that will be kept as soon as anything else happens. */
  get #scrolled(): boolean {
    return this.#trying?.left === "keep" && this.#trying.song !== this.#kept;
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
      show: (song, instead = trying.song) => {
        if (!open()) return false;
        const fits = this.#fits(song), now = fits ? song : instead;
        if (now !== trying.song) {
          trying.song = now;
          this.#tell();
        }
        return fits;
      },
      keep: () => open() && this.#keep(trying.song),
      drop: () => {
        if (open()) this.#drop();
      },
    };
  }

  /** Finish whatever is being tried, because something else is about to begin. */
  finish(): void {
    if (this.#trying?.left === "keep") this.#keep(this.#trying.song);
    else if (this.#trying) this.#drop();
  }

  /** You're looking away and may not come back. A scroll is kept as far as it went, and what you're holding waits. */
  leave(): void {
    if (this.#trying?.left === "keep") this.finish();
  }

  /** Change the song for good. Gives whether it was kept. */
  change(to: (song: Song) => Song): boolean {
    this.finish();
    const song = to(this.#kept);
    return this.#fits(song) && this.#keep(song);
  }

  /** A song just as it's kept, even if it can't be opened here. Null if it isn't there any more. */
  text(place: string): string | null {
    return this.#loose.get(place)?.text ?? this.#shelf.read(place);
  }

  /** You have a song in a file now, and this is all that's in it. */
  filed(text: string): void {
    this.#filed.add(text);
  }

  /** Take the song you're at out of the browser. That leaves an empty sky, and undo brings the song back. */
  remove(): void {
    this.finish();
    this.#meet();
    this.#remember();
    this.#settle(emptySong());
    this.#tell(true);
  }

  /** Take another song out of the browser, even one that can't be opened. Undo brings it back. */
  removeAt(place: string): void {
    this.finish();
    this.#meet();
    if (place === this.#place) return this.remove();
    const copy = this.#take(place);
    if (!copy) throw new Error("That song isn't here any more.");
    this.#remember(copy);
    // If that had taken the place of the song you're at, there's nothing else of yours in the browser.
    if (this.text(this.#place) === null) this.#settle(this.#kept);
    this.#tell();
  }

  /** Start a song in a place of its own. One that's here already, just as it is, isn't kept twice. */
  begin(song: Song): void {
    this.finish();
    const text = textOf(song), places = [...this.#shelf.places(), ...this.#loose.keys()];
    const already = text === null ? undefined : places.find((place) => this.text(place) === text);
    if (already !== undefined) return this.open(already);
    this.#remember();
    this.#place = this.#shelf.fresh();
    this.#settle(song);
    this.#tell(true);
  }

  /** Go to a song you have. If it can't be read, you stay where you are. */
  open(place: string): void {
    if (place === this.#place) return;
    if (this.text(place) === null) throw new Error("That song isn't here any more.");
    this.finish();
    const from = this.#here();
    this.#enter(place);
    this.#remember(from);
    this.#tell(true);
  }

  undo(): void {
    this.#step("back");
  }
  redo(): void {
    this.#step("on");
  }

  /** Follow what another tab did. If you're in the middle of changing this song, what it did to that waits. */
  follow(): void {
    const met = this.song === this.#kept && this.#meet();
    // It may have made room as well.
    this.#gather();
    if (!met) return;
    this.#trying = null;
    this.#tell();
  }

  #tell(another = false): void {
    const before = this.#told;
    this.#told = this.song;
    this.#onChange(this.song, another ? null : before);
  }

  #say(why: string): void {
    this.#over = false;
    this.#onError(why);
  }

  /** Leave the song as it was before you tried anything. */
  #drop(): void {
    this.#calm();
    this.#keep(this.#kept);
  }

  /** Make this the song, unless it can't be kept. Either way, nothing is being tried any more. */
  #keep(song: Song): boolean {
    this.#trying = null;
    const same = song === this.#kept, text = same ? undefined : this.#written(song);
    this.#meet();
    if (text !== undefined) {
      this.#remember();
      this.#settle(song, text);
    }
    this.#tell();
    return same || text !== undefined;
  }

  /** What to keep of a song. If it can't be kept, this says why and gives nothing. */
  #written(song: Song): string | null | undefined {
    try {
      return textOf(song);
    } catch (error) {
      // A mistake of ours. It costs you this one change, and not the song.
      console.error(error);
      this.#say(
        "Aster couldn't keep that, because the song wouldn't open again. It's back to how it was.",
      );
      return undefined;
    }
  }

  /**
   * Make what another tab left here the latest step, so nothing either of you did is lost. If yours isn't kept
   * anywhere or theirs can't be read, you carry on with yours. Gives whether you're looking at theirs.
   */
  #meet(): boolean {
    const place = this.#place;
    if (!this.#moved(place)) return false;
    const text = this.#shelf.read(place), theirs = this.#loose.has(place) ? null : opened(text);
    if (!theirs) {
      // Nothing says this tab is there until you've kept something, so if you reload to get the newer
      // Aster, it's the newer song that opens.
      this.#part(place);
      return false;
    }
    this.#push(this.#here());
    this.#kept = theirs;
    this.#seen.set(place, text);
    return true;
  }

  /** Another tab has this place now, so everything you did to the song goes on in a place of its own. */
  #part(place: string): string {
    const own = this.#shelf.fresh(), loose = this.#loose.get(place);
    this.#say(`${called(loose ?? this.#kept)} was changed in another tab. Yours is now a song of its own.`);
    const moved = (step: Step) => step.place === place ? { ...step, place: own } : step;
    this.#past = this.#past.map(moved);
    this.#future = this.#future.map(moved);
    if (loose) this.#loose.set(own, { ...loose, place: own });
    this.#loose.delete(place);
    if (this.#place === place) this.#place = own;
    return own;
  }

  /** Whether another tab has changed what's in a place since we looked. */
  #moved(place: string): boolean {
    return this.#shelf.read(place) !== (this.#seen.get(place) ?? null);
  }

  /** One pull can turn a few notes into millions, so that stops before anything tries to play them. */
  #fits(song: Song): boolean {
    const fits = playable(song);
    if (fits) this.#calm();
    else {
      this.#say("That's more than Aster can play.");
      this.#over = true;
    }
    return fits;
  }

  /** You've come back from where it was too much, so that isn't true any more. */
  #calm(): void {
    if (this.#over) this.#say("");
  }

  /** A song keeps whatever is worked out from it. That's far bigger than the song, and a copy leaves it behind. */
  #here(): Was {
    return { place: this.#place, song: { ...this.#kept } };
  }

  #push(step: Step): void {
    this.#past.push(step);
    if (this.#past.length > DEEPEST) this.#past.shift();
  }

  /** You're about to do something new, so what you could do again goes. */
  #remember(step: Step = this.#here()): void {
    this.#push(step);
    this.#future = [];
  }

  #enter(place: string): void {
    if (this.#loose.has(place) && this.#moved(place)) this.#part(place);
    const text = this.text(place);
    this.#kept = text === null ? emptySong() : read(text);
    this.#seen.set(place, this.#shelf.read(place));
    this.#place = this.#shelf.here = place;
  }

  #step(way: "back" | "on"): void {
    this.finish();
    this.#meet();
    const step = (way === "back" ? this.#past : this.#future).pop(), from = this.#place;
    if (step && "song" in step) {
      this.#reverse(way, this.#here());
      if (step.place === this.#place) this.#settle(step.song);
      else this.#return(step);
    } else if (step) {
      const copy = way === "back" ? this.#giveBack(step) : this.#take(step.place);
      if (copy) this.#reverse(way, copy);
      // It isn't the one you're looking at, so nothing you see would tell you.
      this.#say(`${called(step)} is ${way === "back" ? "back with your songs" : "gone again"}.`);
    }
    this.#tell(this.#place !== from);
  }

  /** What takes you the other way again once you've gone this way. */
  #reverse(way: "back" | "on", step: Step): void {
    if (way === "back") this.#future.push(step);
    else this.#push(step);
  }

  /** Go back to a different song. What's in its place may be a later one that you've just undone. */
  #return({ place, song }: Was): void {
    this.#place = place;
    this.#kept = song;
    this.#meet();
    this.#settle(this.#kept);
  }

  /** Keep this as the song, in the browser if it will have it and in this page if it won't. */
  #settle(song: Song, text = textOf(song)): void {
    const place = this.#place;
    const when = Math.max(this.#shelf.now(), ...Array.from(this.#loose.values(), (each) => each.when + 1));
    this.#kept = song;
    if (text === null) this.#empty(place);
    else this.#store({ place, name: song.name, wrong: null, when, text });
  }

  #store(copy: Copy): void {
    const { place, text, when } = copy;
    if (this.#put(place, text, when)) {
      this.#loose.delete(place);
      this.#gather();
    } else this.#loose.set(place, copy);
  }

  #empty(place: string): void {
    this.#put(place, null, this.#shelf.now());
    this.#loose.delete(place);
    this.#gather();
  }

  /** Take whatever is in a place out of it. Gives nothing if it has gone already. */
  #take(place: string): Copy | undefined {
    const own = this.#loose.has(place) && this.#moved(place) ? this.#part(place) : place;
    const listed = this.songs.find((each) => each.place === own), text = this.text(own);
    if (!listed || text === null) return undefined;
    this.#empty(own);
    const { name, wrong, when } = listed;
    return { place: own, name, wrong, when, text };
  }

  /** Put a song back where it was, or in a place of its own if something else is there now. */
  #giveBack(copy: Copy): Copy {
    const back = this.text(copy.place) === null ? copy : { ...copy, place: this.#shelf.fresh() };
    this.#store(back);
    return back;
  }

  /** Put a song in its place. Gives whether it will still be there once you've closed the page. */
  #put(place: string, text: string | null, when: number): boolean {
    try {
      if (this.#shelf.read(place) !== text) this.#shelf.write(place, text, when);
      this.#seen.set(place, text);
      if (place === this.#place) this.#shelf.here = place;
      return this.#shelf.lasts;
    } catch {
      return false;
    }
  }

  /** Keep whatever there was no room for before, if there is now. */
  #gather(): void {
    for (const [place, { text, when }] of [...this.#loose]) {
      const own = this.#moved(place) ? this.#part(place) : place;
      if (this.#put(own, text, when)) this.#loose.delete(own);
    }
  }
}
