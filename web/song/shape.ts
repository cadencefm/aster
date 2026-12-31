// Shapes you draw. A shape has no sound of its own. While a section plays it, it
// moves what it's wired to: how open a filter is, how high a wave, how hard something's driven, or a knob on a strip.
import {
  clamp,
  type Compressor,
  type Corner,
  type Drive,
  type Filter,
  find,
  get,
  type Id,
  limits,
  type Shape,
  type Song,
  type Strip,
  type Target,
  type Thing,
  type Wave,
} from "./model.ts";
import { put } from "./things.ts";

/** How high a shape is at a step. After its last corner it goes back to its first. */
export function levelAt({ steps, corners }: Pick<Shape, "steps" | "corners">, step: number): number {
  let low = -1, high = corners.length;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (corners[middle]!.at <= step) low = middle;
    else high = middle;
  }
  const from = corners[low] ?? corners.at(-1)!, to = corners[high] ?? corners[0]!;
  const start = low < 0 ? from.at - steps : from.at, end = high === corners.length ? to.at + steps : to.at;
  return end > start ? from.height + (to.height - from.height) * (step - start) / (end - start) : from.height;
}

/** The name of one thing a shape can move. What moves the same thing adds up under it. */
export function dialOf({ of, dial }: Target): string {
  return dial === undefined ? of : `${of} ${typeof dial === "string" ? dial : `to ${dial.sends}`}`;
}

type Movable = Filter | Wave | Drive | Compressor | Strip;
/** Whether a shape can move a thing. */
export function movable(thing: Thing | undefined): thing is Movable {
  return thing !== undefined && ["filter", "wave", "drive", "compressor", "strip"].includes(thing.kind);
}

/** Everything about a thing that a shape can move, starting with what you'd reach for first. */
export function dials(thing: Movable): Target[] {
  const { id: of } = thing;
  if (thing.kind === "drive") return [{ of }, { of, dial: "level" }];
  if (thing.kind !== "strip") return [{ of }];
  const sends = thing.sends.map(({ to }): Target => ({ of, dial: { sends: to } }));
  return [{ of, dial: "level" }, ...sends, { of, dial: "side" }];
}

/** How far everything that shapes move is from where it rests, given where each shape has got to. */
export function lifts(song: Song, heads: ReadonlyMap<Id, number>): Map<string, number> {
  const all = new Map<string, number>();
  for (const [id, head] of heads) {
    const shape = find(song, id);
    if (shape?.kind !== "shape") continue;
    const height = levelAt(shape, head);
    for (const move of shape.moves) {
      const dial = dialOf(move);
      all.set(dial, (all.get(dial) ?? 0) + move.by * height);
    }
  }
  return all;
}

const height = (value: number) => Math.round(clamp(value, 0, 1) * 1000) / 1000;

/**
 * Draw from one place in a shape to the next, over whatever was between them.
 * Going past the top carries on from the start.
 */
export function drawTo(song: Song, id: Id, from: Corner, to: Corner): Song {
  const shape = get(song, id, "shape"), { steps } = shape;
  const way = Math.round(to.at) - Math.round(from.at), around = steps / 2;
  const by = way > around ? way - steps : way < -around ? way + steps : way;
  const start = Math.round(from.at), count = Math.abs(by), drawn = new Map<number, number>();
  for (let i = 0; i <= count; i++) {
    const at = (((start + Math.sign(by) * i) % steps) + steps) % steps;
    drawn.set(at, height(from.height + (to.height - from.height) * (count ? i / count : 1)));
  }
  // A shape that has been stretched can have corners between the steps.
  const others = shape.corners.filter((each) => !drawn.has(Math.round(each.at) % steps));
  const made = [...drawn].map(([at, height]) => ({ at, height }));
  return put(song, { ...shape, corners: [...others, ...made].toSorted((a, b) => a.at - b.at) });
}

/** How far a drawn line can stray before you'd notice. */
const CLOSE = 0.025;

/** Keep only the corners a drawn shape needs, so what's left is easy to take hold of. */
export function settle(song: Song, id: Id): Song {
  const shape = get(song, id, "shape"), { corners } = shape, last = corners.length - 1;
  const needed = (from: number, to: number, close: number): number[] => {
    const a = corners[from]!, b = corners[to]!;
    let worst = 0, far = close;
    for (let i = from + 1; i < to; i++) {
      const { at, height } = corners[i]!;
      const line = b.at > a.at ? a.height + (b.height - a.height) * (at - a.at) / (b.at - a.at) : a.height;
      if (Math.abs(height - line) > far) [worst, far] = [i, Math.abs(height - line)];
    }
    return worst ? [...needed(from, worst, close), worst, ...needed(worst, to, close)] : [];
  };
  if (last < 2) return song;
  let kept: number[], close = CLOSE;
  do kept = [0, ...needed(0, last, close), last]; while (kept.length > limits.corners && (close *= 1.5));
  return put(song, { ...shape, corners: kept.map((i) => corners[i]!) });
}

/**
 * Move one corner. It stays between its neighbours, and on the same step as one of them it makes a jump.
 * In a line that's been made shorter, the one before can be past the last whole step.
 */
export function moveCorner(song: Song, id: Id, index: number, to: Corner): Song {
  const shape = get(song, id, "shape"), { corners, steps } = shape;
  const low = corners[index - 1]?.at ?? 0, high = corners[index + 1]?.at ?? Math.max(low, steps - 1);
  const at = clamp(Math.round(to.at), low, high);
  return put(song, { ...shape, corners: corners.with(index, { at, height: height(to.height) }) });
}

/** Take a corner out. A shape always has one, so the last only goes back to the bottom. */
export function removeCorner(song: Song, id: Id, index: number): Song {
  const shape = get(song, id, "shape"), corners = shape.corners.toSpliced(index, 1);
  return put(song, { ...shape, corners: corners.length ? corners : [{ at: 0, height: 0 }] });
}

/** The same line taking longer or shorter to go round. */
export function stretched(shape: Shape, steps: number): Shape {
  const corners = shape.corners.map((each) => ({ ...each, at: each.at * steps / shape.steps }));
  return { ...shape, steps, corners };
}

export type Turn = "over" | "back" | "slower" | "faster";

export function turned(song: Song, id: Id, how: Turn): Song {
  const shape = get(song, id, "shape"), { steps, corners } = shape;
  switch (how) {
    case "over":
      return put(song, {
        ...shape,
        corners: corners.map((each) => ({ ...each, height: height(1 - each.height) })),
      });
    case "back": {
      const back = corners.toReversed().map((each) => ({ ...each, at: (steps - each.at) % steps }));
      return put(song, { ...shape, corners: back.toSorted((a, b) => a.at - b.at) });
    }
    case "slower":
    case "faster": {
      const next = how === "slower" ? steps * 2 : steps / 2;
      if (!Number.isInteger(next) || next > limits.shape[1]) {
        throw new Error("It can't go any further that way.");
      }
      return put(song, stretched(shape, next));
    }
  }
}
