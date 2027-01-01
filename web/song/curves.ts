// What a drive and a compressor do to what goes through them, each as one curve. The
// sound goes by these and so do the rings, so what you see is what you hear.
import { clamp, type Compressor, limits } from "./model.ts";

/** As sharp as a corner gets. Straight off would have no curve to work from. */
const SHARPEST = 0.98;

/** What comes out of a drive for what goes in. The ceiling is at 1. */
export function flatten(value: number, edge: number): number {
  const knee = SHARPEST * edge, size = Math.abs(value);
  if (size <= knee) return value;
  return Math.sign(value) * (knee + (1 - knee) * Math.tanh((size - knee) / (1 - knee)));
}

/** The area under that curve, from 0. */
export function area(value: number, edge: number): number {
  const knee = SHARPEST * edge, size = Math.abs(value);
  if (size <= knee) return size * size / 2;
  const over = (size - knee) / (1 - knee);
  const bend = over - Math.LN2 + Math.log1p(Math.exp(-2 * over));
  return knee * knee / 2 + knee * (size - knee) + (1 - knee) ** 2 * bend;
}

/** How gradually it starts, in dB either side of where it does. */
const KNEE = 3;
/** How far a compressor holds things down when what it goes by is this loud, both in dB. */
export function heldBack(loud: number, { over, ratio }: Pick<Compressor, "over" | "ratio">): number {
  const past = loud - over, slope = 1 - 1 / ratio;
  if (past <= -KNEE) return 0;
  return past >= KNEE ? slope * past : slope * (past + KNEE) ** 2 / (4 * KNEE);
}

/**
 * How firm it has to be to hold the loudest things down this much more than it does, in dB. If it only starts
 * near the top there's hardly anything to hold down, so there it takes more than it says, or you couldn't set it.
 */
export function firmer({ over, ratio }: Pick<Compressor, "over" | "ratio">, by: number): number {
  const slope = 1 - 1 / ratio + by / Math.max(6, -over);
  return 1 / (1 - clamp(slope, 0, 1 - 1 / limits.squeeze[1]));
}
