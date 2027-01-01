// A level is what a sound is multiplied by. Loudness is heard in decibels, where 6 more is about twice the level.
import { clamp } from "./model.ts";

/** A level in dB. Nothing at all is infinitely far down. */
export const inDb = (level: number): number => 20 * Math.log10(level);
export const fromDb = (db: number): number => 10 ** (db / 20);

/** A sound has died away once it's this many dB down. */
export const AWAY = 60;
/** What falls away evenly in dB is e to the power of minus this once it's that far down. */
export const FALL = Math.log(fromDb(AWAY));

/** How far up a level is, from 0 when it's this many dB down to 1 at full. */
export const upFrom = (down: number, level: number): number => clamp(1 + inDb(level) / down, 0, 1);
