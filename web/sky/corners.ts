// Where what's wired to a ring sits when the window has no room beside it. A ring is round and a window
// isn't, so there's always some room in the corners.
import type { Id } from "../song/model.ts";
import { apart, between, type Point, type Ring, TAU } from "./ring.ts";
import type { Seat } from "./seats.ts";

/** The least room between a seat and the ring, and beyond a seat for its name. */
const CLEAR = 8, EDGE = 5, NAME = 20;
/** Two seats have this much between them, so there's room for a name, or this much when it has to be less. */
const APART = 20, TIGHT = 4;
/** However many there are, each is still big enough to press. */
const LEAST = 12;

/** The room round the ring. All of it is measured from the ring's middle. */
export interface Around {
  /** How big the ring is, with any names that go round it. */
  readonly r: number;
  /** How far beyond that anything sits when there's plenty of room. */
  readonly far: number;
  /** How far it is to the sides, and to the top and bottom. */
  readonly across: number;
  readonly down: number;
  /** What already has the top left corner, if anything does. */
  readonly taken: Ring | null;
}

/** How many can sit in each corner, clockwise from the top right. */
export function holds(around: Around): number[] {
  return [0, 1, 2, 3].map((corner) => {
    let count = 0;
    while (along(corner, count + 1, LEAST, TIGHT, around).fit) count++;
    return count;
  });
}

/** Give each seat a place in the corner it's already in, in the same order, and as big as they can all be. */
export function corners(
  seats: ReadonlyMap<Id, Seat>,
  sizeOf: (id: Id) => number,
  around: Around,
): Map<Id, Ring> {
  const all: [Id, number][][] = [[], [], [], []];
  for (const [id, { angle }] of seats) {
    const turn = (angle / TAU + 1) % 1;
    all[Math.floor(turn * 4)]!.push([id, turn]);
  }
  return new Map(all.flatMap((here, corner) => {
    if (!here.length) return [];
    const ids = here.toSorted((a, b) => a[1] - b[1]).map(([id]) => id);
    // Going clockwise, every other corner begins at the top or the bottom and not at the side.
    if (corner % 2 === 0) ids.reverse();
    let most = Math.max(LEAST, ...ids.map(sizeOf)), gap = APART;
    let places = along(corner, ids.length, most, gap, around);
    // They get smaller first, and only then closer together.
    while (!places.fit && (most > LEAST || gap > TIGHT)) {
      if (most > LEAST) most = Math.max(LEAST, most - 1);
      else gap--;
      places = along(corner, ids.length, most, gap, around);
    }
    return ids.map((id, i): [Id, Ring] => [id, { ...places.at[i]!, r: Math.min(sizeOf(id), most) }]);
  }));
}

/** Places for this many of this size, up or down the edge of the window and back in along its top or bottom. */
function along(
  corner: number,
  count: number,
  size: number,
  gap: number,
  { r, far, across, down, taken }: Around,
) {
  const x = Math.min(across - size - EDGE, r + far + size), y = Math.min(down - size - NAME, r + far + size);
  // Far enough from the ring, and from halfway round to the next corner.
  const near = r + size + CLEAR, half = size + gap / 2;
  const from = (out: number) => Math.max(half, Math.sqrt(Math.max(0, near * near - out * out)));
  const mine = corner === 3 ? taken : null;
  const end = mine ? Math.min(y, -mine.y - mine.r - 2 * NAME - size) : y, start = Math.min(from(x), end);
  const up = end - start, over = mine ? 0 : Math.max(0, x - from(y));
  const right = corner < 2 ? 1 : -1, below = corner === 1 || corner === 2 ? 1 : -1;
  // They spread out evenly, and go right to both ends when that's the only way to have room for a name each.
  const each = (up + over) / count, ends = count > 1 && each < 2 * size + gap;
  const at = Array.from({ length: count }, (_, i): Point => {
    const far = ends ? i / (count - 1) * (up + over) : (i + 0.5) * each;
    return { x: right * (x - between(far - up, 0, over)), y: below * (start + between(far, 0, up)) };
  });
  const roomy = at.every((one, i) => i === 0 || apart(one, at[i - 1]!) >= 2 * size + gap);
  return { at, fit: roomy && from(x) <= end };
}
