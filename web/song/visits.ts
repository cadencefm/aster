// The song from start to end: which section it visits when, and how long all of it is.
import { get, type Id, once, type Section, type Song, STEPS_PER_BAR, type Visit } from "./model.ts";

/** A visit, with the step it starts on and how many it lasts. */
export interface Spot {
  readonly index: number;
  readonly start: number;
  readonly steps: number;
  readonly section: Section;
  readonly visit: Visit;
}

export const spots = once((song: Song): readonly Spot[] => {
  let start = 0;
  return song.visits.map((visit, index) => {
    const section = get(song, visit.section, "section"), steps = section.bars * STEPS_PER_BAR;
    const spot = { index, start, steps, section, visit };
    start += steps;
    return spot;
  });
});

/** How many steps all of it lasts. */
export function lengthOf(song: Song): number {
  const last = spots(song).at(-1);
  return last ? last.start + last.steps : 0;
}

export function spotAt(song: Song, step: number): Spot | undefined {
  return spots(song).findLast(({ start }) => start <= step);
}

/** Every time the song visits a section. */
export const spotsOf = (song: Song, section: Id) =>
  spots(song).filter(({ visit }) => visit.section === section);
