// Where everything sits around the song. The song is in the middle, its
// sections go round it in the order you hear them, and what each one is made
// of goes round outside that. All of it comes from the music, so nothing
// needs putting away.
import {
  get,
  type Id,
  isMaterial,
  type Kind,
  type Place,
  sections,
  type Song,
  wires,
} from "../song/model.ts";
import { TAU } from "./ring.ts";
import { firstHeard, SCORE } from "./seats.ts";

/** How big each ring is in the sky, before you come any closer. */
export const sizes: Record<Kind, number> = {
  phrase: 44,
  chords: 44,
  beat: 44,
  follow: 34,
  sound: 21,
  section: 56,
};

/** Try `?comets` to see every part's comet at once, in place of the lanes. */
export const comets = new URLSearchParams(globalThis.location?.search ?? "").has("comets");

/** A loop with the song at its focus. Every section inside it plays the part. */
export interface Loop {
  readonly of: Id;
  readonly points: readonly Place[];
}

export interface Orbits {
  readonly places: ReadonlyMap<Id, Place>;
  readonly size: number;
  /** How far out each orbit is. */
  readonly orbits: readonly number[];
  /** How far out a wire travels between two things. */
  track(from: Id, to: Id): number;
  readonly loops: readonly Loop[];
}

/** Room for names and wires between one orbit and the next, and between neighbours. */
const ROOM = 58, BESIDE = 30, TRACK = 9;
/** Room for the names of the sections, between them and the song. */
const INSIDE = 130;

