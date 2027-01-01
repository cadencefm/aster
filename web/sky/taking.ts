// What you can take away from where you are. The button and the keys all go by this.
import type { Desk } from "../desk/desk.ts";
import type { Act } from "../desk/option.ts";
import {
  chordMustStay,
  mustStay,
  remove,
  removeChord,
  removePart,
  removeVisit,
  takeOut,
} from "../song/edit.ts";
import { CORE, get, isEffect, isMaking, type Song, type Thing, users } from "../song/model.ts";
import { counted } from "./amounts.ts";
import { isWritten, nothing, source } from "./chosen.ts";
import { inside } from "./look.ts";

/** What you'd take away: what you chose inside a ring, or the ring itself. Or why it has to stay. */
export function taking(desk: Desk): Act | { readonly stays: string } | null {
  const { look: { near, item, chosen }, book: { song } } = desk;
  if (near === null) return null;
  if (near === CORE) return item === null ? null : one(desk, "visit", (song) => removeVisit(song, item));
  const thing = get(song, near);
  if (isWritten(thing) && chosen.notes.length) {
    const count = chosen.notes.length, what = thing.kind === "beat" ? "hit" : "note";
    return {
      label: count === 1 ? `Remove ${what}` : `Remove ${counted(count, what)}`,
      act: () => {
        desk.keep((song) => takeOut(song, source(song, thing).id, chosen.notes));
        desk.look.chosen = nothing;
      },
    };
  }
  if (item !== null && thing.kind === "section") {
    return one(desk, "part", (song) => removePart(song, near, thing.parts[item]!.id));
  }
  if (item !== null && thing.kind === "chords") {
    const stays = chordMustStay(thing);
    return stays === null ? one(desk, "chord", (song) => removeChord(song, near, item)) : { stays };
  }
  const stays = mustStay(song, thing);
  return stays === null ? { label: "Remove", act: () => ring(desk, thing) } : { stays };
}

/** Take out one of the things inside a ring. That puts you on the next one, or the last if there isn't one. */
function one(desk: Desk, what: string, take: (song: Song) => Song): Act {
  const { look: { near, item } } = desk;
  return {
    label: `Remove ${what}`,
    act: () => {
      if (!desk.keep(take)) return;
      const left = inside(desk.book.song, near);
      if (left) desk.look.item = Math.min(item!, left - 1);
    },
  };
}

function ring(desk: Desk, thing: Thing): void {
  const { song } = desk.book;
  if (!desk.keep((song) => remove(song, thing.id))) return;
  // Without a wave or a filter you're still working on the sound it was in.
  desk.go(isMaking(thing) || isEffect(thing) ? users(song, thing.id)[0] ?? null : null);
  const others = song.things.length - desk.book.song.things.length - 1;
  desk.say(
    `Removed ${thing.name}${others > 0 ? ` and ${others} that needed it` : ""}. Undo brings it back.`,
  );
}
