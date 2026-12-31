// What the compass offers: something to do straight away, or rings to choose from.
import type { Choice, Option } from "../desk.ts";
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
