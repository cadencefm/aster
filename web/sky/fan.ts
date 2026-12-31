// Where choices open: beside the ring you're at, on the side of the key you pressed.
import type { Stage } from "./layout.ts";
import { between, type Ring, TAU } from "./ring.ts";

export type Way = "up" | "right" | "down" | "left";
export const opposite: Readonly<Record<Way, Way>> = { up: "down", right: "left", down: "up", left: "right" };

const quarters: Readonly<Record<Way, number>> = { up: 0, right: 1, down: 2, left: 3 };
/** Between two choices, and beyond one for its name. */
const GAP = 26, NAME = 24, EDGE = 12;

/**
 * Choices spread out from the middle of their side, and go all the way round
 * when there are enough of them. The first is always leftmost or highest, so
 * they read the same way on every side. All of them stay in the window, even
 * when the ring doesn't.
 */
export function fan(way: Way, count: number, around: Ring, stage: Stage): Ring[] {
  const { width, height, top, bottom } = stage;
  const wide = width / 2 - EDGE, tall = (height - top - bottom) / 2 - NAME;
  const size = between(Math.min(wide, tall) * 0.095, 20, 36);
  const out = Math.min(around.r + size * 2.2, wide - size, tall - size);
  const step = Math.min(TAU / count, 2 * Math.asin(Math.min(1, (size + GAP / 2) / out)));
  const r = Math.min(size, out * Math.sin(Math.min(step, TAU / 4) / 2) - 3);
  const x = between(around.x, out + r + EDGE, width - out - r - EDGE);
  const y = between(around.y, top + out + r + NAME, height - bottom - out - r - NAME);
  const onwards = way === "up" || way === "right" ? 1 : -1;
  return Array.from({ length: count }, (_, i) => {
    const angle = quarters[way] * TAU / 4 + onwards * (i - (count - 1) / 2) * step;
    return { x: x + Math.sin(angle) * out, y: y - Math.cos(angle) * out, r };
  });
}

/** How close to a choice still means it. */
export const reachOf = (ring: Ring) => ring.r + GAP / 2;
