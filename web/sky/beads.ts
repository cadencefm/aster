// Where a drive sits on a line. Both the painter and your hands ask here, so
// what you see is what you can take hold of.
import { type Bead } from "../song/driving.ts";
import { across, along } from "./paths.ts";
import { between, mix, type Point, type Ring } from "./ring.ts";

/** Where a line stops carrying notes and starts carrying sound, from 0 at the notes to 1 at the section. */
export const SOUNDS = 0.24;
/** The stretch of a line where beads sit, all of it past there. */
const FIRST = 0.36, LAST = 0.92;
/** How big a bead is, up close and in the sky. */
const CLOSE = 11, FAR = 3.4;

/** How far along its line a bead is. */
const share = ({ place, of }: Bead) => mix(FIRST, LAST, (place + 0.5) / of);

/** A bead on a line that goes straight from one ring to another. */
export function onLine(bead: Bead, from: Ring, to: Ring): Ring {
  const path = across(from, to), ends = Math.hypot(to.x - from.x, to.y - from.y) - from.r - to.r;
  const room = ends * (LAST - FIRST) / bead.of * 0.42;
  return { ...along(path, share(bead)), r: between(room, 3, CLOSE) };
}

/** A bead in the sky, where its line turns in to the section. Each line has a lane, so this says which one it's on. */
export function onLane(bead: Bead, to: Point, middle: Point, out: number, scale: number): Ring {
  const r = FAR * between(scale * 1.7, 0.55, 1);
  const angle = Math.atan2(to.x - middle.x, middle.y - to.y) +
    (bead.place - (bead.of - 1) / 2) * r * 2.4 / Math.max(1, out);
  return { x: middle.x + Math.sin(angle) * out, y: middle.y - Math.cos(angle) * out, r };
}

/** Where along a straight line a point is, and how far off it. */
export function offLine(from: Ring, to: Ring, at: Point): { along: number; off: number } {
  const path = across(from, to);
  let best = 0, off = Infinity;
  path.forEach((p, i) => {
    const far = Math.hypot(p.x - at.x, p.y - at.y);
    if (far < off) [best, off] = [i, far];
  });
  return { along: best / (path.length - 1), off };
}

/** Which place on the line this is, among so many. */
export function placeAt(along: number, of: number): number {
  return between(Math.floor((along - FIRST) / (LAST - FIRST) * of), 0, of - 1);
}
