// What gathers around the ring you're at, and where each of those things sits.
import {
  CORE,
  find,
  type Id,
  isEffect,
  kept,
  needs,
  outermost,
  pushedOf,
  shapesOn,
  type Song,
  users,
  type Where,
} from "../song/model.ts";
import { alongOne, goingThrough } from "../song/effects.ts";
import { strips } from "../song/mixing.ts";
import { lengthOf, spots } from "../song/visits.ts";
import { type Point, type Ring, TAU } from "./ring.ts";

/** Everything directly wired to a thing, and everything it keeps to itself. */
export function neighbours(song: Song, id: Where): Id[] {
  if (id === CORE) return [...new Set(song.visits.map((visit) => visit.section))];
  const thing = find(song, id), inside = kept(song, id);
  // A shape goes beside the whole sound it moves, and a sound beside the shapes that move anything in it.
  const moving = thing?.kind === "shape"
    ? outermost(song, thing.moves.map(({ of }) => of))
    : [id, ...inside].flatMap((each) => shapesOn(song, each)).map((each) => each.id);
  // What goes through an effect sits on one side of it and where it goes on the other. An effect on one line stays on it.
  const through = thing && isEffect(thing) ? [...goingThrough(song, id), ...soundsThrough(song, id)] : [];
  const beads = alongOne(song);
  return [
    ...new Set([
      ...users(song, id),
      ...needs(song, id),
      ...inside,
      ...moving,
      ...through,
      ...outOf(song, id),
      ...pushed(song, id),
    ]),
  ]
    .filter((each) => !beads.has(each));
}

/** What comes out on the strips an effect is on. */
function soundsThrough(song: Song, effect: Id): Id[] {
  return strips(song).filter(({ through }) => through.includes(effect)).flatMap(({ hears }) => hears);
}

/**
 * What makes room for a sound, and what a compressor or a strip makes room for. A
 * compressor on one line has no place but that line, so both ends of the line come.
 */
function pushed(song: Song, id: Id): Id[] {
  const thing = find(song, id), on = thing?.kind === "strip" ? thing.through : [id];
  const by = on.flatMap((each) => {
    const effect = find(song, each);
    return effect?.kind === "compressor" && effect.by !== undefined ? [effect.by] : [];
  });
  const makingRoom = pushedOf(song, id).flatMap((each) => {
    const bead = alongOne(song).get(each.id);
    return bead ? [bead.from, bead.to] : [each.id];
  });
  return [...by, ...makingRoom];
}

/** The strip a sound comes out on, or the sounds a strip hears. There's nowhere to come out until there's a song. */
function outOf(song: Song, id: Id): Id[] {
  if (!song.visits.length) return [];
  const thing = find(song, id);
  if (thing?.kind === "strip") return [...thing.hears];
  if (thing?.kind !== "sound" && thing?.kind !== "kit") return [];
  const all = thing.kind === "kit" ? [id, ...thing.sounds] : [id];
  return strips(song).filter(({ hears }) => hears.some((each) => all.includes(each))).map(({ id }) => id);
}

/** Where a neighbour sits around the ring you're at, and the most room it can take. */
export interface Seat {
  readonly angle: number;
  readonly room: number;
  /** Where it is from the middle of the ring, when the window has no room beside one. */
  readonly tucked?: Ring;
}

/**
 * Seat neighbours in the four corners, because the compass needs the sides. They
 * keep their order around the ring, each near the angle it came from, and a full
 * corner leaves each of them less room. `holds` is how many
 * each corner has room for, when that isn't the same for all of them.
 */
export function seats(
  near: readonly { id: Id; angle: number }[],
  out: number,
  holds: readonly number[] = [Infinity, Infinity, Infinity, Infinity],
): Map<Id, Seat> {
  const around = near.toSorted((a, b) => a.angle - b.angle);
  const counts = [0, 0, 0, 0];
  for (const { angle } of around) {
    const most = Math.max(...holds);
    const cost = (corner: number) => {
      const count = counts[corner]!, room = holds[corner]!;
      if (count >= room) return 100 + count;
      return off(angle, (corner + 0.5) * TAU / 4) + count * 1.4 * (room === most ? 1 : most / room);
    };
    counts[[0, 1, 2, 3].reduce((a, b) => cost(b) < cost(a) ? b : a)]!++;
  }
  const places = counts.flatMap((count, corner) => {
    const gap = Math.min(0.46, 0.95 / Math.max(1, count - 1));
    const room = count > 1 ? gap * out * 0.45 : Infinity;
    const first = (corner + 0.5) * TAU / 4 - (count - 1) / 2 * gap;
    return Array.from({ length: count }, (_, i): Seat => ({ angle: first + i * gap, room }));
  });
  // Of every way to deal them out in order, take the one that moves them least.
  const moved = (turn: number) =>
    around.reduce((sum, { angle }, i) => sum + off(angle, places[(i + turn) % places.length]!.angle) ** 2, 0);
  const turn = places.map((_, i) => i).reduce((a, b) => moved(b) < moved(a) ? b : a, 0);
  return new Map(around.map(({ id }, i) => [id, places[(i + turn) % places.length]!]));
}

/** How far apart two angles are, the short way round. */
export function off(a: number, b: number): number {
  return Math.abs(((a - b + TAU * 1.5) % TAU) - TAU / 2);
}

/** The angle from one place to another, clockwise from straight up. */
function towards(from: Point, to: Point): number {
  return (Math.atan2(to.x - from.x, from.y - to.y) + TAU) % TAU;
}

/** Sections sit beside the first place the song uses them. */
export function firstHeard(song: Song): Map<Id, number> {
  const angles = new Map<Id, number>(), all = lengthOf(song);
  for (const { section: { id }, start, steps } of spots(song)) {
    if (!angles.has(id)) angles.set(id, (start + steps / 2) / all * TAU);
  }
  return angles;
}

/** The direction each neighbour comes from, clockwise from straight up. */
export function directions(
  song: Song,
  id: Where,
  places: ReadonlyMap<Where, Point>,
): { id: Id; angle: number }[] {
  const from = places.get(id)!;
  const heard = id === CORE ? firstHeard(song) : null;
  const at = find(song, id), inside = new Set(at && kept(song, at.id));
  return neighbours(song, id).map((each) => {
    const thing = find(song, each);
    // A shape sits by the piece it moves, so its line doesn't have to cross the ring.
    const moved = thing?.kind === "shape" ? thing.moves.find(({ of }) => inside.has(of))?.of : undefined;
    // What pushes a strip's compressor sits by what that holds down, for the same reason.
    const holding = at?.kind === "strip" &&
        pushedOf(song, each).some((compressor) => at.through.includes(compressor.id))
      ? at.hears[0]
      : undefined;
    return { id: each, angle: heard?.get(each) ?? towards(from, places.get(moved ?? holding ?? each)!) };
  });
}
