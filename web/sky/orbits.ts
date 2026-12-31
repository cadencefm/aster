// Where everything sits around the core. The core is in the middle, its
// sections go round it in the order you hear them, and what each one is made
// of goes round outside that. What a sound or a kit keeps to itself goes round
// it the same way, close in. All of it comes from the music, so nothing needs
// putting away.
import {
  get,
  type Id,
  isMaterial,
  keepers,
  kept,
  type Kind,
  sections,
  type Song,
  users,
} from "../song/model.ts";
import { mix, type Point, type Ring, TAU } from "./ring.ts";
import { CORE, firstHeard } from "./seats.ts";

/** How big each ring is in the sky, before you come any closer. */
export const sizes: Record<Kind, number> = {
  phrase: 44,
  chords: 44,
  beat: 44,
  follow: 34,
  section: 56,
  sound: 21,
  kit: 24,
  wave: 17,
  noise: 17,
  envelope: 17,
  filter: 17,
};

/** How big each kind is beside the ring you're at. */
export const besides: Readonly<Record<Kind, number>> = {
  ...sizes,
  sound: 28,
  wave: 25,
  noise: 25,
  envelope: 25,
  filter: 25,
};

/** How big something is beside the ring that keeps it, and how far out it goes round. */
const TUCKED = 0.2, CLOSE = 1.32;

/** Where a ring sits. Something kept by another ring has its place beside that one. */
export interface Place extends Ring {
  readonly within?: Id;
}

/** The way a part runs through the song, clockwise from where it comes in. */
export interface Line {
  readonly of: Id;
  /** Each unbroken stretch of sections that play it. It only passes the ones between. */
  readonly runs: readonly (readonly Id[])[];
}

export interface Orbits {
  /** A ring always comes before what it keeps. */
  readonly places: ReadonlyMap<Id, Place>;
  /** How far out each orbit is. */
  readonly orbits: readonly number[];
  /** How far out a wire travels between two things. */
  track(from: Id, to: Id): number;
  /** How far round to go from one thing to another without passing the start of the song. */
  turn(from: Id, to: Id): number;
  readonly lines: readonly Line[];
}

/** Room for names and wires between one orbit and the next, and between neighbours. */
const ROOM = 58, BESIDE = 30, TRACK = 9;
/** Room for the names of the sections, between them and the song. */
const INSIDE = 130;

