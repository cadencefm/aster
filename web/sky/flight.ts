// How long a light is on its way along each line. They all go at one speed: in a bar, one could get from the core
// to the edge of the sky. So how long its line is out there decides how early a light leaves, and coming closer
// doesn't change that.
import { alongOne } from "../song/effects.ts";
import { CORE, joined, type Song, STEPS_PER_BAR, type Where, type Wire, wires } from "../song/model.ts";
import { type Spot, spots } from "../song/visits.ts";
import type { Orbits, Sky } from "./orbits.ts";
import { across, type Ends, far, lane, visitLane } from "./paths.ts";
import type { Point, Ring } from "./ring.ts";

export class Flights {
  readonly song: Song;
  readonly of: Orbits;
  /** How many steps a light that goes as far as any does is on its way. */
  readonly longest: number;
  readonly #between = new Map<string, number>();
  readonly #visits: readonly (number | undefined)[];

  constructor(song: Song, of: Orbits) {
    this.song = song;
    this.of = of;
    // The sky as it is before anyone looks at it from somewhere.
    const sky: Sky = { middle: { x: 0, y: 0 }, scale: 1, of };
    const ring = (id: Where): Ring => of.places.get(id)!;
    const steps = (path: readonly Point[]) => far(path) / of.edge * STEPS_PER_BAR;
    for (const wire of wires(song)) {
      const ends = seen(song, of, wire);
      if (!ends) continue;
      const [from, to] = [ring(ends[0]), ring(ends[1])];
      const long = steps(lane(sky, ends, [from, to], ring) ?? across(from, to));
      this.#between.set(joined(wire.from, wire.to), long).set(joined(wire.to, wire.from), long);
    }
    this.#visits = spots(song).map((spot) =>
      of.places.has(CORE) && of.places.has(spot.section.id)
        ? steps(visitLane(sky, song, spot, ring))
        : undefined
    );
    this.longest = [...this.#between.values(), ...this.#visits]
      .reduce<number>((most, each) => Math.max(most, each ?? 0), 0);
  }

  /** How many steps it takes along the line between two things in the sky, whichever you name first. */
  between(from: Where, to: Where): number | undefined {
    return this.#between.get(joined(from, to));
  }

  /** How many it takes from the core out to one of the times a section is heard, if that's in the sky. */
  out({ index }: Spot): number | undefined {
    return this.#visits[index];
  }
}

/** The two rings you see a line go between in the whole sky, if it's there to see. */
function seen(song: Song, { places }: Orbits, { verb, from, to }: Wire): Ends | null {
  // An effect on only one line has none of its own. It's on the way along that one.
  const on = verb === "through" ? alongOne(song).get(from) : undefined;
  // What a ring keeps is out of sight inside it, so the line stops there.
  const outside = (id: Where): Where => {
    const keeper = places.get(id)?.within;
    return keeper === undefined ? id : outside(keeper);
  };
  const ends = [outside(on?.from ?? from), outside(on?.to ?? to)] as const;
  // While you try something, it's in the song before it has a place in the sky.
  return ends[0] !== ends[1] && ends.every((id) => places.has(id)) ? ends : null;
}
