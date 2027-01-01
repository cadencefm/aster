// How far a level can be turned, and what a shape does to it on the way.
import { fromDb, inDb } from "./decibels.ts";
import { clamp } from "./model.ts";

/** The bottom of a fader, where it's off, and the top, in dB. */
export const QUIETEST = -40, LOUDEST = 12;

/** A level on its fader, in dB. All the way down is off. */
export const toFader = (level: number): number => Math.max(QUIETEST, inDb(level));
export const fromFader = (db: number): number => db <= QUIETEST ? 0 : fromDb(db);

/** Where a level is on its fader, from 0 where it's off to 1 at the top. */
export function travel(level: number): number {
  return clamp((inDb(level) - QUIETEST) / (LOUDEST - QUIETEST), 0, 1);
}

/**
 * A level moved along its fader by so many dB. Something that's off starts from
 * the bottom, so a shape can bring it in, and moving it back to the bottom turns it off.
 */
export function faded(level: number, by: number): number {
  if (by === 0) return level;
  return fromFader(Math.min(LOUDEST, toFader(level) + by));
}

/** How far to one side something is once it's moved. Nothing goes further than all the way. */
export function aside(side: number, by: number): number {
  return clamp(side + by, -1, 1);
}