export function orbits(song: Song): Orbits {
  const playing = song.visits.length > 0;
  const tucked = keepers(song), things = song.things.filter((thing) => !tucked.has(thing.id));
  const heard = firstHeard(song);
  const depths = depthsOf(song);
  const deepest = Math.max(0, ...depths.values());
  const angles = new Map<Id, number>(), radii: number[] = [];
  const inOrder = [...heard].toSorted((a, b) => a[1] - b[1]).map(([id]) => id);
  const usedBy = (id: Id) => outermost(song, users(song, id));
  const parts = things.filter((thing) =>
    isMaterial(thing) && usedBy(thing.id).some((to) => depths.get(to) === 1)
  );
  const bus = 30 + TRACK * parts.length;

  let edge = 0;
  const size = 72;
  if (playing) edge = size;
  radii.push(0);
  for (let depth = 1; depth <= deepest; depth++) {
    const here = things.filter((thing) => depths.get(thing.id) === depth);
    if (!here.length) {
      radii.push(edge);
      continue;
    }
    const wide = Math.max(...here.map((thing) => sizes[thing.kind]));
    const need = here.length * (2 * wide + BESIDE) / TAU;
    const alone = here.length === 1 && edge === 0;
    const band = depth === 1 ? (playing ? INSIDE : ROOM) : depth === 2 && edge > 0 ? bus : ROOM;
    const radius = alone ? 0 : Math.max(edge + band + wide, need);
    radii.push(radius);
    edge = radius + wide;

    const wanted = here.map((thing, i) => ({ id: thing.id, angle: wants(thing.id) + i * 1e-6 }))
      .toSorted((a, b) => a.angle - b.angle);
    const gap = radius ? Math.min(TAU / here.length, (2 * wide + BESIDE) / radius) : 0;
    apartBy(wanted.map(({ angle }) => angle), gap).forEach((angle, i) => angles.set(wanted[i]!.id, angle));
  }

  function wants(id: Id): number {
    const depth = depths.get(id)!;
    if (depth === 1) return heard.get(id) ?? TAU * 0.97;
    const inner = usedBy(id).filter((to) => depths.get(to)! < depth).map((to) => angles.get(to)!);
    if (!inner.length) return TAU * 0.97;
    // A part sits where it comes in.
    if (depth === 2) return Math.min(...inner);
    const middle = inner.reduce((sum, each) => sum + each, 0) / inner.length;
    // Further out, things sit just past what uses them, clear of its name.
    return middle + (sizes.phrase + BESIDE / 2) / Math.max(1, radii[depth - 1]!);
  }

  function runs(id: Id): Id[][] {
    const found: Id[][] = [];
    let before = false;
    for (const each of inOrder) {
      const plays = get(song, each, "section").parts.some((part) => part.plays === id);
      if (plays && before) found.at(-1)!.push(each);
      else if (plays) found.push([each]);
      before = plays;
    }
    return found;
  }

  const at = (angle: number, out: number): Point => ({ x: Math.sin(angle) * out, y: -Math.cos(angle) * out });
  const places = new Map<Id, Place>();
  if (playing) places.set(CORE, { x: 0, y: 0, r: size });
  for (const { id, kind } of things) {
    const angle = angles.get(id)!;
    places.set(id, { ...at(angle, radii[depths.get(id)!]!), r: sizes[kind] });
    tuck(id, angle);
  }

  /** What a ring keeps spreads out on its far side, in the order the sound runs. */
  function tuck(keeper: Id, away: number): void {
    const { r } = places.get(keeper)!, inside = kept(song, keeper);
    const gap = Math.min(0.5, TAU / inside.length);
    inside.forEach((id, i) => {
      const angle = away + (i - (inside.length - 1) / 2) * gap;
      places.set(id, { ...at(angle, r * CLOSE), r: r * TUCKED, within: keeper });
      tuck(id, angle);
    });
  }

  // Whatever comes in first travels closest in, so later ones don't cross it on their way.
  const order = parts.map((part) => part.id).toSorted((a, b) => angles.get(a)! - angles.get(b)!);
  const lanes = new Map(order.map((id, i) => [id, i]));
  const rim = (radii[1] ?? 0) + sizes.section;

  return {
    places,
    orbits: radii,
    turn: (from, to) => (angles.get(to) ?? 0) - (angles.get(from) ?? 0),
    lines: playing ? order.map((id) => ({ of: id, runs: runs(id) })) : [],
    track(from, to) {
      if (from === CORE || to === CORE) return (size + radii[1]! - sizes.section) / 2;
      const inner = Math.min(depths.get(from)!, depths.get(to)!);
      if (inner === 1 && lanes.has(from)) return rim + 22 + lanes.get(from)! * TRACK;
      const here = things.filter((thing) => depths.get(thing.id) === inner);
      const wide = Math.max(...here.map((thing) => sizes[thing.kind]));
      const next = things.filter((thing) => depths.get(thing.id) === inner + 1);
      const inward = Math.max(0, ...next.map((thing) => sizes[thing.kind]));
      const low = radii[inner]! + wide, high = (radii[inner + 1] ?? low + ROOM + inward) - inward;
      return mix(low, high, 0.62);
    },
  };
}

/** The rings in the open sky that these are, or are kept by. */
export function outermost(song: Song, ids: readonly Id[]): Id[] {
  const mine = keepers(song);
  const out = (id: Id): Id => mine.has(id) ? out(mine.get(id)!) : id;
  return [...new Set(ids.map(out))];
}

/** How many steps out from the song each thing in the open sky is. */
function depthsOf(song: Song): Map<Id, number> {
  const mine = keepers(song);
  const depths = new Map<Id, number>(sections(song).map((section) => [section.id, 1]));
  const outward = (id: Id): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const inner = outermost(song, users(song, id)).map(outward);
    const depth = inner.length ? 1 + Math.min(...inner) : 2;
    depths.set(id, depth);
    return depth;
  };
  for (const thing of song.things) if (!mine.has(thing.id)) outward(thing.id);
  return depths;
}

/** Move angles in order just far enough apart, each as close as it can be to where it wants to be. */
export function apartBy(wanted: readonly number[], gap: number): number[] {
  const pools: { sum: number; count: number }[] = [];
  wanted.forEach((angle, i) => {
    let pool = { sum: angle - i * gap, count: 1 };
    while (pools.length && pools.at(-1)!.sum / pools.at(-1)!.count > pool.sum / pool.count) {
      const last = pools.pop()!;
      pool = { sum: last.sum + pool.sum, count: last.count + pool.count };
    }
    pools.push(pool);
  });
  const flat = pools.flatMap(({ sum, count }) => Array.from({ length: count }, () => sum / count));
  const slack = Math.max(0, TAU - wanted.length * gap);
  const low = flat[0] ?? 0, high = flat.at(-1) ?? 0;
  const start = high - low > slack ? (low + high - slack) / 2 : low;
  return flat.map((each, i) => Math.min(start + Math.max(slack, 0), Math.max(start, each)) + i * gap);
}
