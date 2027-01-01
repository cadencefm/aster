// The notes or hits you've chosen in a ring, and the handles they show. The
// hands and the painter both read this, so a handle is always where you see it.
import type { Moved } from "../song/edit.ts";
import {
  type Beat,
  find,
  type Follow,
  get,
  type Id,
  type Phrase,
  type Song,
  type Thing,
} from "../song/model.ts";
import { cycle, type Strike, strikes } from "../song/strikes.ts";
import { apart, between, on, outOf, outOfPiece, type Point, type Ring, type Span } from "./ring.ts";

/** A ring you write single notes or hits in. */
export type Written = Phrase | Follow | Beat;

export interface Chosen {
  /** Where each one is in the thing that wrote it. */
  readonly notes: readonly number[];
  /** The one that keeps its handles when there's no room for all of them, and which time round it is. */
  readonly lead: { readonly note: number; readonly round: number } | null;
  /** The stretch of time you chose by the rim, in steps. It can run past the top. */
  readonly slice: { readonly from: number; readonly long: number } | null;
}

export const nothing: Chosen = { notes: [], lead: null, slice: null };

export function isWritten(thing: Thing | undefined): thing is Written {
  return thing?.kind === "phrase" || thing?.kind === "follow" || thing?.kind === "beat";
}

/** How many notes or hits are written in a thing. */
function written(song: Song, thing: Thing | undefined): number {
  if (!isWritten(thing)) return 0;
  const from = source(song, thing);
  return (from.kind === "beat" ? from.hits : from.notes).length;
}

/** Notes are chosen by their place in the list, so once one is added or taken away you've let go of them. */
export function stillChosen(chosen: Chosen, id: Id, song: Song, before: Song): Chosen {
  return written(song, find(song, id)) === written(before, find(before, id)) ? chosen : nothing;
}

/** What you're really writing in. A follow writes in its melody. */
export function source(song: Song, thing: Written): Phrase | Beat {
  return thing.kind === "follow" ? get(song, thing.phrase, "phrase") : thing;
}

/** Choose what these strikes were written as. The first is the lead. */
export function choose(
  song: Song,
  thing: Written,
  picked: readonly Strike[],
  slice: Chosen["slice"] = null,
): Chosen {
  const first = picked[0];
  return {
    notes: [...new Set(picked.map((strike) => strike.note))],
    lead: first ? { note: first.note, round: Math.floor(first.at / source(song, thing).steps) } : null,
    slice,
  };
}

/** Everything that starts in a stretch of the ring, from its beginning. */
export function inSlice(all: readonly Strike[], steps: number, from: number, long: number): Strike[] {
  const after = (strike: Strike) => (((strike.at - from) % steps) + steps) % steps;
  return all.filter((strike) => after(strike) < long).sort((a, b) => after(a) - after(b));
}

/** How far out a note or hit sits. */
export function rowOf(song: Song, thing: Written, span: Span, strike: Strike): number {
  return thing.kind === "beat"
    ? outOfPiece(get(song, thing.sound, "kit").sounds.length, strike.piece)
    // A note outside the key sits between two that are in it.
    : outOf(span, strike.degree + strike.alter / 2);
}

export function headOf(ring: Ring, song: Song, thing: Written, span: Span, strike: Strike): Point {
  return on(ring, strike.at / cycle(song, thing), rowOf(song, thing, span, strike));
}

/** How far you turn the ring round a note to take it from silent to as loud as it goes. */
export const DIAL_TURN = 0.72;
export const dialSize = (ring: Ring) => between(ring.r * 0.033, 6, 11) * 1.12 + 8;

export function knobOf(ring: Ring, head: Point, force: number): Point {
  return on({ ...head, r: dialSize(ring) }, (force - 0.5) * DIAL_TURN, 1);
}

/** The lead where you chose it. A melody over chords plays the same note once for each time round, at other pitches. */
export function leading(song: Song, thing: Written, { lead }: Chosen): Strike | undefined {
  if (!lead) return undefined;
  const { steps } = source(song, thing),
    all = strikes(song, thing.id).filter(({ note }) => note === lead.note);
  // There are fewer times round once the melody is longer or its chords are shorter.
  return all.find(({ at }) => Math.floor(at / steps) === lead.round) ?? all[0];
}

/** What you've chosen once its notes have moved or been played again, this many steps later. */
export function carried(
  song: Song,
  thing: Written,
  chosen: Chosen,
  { song: next, notes }: Moved,
  later: number,
): Chosen {
  const lead = leading(song, thing, chosen), { slice } = chosen;
  const now = get(next, thing.id, thing.kind) as Written, steps = cycle(next, now);
  const to = (at: number) => (((at + later) % steps) + steps) % steps;
  return {
    notes,
    lead: lead
      ? {
        note: notes[chosen.notes.indexOf(lead.note)]!,
        round: Math.floor(to(lead.at) / source(next, now).steps),
      }
      : null,
    slice: slice && { ...slice, from: to(slice.from) },
  };
}

/** The chosen strikes that show handles: all of them, or the lead when they'd run into each other. */
export function handled(ring: Ring, song: Song, thing: Written, span: Span, chosen: Chosen): Strike[] {
  if (!chosen.notes.length) return [];
  const picked = new Set(chosen.notes);
  const all = strikes(song, thing.id).filter((strike) => picked.has(strike.note));
  const heads = all.map((strike) => headOf(ring, song, thing, span, strike)), room = 2 * dialSize(ring) + 6;
  const fits = all.length <= 48 &&
    heads.every((a, i) => heads.every((b, j) => i >= j || apart(a, b) >= room));
  if (fits) return all;
  const lead = leading(song, thing, chosen);
  return lead ? [lead] : [];
}
