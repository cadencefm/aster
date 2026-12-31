// Where an effect sits on a line. Both the painter and your hands ask here, so
// what you see is what you can take hold of.
import { type Bead, onSound } from "../song/effects.ts";
import { across, along, nearest } from "./paths.ts";
import { between, mix, type Point, type Ring } from "./ring.ts";

/** The stretch of a line where beads sit, from 0 where it starts to 1 where it's going. */
const FIRST = 0.08, LAST = 0.64;
/** How big a bead is, up close and in the sky. */
const CLOSE = 11, FAR = 3.4;

/** How far along its line a bead is. */
const share = ({ place, of }: Bead) => mix(FIRST, LAST, (place + 0.5) / of);

/**
 * The straight line a bead is on, the way things go along it: out from a section to
 * what it plays, or from a sound to the strip it comes out on.
 */
const way = (bead: Bead, from: Ring, to: Ring) =>
  onSound(bead) ? across(from, to) : across(from, to).toReversed();

/**
 * A bead on its straight line. A section asks for its effects on the way out, so
 * either way the one the sound goes through first comes first.
 */
export function onLine(bead: Bead, from: Ring, to: Ring): Ring {
  const path = way(bead, from, to);
  const ends = Math.hypot(from.x - to.x, from.y - to.y) - from.r - to.r;
  const room = ends * (LAST - FIRST) / bead.of * 0.42;
  return { ...along(path, share(bead)), r: between(room, 3, CLOSE) };
}

/** A bead in the sky, where its line turns in to where it's heard. Each line has a lane, so this says which one it's on. */
export function onLane(bead: Bead, to: Point, middle: Point, out: number, scale: number): Ring {
  const r = FAR * between(scale * 1.7, 0.55, 1);
  const angle = Math.atan2(to.x - middle.x, middle.y - to.y) +
    (bead.place - (bead.of - 1) / 2) * r * 2.4 / Math.max(1, out);
  return { x: middle.x + Math.sin(angle) * out, y: middle.y - Math.cos(angle) * out, r };
}

/** Where along that line a point is, and how far off it. */
export function offLine(bead: Bead, from: Ring, to: Ring, at: Point): { along: number; off: number } {
  return nearest(way(bead, from, to), at);
}

/** Which place on the line this is, among so many. */
export function placeAt(along: number, of: number): number {
  return between(Math.floor((along - FIRST) / (LAST - FIRST) * of), 0, of - 1);
}
