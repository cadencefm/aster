// What the compass, the hands and the page can ask of the desk they share.
import type { Book } from "./book.ts";
import type { Player } from "./sound/player.ts";
import type { Made } from "./song/edit.ts";
import type { Id, Song } from "./song/model.ts";
import type { Layout } from "./sky/layout.ts";
import type { Look } from "./sky/look.ts";

export interface Option {
  readonly label: string;
  readonly act: () => void;
}

export interface Desk {
  readonly book: Book;
  readonly player: Player;
  readonly layout: Layout;
  readonly look: Look;
  /** Go to a ring, or step back to the whole sky with null. */
  go(id: Id | null, inside?: { item?: number; visit?: number | null }): void;
  /** Keep a change. A change that can't be made says why and leaves the song alone. */
  keep(change: (song: Song) => Song): void;
  /** Make something and go to it. */
  make(change: (song: Song) => Made): void;
  /** Hear a material's own sound, whether or not anything is playing. */
  hear(material: Id, pitches: readonly number[], force?: number, piece?: number): void;
  /** Offer a short list beside the compass. */
  choose(title: string, options: readonly Option[]): void;
  say(message: string): void;
  /** Something on screen changed without the song changing. */
  refresh(): void;
}
