// What a drive and a compressor do to what goes through them, each as one curve. The
// sound goes by these and so do the rings, so what you see is what you hear.
import type { Compressor } from "./model.ts";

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

/** How firm it has to be to hold the loudest things this far down. */
export function ratioFor(held: number, over: number): number {
  const most = Math.max(1, -over);
  return 1 / Math.max(0.05, 1 - Math.min(held, most) / most);
}
