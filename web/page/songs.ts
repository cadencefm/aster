// The menu of songs: starting one, going to another, and getting them in and out of files. While a
// song is only in this page, it says so and has the browser ask before the page closes.
import type { Book } from "../desk/book.ts";
import { called, type Shelved } from "../desk/shelf.ts";
import { download } from "./download.ts";
import { button, by } from "./elements.ts";
import { emptySong, NEW } from "../song/edit.ts";
import { firstLight } from "../song/example.ts";
import { read, write } from "../song/file.ts";
import { unused } from "../song/things.ts";
import { whyOf } from "../why.ts";

/** Save a song to a file you can open again. */
const save = (name: string, text: string) =>
  download(name, "aster.json", new Blob([text], { type: "application/json" }));

/** A line of the list: what opens a song, and what removes one that can't be opened. */
class Line {
  readonly all = document.createElement("div");
  readonly open = document.createElement("button");
  readonly name = document.createElement("span");
  /** What there is to know about it. */
  readonly about = document.createElement("small");
  readonly remove = document.createElement("button");

  constructor() {
    this.open.type = this.remove.type = "button";
    this.open.append(this.name, this.about);
    this.remove.textContent = "Remove";
    this.all.append(this.open, this.remove);
  }
}

/** Have the browser ask before the page closes. */
const ask = (event: Event) => event.preventDefault();

export class Songs {
  readonly #book: Book;
  readonly #say: (message: string) => void;
  /** The line for the song in each place. */
  readonly #lines = new Map<string, Line>();

  constructor(book: Book, say: (message: string) => void) {
    this.#book = book;
    this.#say = say;
    button("example").onclick = button("first").onclick = () => book.begin(firstLight());
    button("new").onclick = () => {
      const names = new Set(book.songs.map(({ name }) => name ?? ""));
      book.begin(emptySong(unused(names, NEW)));
    };
    // What you're only trying isn't yours yet, so that's over before anything is saved.
    button("save").onclick = () => {
      book.finish();
      this.#save(book.song.name, write(book.song));
    };
    by("unkept").querySelector("button")!.onclick = () => {
      book.finish();
      if (book.unkept) this.#save(called(book.unkept), book.unkept.text);
    };
    button("discard").onclick = () => this.#remove(book.song, () => book.remove());
    const file = by("file", HTMLInputElement);
    button("open").onclick = () => file.click();
    file.onchange = () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (chosen) void this.#try(async () => this.#opened(await chosen.text()));
    };
    // Before 18.3, an iPhone or an iPad leaves it open when you press beside it.
    const beside = ({ target }: PointerEvent) =>
      target instanceof Node && ![by("files"), by("menu")].some((each) => each.contains(target));
    let began = false;
    addEventListener("pointerdown", (event) => began = beside(event), true);
    addEventListener("pointerup", (event) => {
      if (began && beside(event)) by("files").hidePopover();
    }, true);
    by("files").addEventListener("beforetoggle", (event) => {
      if (event.newState !== "open") return;
      by("songs").replaceChildren();
      this.#lines.clear();
      this.#list();
    });
  }

  /** Songs can change while you're looking at the list of them, and whether this one is kept can change any time. */
  refresh(): void {
    if (by("files").matches(":popover-open")) this.#list();
    const { unkept } = this.#book, notice = by("unkept");
    notice.hidden = !unkept;
    if (!unkept) return removeEventListener("beforeunload", ask);
    const why = this.#book.lasts ? "There's no room left for it here" : "This browser won't keep it";
    const says = `${called(unkept)} will be gone when you close this page. ${why}.`;
    // A screen reader reads this out each time it's set.
    const line = notice.querySelector("span")!;
    if (line.textContent !== says) line.textContent = says;
    addEventListener("beforeunload", ask);
  }

  /** Nothing tells us if you then change your mind about where to save it, so this counts as done. */
  #save(name: string, text: string): void {
    save(name, text);
    this.#book.filed(text);
    this.refresh();
  }

  #remove(song: Pick<Shelved, "name">, remove: () => void): void {
    void this.#try(() => {
      remove();
      this.#say(`${called(song)} is gone. Undo brings it back until you close this page.`);
    });
  }

  /** Start from a song that came in a file. It's safe there until you change it. */
  #opened(text: string): void {
    const song = read(text);
    this.#book.begin(song);
    this.#book.filed(write(song));
    this.refresh();
  }

  async #try(what: () => void | Promise<void>): Promise<void> {
    try {
      await what();
    } catch (error) {
      this.#say(whyOf(error));
    }
  }

  /**
   * List every song you have in the menu, with the one you changed last first. While you're looking,
   * they keep their places, so the one you're about to press is still there when you do.
   */
  #list(): void {
    const songs = this.#book.songs, list = by("songs"), today = new Date().toDateString();
    const { song: { things }, place: here } = this.#book;
    // If a newer Aster has taken over its place, what you see isn't in the list until you change it.
    button("discard").hidden = !things.length && !songs.some(({ place }) => place === here);
    list.hidden = !songs.length;
    const gone = new Set(this.#lines.keys());
    for (const each of songs.toReversed()) {
      const { place, when, wrong, unkept } = each;
      gone.delete(place);
      let line = this.#lines.get(place);
      if (!line) {
        this.#lines.set(place, line = new Line());
        list.prepend(line.all);
      }
      const changed = new Date(when);
      const time = changed.toDateString() === today
        ? changed.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : changed.toLocaleDateString([], { day: "numeric", month: "short" });
      line.name.textContent = called(each);
      line.about.textContent = wrong ? "Save to a file" : unkept ? "Not kept" : when ? time : "";
      line.open.ariaCurrent = place === here ? "true" : null;
      line.open.onclick = () => {
        by("files").hidePopover();
        const text = wrong && this.#book.text(place);
        if (!text) return void this.#try(() => this.#book.open(place));
        // You can't open it here, and it's still yours.
        this.#save(called(each), text);
        this.#say(`${wrong} Saving it to a file instead.`);
      };
      line.remove.hidden = !wrong;
      line.remove.ariaLabel = `Remove ${called(each)}`;
      line.remove.onclick = () => {
        by("files").hidePopover();
        this.#remove(each, () => this.#book.removeAt(place));
      };
    }
    for (const place of gone) {
      this.#lines.get(place)!.all.remove();
      this.#lines.delete(place);
    }
  }
}
