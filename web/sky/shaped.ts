// A shape as a line round a ring: further out is further from where things rest.
import type { Shape } from "../song/model.ts";
import { levelAt } from "../song/shape.ts";
import { loudOut, mix, on, type Point, type Ring } from "./ring.ts";

/** Points round a whole ring for a smooth line. */
const SLICES = 160;

/** A stretch of time round a ring, and the band the line moves in. */
export interface Lane {
  /** In turns, from where the shape begins to where it stops. */
  readonly from: number;
  readonly to: number;
  /** How many steps it goes through on the way. */
  readonly steps: number;
  readonly out: (height: number) => number;
}

/** The line itself, turning exactly where its corners are. */
export function lineOf(ring: Ring, shape: Shape, { from, to, steps, out }: Lane): Point[] {
  const line: Point[] = [];
  const at = (step: number, height: number) => line.push(on(ring, mix(from, to, step / steps), out(height)));
  let before = 0;
  const reach = (step: number, height: number) => {
    const slices = Math.ceil((to - from) * SLICES * (step - before) / steps);
    for (let i = 1; i < slices; i++) {
      const between = mix(before, step, i / slices);
      at(between, levelAt(shape, between % shape.steps));
    }
    at(step, height);
    before = step;
  };
  at(0, levelAt(shape, 0));
  for (let start = 0; start < steps; start += shape.steps) {
    for (const corner of shape.corners) {
      if (start + corner.at > steps) break;
      reach(start + corner.at, corner.height);
    }
  }
  reach(steps, levelAt(shape, steps % shape.steps));
  return line;
}

/** Where each corner is in the shape's own ring. */
export function cornerOf(ring: Ring, { steps, corners }: Shape, index: number): Point {
  const { at, height } = corners[index]!;
  return on(ring, at / steps, loudOut(height));
}

export const whole = ({ steps }: Shape): Lane => ({ from: 0, to: 1, steps, out: loudOut });
