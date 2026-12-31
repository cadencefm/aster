// What the compass offers: something to do straight away, or rings to choose from.
import type { Choice, Option } from "../desk.ts";
import { find, type Id, type Song, type Thing } from "../song/model.ts";
import { heardIn } from "../song/play.ts";
import type { Way } from "./fan.ts";

export type Compass = Partial<Record<Way, Option>>;

/** How many rings you can still tell apart around another. */
export const MANY = 24;

/** The rings you could have. One that can't be made is left out, unless none of them can. */
export function rings(makes: readonly (() => Choice)[]): Choice[] {
  let why: unknown;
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
  return song.visits.flatMap(({ section }, i) => inside.has(section) ? [i] : []);
}

/**
 * What to offer when there's too much to choose from: what isn't played anywhere
 * yet, then whatever is heard nearest in the song. The rest can be dragged on.
 */
export function nearest<T extends Thing>(song: Song, to: Id, among: readonly T[], room = MANY): readonly T[] {
  if (among.length <= room) return among;
  const heard = visitsOf(song, to), here = heard.length ? heard : [song.visits.length];
  const far = new Map(among.map(({ id }) => {
    const there = visitsOf(song, id);
    return [id, there.length ? Math.min(...there.flatMap((a) => here.map((b) => Math.abs(a - b)))) : -1];
  }));
  return among.toSorted((a, b) => far.get(a.id)! - far.get(b.id)!).slice(0, room);
}

/** What you're choosing, and what to do when it isn't here. */
export const asking = (what: string, all: number, room = MANY): string =>
  all > room ? `${what} Drag anything else here.` : what;
