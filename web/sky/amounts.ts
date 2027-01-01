// How an amount is written, so a ring and the dial for it always say the same thing.
import { QUIETEST } from "../song/fader.ts";

/** To one place, and without it when it's whole. */
export const decimal = (value: number) => String(Math.round(value * 10) / 10 || 0).replace("-", "−");

/** How far up a fader is, in dB. All the way down is off. */
export function loudness(dB: number): string {
  if (dB <= QUIETEST) return "off";
  return `${Math.round(dB * 10) > 0 ? "+" : ""}${decimal(dB)} dB`;
}
