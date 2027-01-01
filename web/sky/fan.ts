// Where choices open: beside the ring you're at, on the side of the key you pressed.
import type { Stage } from "./layout.ts";
import { between, type Ring, TAU } from "./ring.ts";

export const ways = ["up", "right", "down", "left"] as const;
export type Way = (typeof ways)[number];
export const opposite: Readonly<Record<Way, Way>> = { up: "down", right: "left", down: "up", left: "right" };

/** How many rings you can still tell apart around another. More than this, and they turn like a wheel. */
export const MANY = 24;
export const turns = (count: number) => count > MANY;

const quarters: Readonly<Record<Way, number>> = { up: 0, right: 1, down: 2, left: 3 };
/** Between two choices, and beyond one for its name. */
const GAP = 26, NAME = 24, EDGE = 12;
/** The least room that can hold as many as there can be. */
const LEAST = 45;
/** On a wheel: how much bigger the middle one is, the gap between two, and how many you see either side. */
const NEAREST = 1.4, CLOSE = 14, SEEN = 6;

/** A place for a choice. One that's out of sight round a wheel has no light. */
interface Seat extends Ring {
  readonly light: number;
}

/** The room there is for choices, from the middle. In a small window they go over its edge, so there's always some. */
function room({ width, height, top, bottom }: Stage) {
  const wide = Math.max(width / 2 - EDGE, LEAST), tall = Math.max((height - top - bottom) / 2 - NAME, LEAST);
  return { wide, tall, size: between(Math.min(wide, tall) * 0.095, 20, 36) };
}

/** Put seats round a ring, as near to it as the window lets them all be. */
function round(way: Way, around: Ring, out: number, r: number, { width, height, top, bottom }: Stage) {
  const x = between(around.x, out + r + EDGE, width - out - r - EDGE);
  const y = between(around.y, top + out + r + NAME, height - bottom - out - r - NAME);
  // The first is always leftmost or highest, so they read the same way on every side.
  const onwards = way === "up" || way === "right" ? 1 : -1;
  return (along: number) => {
    const angle = quarters[way] * TAU / 4 + onwards * along;
    return { x: x + Math.sin(angle) * out, y: y - Math.cos(angle) * out };
  };
}

/**
 * Choices spread out from the middle of their side, and go all the way round
 * when there are enough of them. All of them stay in the window, even when the
 * ring doesn't. When there are too many, they turn past the middle instead.
 */
export function fan(way: Way, count: number, around: Ring, stage: Stage, turned = 0): Seat[] {
  if (turns(count)) return wheel(way, count, around, stage, turned);
  const { wide, tall, size } = room(stage);
  const out = Math.min(around.r + size * 2.2, wide - size, tall - size);
  const step = Math.min(TAU / count, 2 * Math.asin(Math.min(1, (size + GAP / 2) / out)));
  const r = Math.min(size, out * Math.sin(Math.min(step, TAU / 4) / 2) - 3);
  const at = round(way, around, out, r, stage);
  return Array.from({ length: count }, (_, i) => ({ ...at((i - (count - 1) / 2) * step), r, light: 1 }));
}

/** How far a choice is past the middle of a wheel, the short way round. */
export function past(i: number, turned: number, count: number): number {
  const far = (((i - turned) % count) + count) % count;
  return far > count / 2 ? far - count : far;
}

/** The one in the middle is biggest and brightest, and the rest get smaller and fainter as they curve away. */
function wheel(way: Way, count: number, around: Ring, stage: Stage, turned: number): Seat[] {
  const { wide, tall, size } = room(stage), most = size * NEAREST;
  const out = Math.min(around.r + size * 2.4, wide - most, tall - most);
  const at = round(way, around, out, most, stage);
  return Array.from({ length: count }, (_, i) => {
    const far = past(i, turned, count), seen = between(far, -SEEN - 1, SEEN + 1);
    const light = Math.max(0, 1 - Math.abs(far) / (SEEN + 0.5)) ** 1.3;
    return { ...at(along(seen, size) / out), r: size * (0.5 + 0.9 / (1 + (seen / 1.3) ** 2)), light };
  });
}

/** How far round a wheel a choice sits. It adds up the widths of those between it and the middle. */
const along = (far: number, size: number) =>
  2 * size * (0.5 * far + 0.9 * 1.3 * Math.atan(far / 1.3)) + CLOSE * far;

/** How far you move across the middle of a wheel to turn it by one. */
export const notch = (stage: Stage) => along(1, room(stage).size);

/** How close to a choice still means it. */
export const reachOf = (ring: Ring) => ring.r + GAP / 2;
