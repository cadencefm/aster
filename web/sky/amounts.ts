// How an amount is written, so a ring, the dial for it and the words about it always say the same thing.
import { QUIETEST } from "../song/fader.ts";

/** To one place, and without it when it's whole. */
export const decimal = (value: number) => String(Math.round(value * 10) / 10 || 0).replace("-", "−");

/** So many of something. */
export const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

/** How long something lasts that takes a second or more. */
export const lasting = (long: number) => `${long.toFixed(1)} s`;

/** How much harder a compressor makes it to get louder. */
export const squeeze = (ratio: number) => `${decimal(ratio)}:1`;

/** How far to one side something sits. Null is in the middle. */
export function leaning(side: number): string | null {
  const far = Math.round(Math.abs(side) * 100);
  return far ? `${far}% ${side < 0 ? "left" : "right"}` : null;
}

/** How far up a fader is, in dB. All the way down is off. */
export function loudness(dB: number): string {
  if (dB <= QUIETEST) return "off";
  return `${Math.round(dB * 10) > 0 ? "+" : ""}${decimal(dB)} dB`;
}
