// How long a light is on its way along each line. They all go at one speed: in a bar, one could get from the core
// to the edge of the sky. So how long its line is out there decides how early a light leaves, and coming closer
// doesn't change that.
import { joined, type Song, STEPS_PER_BAR, type Where, wires } from "../song/model.ts";
import { type Spot, spots } from "../song/visits.ts";
import type { Orbits, Sky } from "./orbits.ts";
import { across, far, lane, visitLane } from "./paths.ts";
import type { Point, Ring } from "./ring.ts";

export class Flights {
  readonly song: Song;
  readonly of: Orbits;
  /** How many steps a light that goes as far as any does is on its way. */
  readonly longest: number;
  readonly #between = new Map<string, number>();
  readonly #visits: readonly number[];

  constructor(song: Song, of: Orbits) {
    this.song = song;
    this.of = of;
    // The sky as it is before anyone looks at it from somewhere.
    const sky: Sky = { middle: { x: 0, y: 0 }, scale: 1, of };
    const ring = (id: Where): Ring => {
      const { x, y, r, within } = of.places.get(id)!;
      if (within === undefined) return { x, y, r };
      const keeper = ring(within);
      return { x: keeper.x + x, y: keeper.y + y, r };
    };
    const steps = (path: readonly Point[]) => far(path) / of.edge * STEPS_PER_BAR;
    let longest = 0;
    for (const { from, to } of wires(song)) {
      if (!of.places.has(from) || !of.places.has(to)) continue;
      const long = steps(lane(sky, [from, to], ring) ?? across(ring(from), ring(to)));
      this.#between.set(joined(from, to), long).set(joined(to, from), long);
      longest = Math.max(longest, long);
    }
    this.#visits = spots(song).map((spot) => steps(visitLane(sky, song, spot, ring)));
    this.longest = this.#visits.reduce((most, each) => Math.max(most, each), longest);
  }

  /** How many steps it takes along the line between two things, whichever you name first, if they have one. */
  between(from: Where, to: Where): number | undefined {
    return this.#between.get(joined(from, to));
  }

  /** How many it takes from the core out to one of the times a section is heard. */
  out({ index }: Spot): number | undefined {
    return this.#visits[index];
  }
}
