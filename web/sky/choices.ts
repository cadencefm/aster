// What the compass offers: something to do straight away, or rings to choose from.
import type { Choice, Option } from "../desk/option.ts";
import { find, type Id, type Song, type Thing } from "../song/model.ts";
import { spots } from "../song/visits.ts";
import { heardIn } from "../song/ways.ts";
import { MANY, type Way } from "./fan.ts";

export type Compass = Partial<Record<Way, Option>>;

/** The rings you could have. One that can't be made is left out, unless none of them can. */
export function rings(makes: readonly (() => Choice)[]): Choice[] {
  let why: unknown = new Error("There's nothing to choose from yet.");
  const made = makes.flatMap((make) => {
    try {
      return [make()];
    } catch (error) {
      why = error;
      return [];
    }
  });
  if (!made.length) throw why;
  return made;
}

/** Where the song is when you can hear a thing. One that isn't played yet would come next, at the end. */
function visitsOf(song: Song, id: Id): number[] {
  const inside = new Set(heardIn(song, id).map((section) => section.id));
  if (find(song, id)?.kind === "section") inside.add(id);
  return spots(song).flatMap(({ section, index }) => inside.has(section.id) ? [index] : []);
}

/**
 * What fits stays in the order you made it. When there's so much that you have to
 * turn through it, what isn't played anywhere yet comes first, then whatever is
 * heard nearest in the song. `besides` is how many other choices go with it.
 */
export function nearest<T extends Thing>(song: Song, to: Id, among: readonly T[], besides = 0): readonly T[] {
  if (among.length + besides <= MANY) return among;
  const heard = visitsOf(song, to), here = heard.length ? heard : [song.visits.length];
  const far = new Map(among.map(({ id }) => {
    const there = visitsOf(song, id);
    return [id, there.length ? Math.min(...there.flatMap((a) => here.map((b) => Math.abs(a - b)))) : -1];
  }));
  return among.toSorted((a, b) => far.get(a.id)! - far.get(b.id)!);
}
