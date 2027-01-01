// What the compass, the hands and the page can ask of the desk they share.
import type { Book } from "./book.ts";
import type { Player } from "./sound/player.ts";
import type { Id, Song } from "./song/model.ts";
import type { Layout } from "./sky/layout.ts";
import type { Look } from "./sky/look.ts";
import type { ByHand } from "./song/byhand.ts";
import type { Made } from "./song/things.ts";

/** A ring you could have. Its picture and its preview are both the song you'd get by keeping it. */
export interface Choice {
  readonly label: string;
  readonly song: Song;
  /** The ring to show, and what to point out inside it. */
  readonly shows: Id;
  readonly item?: number;
  /** Where you'd go next. Without it you stay where you are. */
  readonly goes?: Id;
  /** The keys start from this one. Without one they start in the middle. */
  readonly likely?: boolean;
}

/** What a key does. It either does one thing straight away or opens choices beside the ring you're at. */
export type Option =
  & { readonly label: string }
  & ({ readonly act: () => void } | {
    /** What you're choosing, in a few words. */
    readonly asks: string;
    readonly choices: () => readonly Choice[];
  });

export interface Desk {
  readonly book: Book;
  /** What's playing. To play something by hand, use `hear` or `preview`. */
  readonly player: Pick<Player, "stopped" | "what" | "position" | "seek">;
  readonly layout: Layout;
  readonly look: Look;
  /** The ring you were at before this one. */
  readonly came: Id | null;
  /** Go to a ring, or step back to the whole sky with null. */
  go(id: Id | null, inside?: { item?: number; visit?: number | null }): void;
  /** Keep a change. A change that can't be made says why, leaves the song alone and gives false. */
  keep(change: (song: Song) => Song): boolean;
  /** Make something and go to it. */
  make(change: (song: Song) => Made): void;
  /** Play something by hand, whether or not anything else is playing. */
  hear(notes: ByHand | undefined): void;
  /** Hear what you've just changed. While something plays, you hear the change in that. */
  preview(notes: ByHand | undefined): void;
  /** Try one of the open choices, or none of them. You see and hear it without keeping it. */
  consider(index: number | null): void;
  /** Turn through choices that don't all fit. You try the one that comes to rest in the middle. */
  turn(by: number, gliding?: boolean): void;
  /** Keep the choice you're trying. */
  decide(): void;
  /** Put the choices away and leave the song as it was. */
  close(): void;
  say(message: string): void;
  /** Something on screen changed without the song changing. */
  refresh(): void;
}
