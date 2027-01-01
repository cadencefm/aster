// The menu of songs: starting one, going to another, and getting them in and out of files. While a
// song is only in this page, it says so and has the browser ask before the page closes.
import type { Book } from "./book.ts";
import { button, by } from "./page.ts";
import type { Shelf } from "./shelf.ts";
import { emptySong, NEW } from "./song/edit.ts";
import { firstLight } from "./song/example.ts";
import { read, write } from "./song/file.ts";
import type { Song } from "./song/model.ts";
import { unused } from "./song/things.ts";

/** Save some text to a file, named after the song in it. */
function download(name: string, text: string): void {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  link.download = `${name.replaceAll(/[/\\:]/g, "-")}.aster.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

/** Have the browser ask before the page closes. */
const ask = (event: Event) => event.preventDefault();

interface Ways {
  readonly say: (message: string) => void;
  /** You took the song out of the browser, so there's nothing left of it to look at. */
  readonly removed: () => void;
}

export class Songs {
  readonly #book: Book;
  readonly #shelf: Shelf;
  readonly #ways: Ways;

  constructor(book: Book, shelf: Shelf, ways: Ways) {
    this.#book = book;
    this.#shelf = shelf;
    this.#ways = ways;
    button("example").onclick = button("first").onclick = () => book.begin(firstLight());
    button("new").onclick = () => {
      const names = new Set(shelf.songs().map(({ name }) => name ?? ""));
      book.begin(emptySong(unused(names, NEW)));
    };
    // What you're only trying isn't yours yet, so that's over before anything is saved.
    button("save").onclick = () => {
      book.finish();
      this.#save(book.song);
    };
    by("unkept").querySelector("button")!.onclick = () => {
      book.finish();
      if (book.unkept) this.#save(book.unkept);
    };
    button("discard").onclick = () => {
      const { name } = book.song;
      book.remove();
      ways.removed();
      ways.say(`${name} is gone. Undo brings it back until you close this page.`);
    };
    const file = by<HTMLInputElement>("file");
    button("open").onclick = () => file.click();
    file.onchange = () => {
      const chosen = file.files?.[0];
      file.value = "";
      if (chosen) void this.#try(async () => this.#opened(await chosen.text()));
    };
    by("files").addEventListener("beforetoggle", (event) => {
      if (event.newState !== "open") return;
      by("songs").replaceChildren();
      this.#list();
    });
  }

  /** Songs can change while you're looking at the list of them, and whether this one is kept can change any time. */
  refresh(): void {
    if (by("files").matches(":popover-open")) this.#list();
    const { unkept } = this.#book, notice = by("unkept");
    notice.hidden = !unkept;
    if (!unkept) return removeEventListener("beforeunload", ask);
    const why = this.#shelf.lasts ? "There's no room in this browser for" : "This browser won't keep";
    notice.querySelector("span")!.textContent = `${why} ${unkept.name}.`;
    addEventListener("beforeunload", ask);
  }

  #save(song: Song): void {
    download(song.name, write(song));
    this.#book.filed(song);
    this.refresh();
  }

  /** Start from a song that came in a file. It's safe there until you change it. */
  #opened(text: string): void {
    const song = read(text);
    this.#book.begin(song);
    this.#book.filed(song);
    this.refresh();
  }

  async #try(what: () => void | Promise<void>): Promise<void> {
    try {
      await what();
    } catch (error) {
      this.#ways.say(error instanceof Error ? error.message : String(error));
    }
  }

  /**
   * List every song in this browser in the menu, with the one you changed last first. While you're looking,
   * they keep their places, so the one you're about to press is still there when you do.
   */
  #list(): void {
    const songs = this.#shelf.songs(), list = by("songs"), today = new Date().toDateString();
    const { song: { things }, place: here } = this.#book;
    // One there was no room for isn't in the list, and you can still be done with it.
    button("discard").hidden = !things.length && !songs.some(({ place }) => place === here);
    list.hidden = !songs.length;
    const listed = new Map(
      Array.from(list.children, (each) => [(each as HTMLElement).dataset["place"]!, each]),
    );
    for (const { place, name, when, wrong } of songs.toReversed()) {
      let each = listed.get(place) as HTMLButtonElement | undefined;
      if (!each) {
        each = document.createElement("button");
        each.type = "button";
        each.dataset["place"] = place;
        each.append(document.createElement("span"), document.createElement("small"));
        list.prepend(each);
      }
      listed.delete(place);
      const changed = new Date(when);
      const time = changed.toDateString() === today
        ? changed.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
        : changed.toLocaleDateString([], { day: "numeric", month: "short" });
      each.querySelector("span")!.textContent = name ?? "A song Aster can't read";
      each.querySelector("small")!.textContent = wrong ? "Save to a file" : when ? time : "";
      each.ariaCurrent = place === here ? "true" : null;
      each.onclick = () => {
        by("files").hidePopover();
        if (!wrong) return void this.#try(() => this.#book.open(place));
        // You can't open it here, and it's still yours.
        download(name ?? "Song", this.#shelf.read(place)!);
        this.#ways.say(wrong);
      };
    }
    for (const gone of listed.values()) gone.remove();
  }
}
