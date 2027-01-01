// The small buttons under a ring: one of a few ways for something to be, with the one it is lit.
import type { Desk } from "../desk/desk.ts";
import type { Act } from "../desk/option.ts";
import { nth } from "../desk/words.ts";
import { strikeOn } from "../song/byhand.ts";
import { alter } from "../song/edit.ts";
import { find, type Section } from "../song/model.ts";
import { spotsOf } from "../song/visits.ts";
import { isWritten, leading, source, type Written } from "./chosen.ts";

export interface Chip extends Act {
  /** What it does in words, when its label is only a sign. */
  readonly says?: string;
  /** Whether that's how it is now. */
  readonly on: boolean;
}

export function chips(desk: Desk): readonly Chip[] {
  const { look, book: { song } } = desk, thing = look.near ? find(song, look.near) : undefined;
  if (thing?.kind === "section") return visits(desk, thing);
  return isWritten(thing) && look.chosen.notes.length ? halves(desk, thing) : [];
}

/** Move the notes you've chosen to the piano key beside them. Hits aren't at a pitch. */
function halves(desk: Desk, thing: Written): readonly Chip[] {
  const { look } = desk, from = source(desk.book.song, thing), chosen = look.chosen.notes;
  if (from.kind === "beat") return [];
  const half = (by: 1 | 0 | -1, label: string, says: string): Chip => ({
    label,
    says,
    on: chosen.every((index) => (from.notes[index]?.alter ?? 0) === by),
    act: () => {
      desk.keep((song) => alter(song, from.id, chosen, by));
      const { song } = desk.book, lead = leading(song, thing, look.chosen);
      if (lead) desk.preview(strikeOn(song, thing.id, lead));
    },
  });
  return [half(-1, "♭", "Half a step lower"), half(0, "♮", "In the key"), half(1, "♯", "Half a step higher")];
}

/** Which of a section's visits you're changing. */
function visits(desk: Desk, { id }: Section): readonly Chip[] {
  const { look } = desk, all = spotsOf(desk.book.song, id);
  if (all.length < 2) return [];
  const one = (visit: number | null, label: string): Chip => ({
    label,
    on: look.visit === visit,
    act: () => {
      desk.close();
      look.visit = visit;
      desk.refresh();
    },
  });
  return [one(null, "Every time"), ...all.map(({ index }, i) => one(index, nth(i + 1)))];
}
