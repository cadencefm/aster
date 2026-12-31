// What gathers around the ring you're at, and where each of those things sits.
import { get, type Id, type Place, type Song, wires } from "../song/model.ts";
import { type Point, TAU } from "./ring.ts";

/** The song's own ring. It holds the visits, so it isn't one of the things. */
export const SCORE = "score";

/** Everything directly wired to a thing. */
export function neighbours(song: Song, id: Id): Id[] {
  if (id === SCORE) return [...new Set(song.visits.map((visit) => visit.section))];
  const near = wires(song).flatMap((wire) =>
    wire.from === id ? [wire.to] : wire.to === id ? [wire.from] : []
  );
  return [...new Set(near)];
}

/** Where a neighbour sits around the ring you're at, and the most room it can take. */
export interface Seat {
  readonly angle: number;
  readonly room: number;
}

/**
 * Seat neighbours in the four corners, because the compass needs the sides. They
 * keep their order around the ring, each near the angle it came from, and a full
 * corner leaves each of them less room.
 */
export function seats(near: readonly { id: Id; angle: number }[], out: number): Map<Id, Seat> {
  const around = near.toSorted((a, b) => a.angle - b.angle);
  const counts = [0, 0, 0, 0];
  for (const { angle } of around) {
    const cost = (corner: number) => off(angle, (corner + 0.5) * TAU / 4) + counts[corner]! * 1.4;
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
function off(a: number, b: number): number {
  return Math.abs(((a - b + TAU * 1.5) % TAU) - TAU / 2);
}

/** The angle from one place to another, clockwise from straight up. */
function towards(from: Point, to: Point): number {
  return (Math.atan2(to.x - from.x, from.y - to.y) + TAU) % TAU;
}

/** Sections sit beside the first place the song uses them. */
function firstHeard(song: Song): Map<Id, number> {
  const angles = new Map<Id, number>();
  const bars = song.visits.map((visit) => get(song, visit.section, "section").bars);
  const all = bars.reduce((sum, each) => sum + each, 0);
  let start = 0;
  song.visits.forEach((visit, i) => {
    if (!angles.has(visit.section)) angles.set(visit.section, (start + bars[i]! / 2) / all * TAU);
    start += bars[i]!;
  });
  return angles;
}

/** The direction each neighbour comes from, clockwise from straight up. */
export function directions(song: Song, id: Id, places: ReadonlyMap<Id, Point>): { id: Id; angle: number }[] {
  const from = places.get(id)!;
  const heard = id === SCORE ? firstHeard(song) : null;
  return neighbours(song, id).map((each) => ({
    id: each,
    angle: heard?.get(each) ?? towards(from, places.get(each)!),
  }));
}

/** The song's ring has a place in the sky too, in the clear near its sections. It stays put while it can. */
export function songPlace(song: Song, now: Place | null): Place {
  const clear = (at: Place, room: number) =>
    song.things.every((each) => Math.hypot(each.at.x - at.x, each.at.y - at.y) > room);
  if (now && clear(now, 120)) return now;
  const parts = neighbours(song, SCORE).map((id) => get(song, id, "section").at);
  const middle = {
    x: parts.reduce((sum, each) => sum + each.x, 0) / parts.length,
    y: parts.reduce((sum, each) => sum + each.y, 0) / parts.length,
  };
  for (let out = 0; out <= 1200; out += 20) {
    for (let i = 0; i < (out ? 24 : 1); i++) {
      const angle = i / 24 * TAU;
      const at = { x: middle.x + Math.sin(angle) * out, y: middle.y + Math.cos(angle) * out };
      if (clear(at, 170)) return at;
    }
  }
  return middle;
}