export function orbits(song: Song): Orbits {
  const lines = wires(song), playing = song.visits.length > 0;
  const heard = firstHeard(song);
  const depths = depthsOf(song);
  const deepest = Math.max(0, ...depths.values());
  const angles = new Map<Id, number>(), radii: number[] = [];
  const inOrder = [...heard].toSorted((a, b) => a[1] - b[1]).map(([id]) => id);
  const playedBy = (id: Id) =>
    lines.flatMap((wire) =>
      wire.verb === "plays" ? (wire.to === id ? [wire.from] : []) : wire.from === id ? [wire.to] : []
    );
  const parts = song.things.filter((thing) => isMaterial(thing) && depths.get(thing.id) === 2);
  const bus = comets
    ? 90
    : 30 + TRACK * parts.filter((part) => playedBy(part.id).some((to) => depths.get(to) === 1)).length;

  let edge = 0;
  const size = 72;
  if (playing) edge = size;
  radii.push(0);
  for (let depth = 1; depth <= deepest; depth++) {
    const here = song.things.filter((thing) => depths.get(thing.id) === depth);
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
    const inner = playedBy(id).filter((to) => depths.get(to)! < depth).map((to) => angles.get(to)!);
    if (!inner.length) return TAU * 0.97;
    if (depth === 2 && !comets) return Math.min(...inner);
    if (depth === 2) {
      const run = runs(id).reduce((a, b) => b.length > a.length ? b : a, []);
      const own = run.map((each) => angles.get(each)!);
      if (own.length) return (own[0]! + own.at(-1)!) / 2;
    }
    const middle = inner.reduce((sum, each) => sum + each, 0) / inner.length;
    // Further out, things sit just past what uses them, clear of its name.
    return middle + (depth > 2 ? (sizes.phrase + BESIDE / 2) / Math.max(1, radii[depth - 1]!) : 0);
  }

  /** The unbroken stretches of the song that play a part. */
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

  const at = (angle: number, out: number): Place => ({ x: Math.sin(angle) * out, y: -Math.cos(angle) * out });
  const places = new Map<Id, Place>(
    [...angles].map(([id, angle]) => [id, at(angle, radii[depths.get(id)!]!)]),
  );
  if (playing) places.set(SCORE, { x: 0, y: 0 });

  // Whatever comes in first travels closest in, so later ones don't cross it on their way.
  const order = parts.map((part) => part.id).toSorted((a, b) => angles.get(a)! - angles.get(b)!);
  const lanes = new Map(order.map((id, i) => [id, i]));
  const rim = (radii[1] ?? 0) + sizes.section;

  const loops: Loop[] = [];
  if (playing) {
    order.forEach((id, lane) => {
      const own = angles.get(id)!, out = radii[2]!;
      for (const run of runs(id)) {
        const first = inOrder.indexOf(run[0]!), last = inOrder.indexOf(run.at(-1)!);
        const between = (i: number) => {
          const before = angles.get(inOrder[(i + inOrder.length) % inOrder.length]!)! - (i < 0 ? TAU : 0);
          const after = angles.get(inOrder[(i + 1) % inOrder.length]!)! + (i + 1 >= inOrder.length ? TAU : 0);
          return (before + after) / 2;
        };
        const slip = (lane - order.length / 2) * 0.006;
        const from = between(first - 1) + slip, to = between(last) - slip;
        const inside = comets && own > from + 0.05 && own < to - 0.05;
        const tip = inside ? own : (from + to) / 2;
        loops.push({
          of: id,
          points: loop(from, to, radii[1]!, tip, inside || !comets ? out : rim + 24 + lane * 5, at),
        });
      }
    });
  }

  return {
    places,
    size,
    orbits: radii,
    loops,
    track(from, to) {
      if (from === SCORE || to === SCORE) return (size + radii[1]! - sizes.section) / 2;
      const inner = Math.min(depths.get(from)!, depths.get(to)!);
      if (inner === 1 && lanes.has(from)) return rim + 22 + lanes.get(from)! * TRACK;
      const here = song.things.filter((thing) => depths.get(thing.id) === inner);
      const wide = Math.max(...here.map((thing) => sizes[thing.kind]));
      const next = song.things.filter((thing) => depths.get(thing.id) === inner + 1);
      const inward = Math.max(0, ...next.map((thing) => sizes[thing.kind]));
      const low = radii[inner]! + wide, high = (radii[inner + 1] ?? low + ROOM + inward) - inward;
      return mix(low, high, 0.62);
    },
  };
}

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** How many steps out from the song each thing is. */
function depthsOf(song: Song): Map<Id, number> {
  const lines = wires(song);
  const depths = new Map<Id, number>(sections(song).map((section) => [section.id, 1]));
  const outward = (id: Id): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const users = lines.filter((wire) => wire.from === id).map((wire) => wire.to)
      .filter((to) => song.things.find((thing) => thing.id === to)!.kind !== "sound");
    const depth = users.length ? 1 + Math.min(...users.map(outward)) : 2;
    depths.set(id, depth);
    return depth;
  };
  for (const thing of song.things) if (thing.kind !== "sound") outward(thing.id);
  for (const thing of song.things) {
    if (thing.kind !== "sound") continue;
    const users = lines.filter((wire) => wire.to === thing.id).map((wire) => depths.get(wire.from)!);
    depths.set(thing.id, users.length ? 1 + Math.min(...users) : 3);
  }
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

/**
 * The one ellipse with the song at its focus that crosses the sections' orbit
 * between these two places and passes through the part. It's outside that orbit
 * only between them, so the sections it goes round are the ones that play it.
 */
function loop(
  from: number,
  to: number,
  orbit: number,
  tip: number,
  out: number,
  at: (angle: number, out: number) => Place,
): Place[] {
  const middle = (from + to) / 2, half = (to - from) / 2;
  // 1/r = 1/orbit - k (cos(angle - middle) - cos(half)) is zero at both crossings.
  const lean = Math.cos(tip - middle) - Math.cos(half);
  const most = 0.985 / orbit / (1 - Math.cos(half));
  const k = Math.min(most, (1 / orbit - 1 / out) / Math.max(1e-6, lean));
  return Array.from({ length: 121 }, (_, i) => {
    const angle = middle + i / 120 * TAU;
    return at(angle, 1 / (1 / orbit - k * (Math.cos(angle - middle) - Math.cos(half))));
  });
}
