// Where you're looking from, and how the view travels.
import type { Point } from "./ring.ts";

export interface View extends Point {
  readonly zoom: number;
}

/**
 * Part of the way from one view to another. One point of the sky stays still on
 * screen and everything else moves straight away from it or towards it, so what
 * you're going to never swings out of sight first.
 */
export function part(from: View, to: View, done: number): View {
  const zoom = from.zoom * (to.zoom / from.zoom) ** done;
  const alike = Math.abs(to.zoom / from.zoom - 1) < 1e-6;
  const left = alike ? 1 - done : (1 / zoom - 1 / to.zoom) / (1 / from.zoom - 1 / to.zoom);
  return { x: to.x + (from.x - to.x) * left, y: to.y + (from.y - to.y) * left, zoom };
}

/** How far apart two views look, in pixels. */
export function between(a: View, b: View): number {
  return Math.hypot(a.x - b.x, a.y - b.y) * b.zoom + Math.abs(Math.log(a.zoom / b.zoom)) * 300;
}
