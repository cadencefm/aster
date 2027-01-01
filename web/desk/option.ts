// What you can do from where you are: something straight away, or a choice.
import type { Id, Song } from "../song/model.ts";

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

/** Something you can do straight away. */
export interface Act {
  readonly label: string;
  readonly act: () => void;
}
/** Something to choose, beside the ring you're at. */
export interface Ask {
  readonly label: string;
  /** What you're choosing, in a few words. */
  readonly asks: string;
  readonly choices: () => readonly Choice[];
}
/** What a key does. */
export type Option = Act | Ask;
