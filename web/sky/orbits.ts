// Where everything sits around the core. Each shell answers one question: when
// it plays, then what the notes are, then what makes the sound. So the sections
// go round the core in the order you hear them, what they play goes round
// outside those, and everything that makes or changes sound goes round outside
// the notes. Once there's a song, each instrument comes out on a strip outside
// that, and all of them end up in the main, round the edge, where the returns sit.
// What a sound or a kit keeps to itself goes round it the same way, close in. All
// of it comes from the music, so nothing needs putting away.
import {
  CORE,
  get,
  type Id,
  isEffect,
  isMaterial,
  isPlayed,
  keepers,
  kept,
  type Kind,
  needs,
  outermost,
  sections,
  type Song,
  type Thing,
  users,
  type Where,
} from "../song/model.ts";
import { mix, type Point, type Ring, TAU } from "./ring.ts";
import { firstHeard, off } from "./seats.ts";

/** How big each ring is in the sky, before you come any closer. */
export const sizes: Record<Kind, number> = {
  phrase: 44,
  chords: 44,
  beat: 44,
  follow: 34,
  shape: 40,
  section: 56,
  sound: 21,
  kit: 24,
  wave: 17,
  noise: 17,
  envelope: 17,
  filter: 17,
  drive: 30,
  compressor: 30,
  room: 24,
  echo: 24,
  strip: 30,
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
interface Place extends Ring {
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
  readonly places: ReadonlyMap<Where, Place>;
  /** How far out each shell is, from the core at 0. */
  readonly shells: readonly number[];
  /** How far out the main is, or 0 before there's a song to come out of it. */
  readonly rim: number;
  /** How far it is from the core to the edge of the sky. */
  readonly edge: number;
  /** How far out a wire travels between two things, whichever you name first. */
  track(from: Where, to: Where): number;
  /** How far round to go from one thing to another without passing the start of the song. */
  turn(from: Where, to: Where): number;
  readonly lines: readonly Line[];
}

/** The orbits in a window: where their middle is, and how big they're drawn. */
export interface Sky {
  readonly middle: Point;
  readonly scale: number;
  readonly of: Orbits;
}

/** Room for names and wires between one shell and the next, and between neighbours. */
const ROOM = 58, BESIDE = 30, TRACK = 9;
/** Room for the names of the sections, between them and the song. */
const INSIDE = 130;
/** How much more room names need past the second shell, for how far out it is. */
const NAMES = 0.06;
/** How far a line stays from a ring it only goes past. */
const PAST = 6;
/** Where something goes that nothing uses. */
const UNUSED = TAU * 0.97;

export function orbits(song: Song): Orbits {
  const playing = song.visits.length > 0;
  const tucked = keepers(song);
  const things = song.things.filter((thing) =>
    !tucked.has(thing.id) && (playing || !comesAfter(song, thing))
  );
  const heard = firstHeard(song);
  const shells = shellsOf(song);
  const last = Math.max(0, ...shells.values());
  const angles = new Map<Where, number>(), radii: number[] = [];
  const inOrder = [...heard].toSorted((a, b) => a[1] - b[1]).map(([id]) => id);
  const usedBy = (id: Id) => {
    const thing = get(song, id);
    const inner = thing.kind === "strip" && thing.hears.length ? thing.hears : users(song, id);
    return outermost(song, inner).filter((each) => shells.has(each));
  };
  const parts = things.filter((thing) =>
    (isMaterial(thing) || isEffect(thing)) && usedBy(thing.id).some((to) => shells.get(to) === 1)
  );
  const bus = 30 + TRACK * parts.length;

  let edge = 0;
  const size = 72;
  if (playing) edge = size;
  radii.push(0);
  for (let shell = 1; shell <= last; shell++) {
    const here = things.filter((thing) => shells.get(thing.id) === shell);
    if (!here.length) {
      radii.push(edge);
      continue;
    }
    const wide = Math.max(...here.map((thing) => sizes[thing.kind]));
    const need = here.length * (2 * wide + BESIDE) / TAU;
    const alone = here.length === 1 && edge === 0;
    // The bigger the sky, the further back you see all of it from, so the more room its names need.
    const band = shell === 1
      ? (playing ? INSIDE : ROOM)
      : shell === 2 && edge > 0
      ? bus
      : ROOM + edge * NAMES;
    const radius = alone ? 0 : Math.max(edge + band + wide, need);
    radii.push(radius);
    edge = radius + wide;

    const wanted = here.map((thing, i) => ({ id: thing.id, angle: wants(thing.id) + i * 1e-6 }))
      .toSorted((a, b) => a.angle - b.angle);
    const gap = radius ? Math.min(TAU / here.length, (2 * wide + BESIDE) / radius) : 0;
    const past = wanted.map(({ id }) => passed(id));
    const placed = past.some((each) => each.length)
      ? clearOf(wanted.map(({ angle }, i) => ({ angle, past: past[i]! })), gap)
      : null;
    (placed ?? apartBy(wanted.map(({ angle }) => angle), gap))
      .forEach((angle, i) => angles.set(wanted[i]!.id, angle));
  }

  /** Everything sits by the first thing that uses it, so a part is where it comes in and a sound by its first part. */
  function wants(id: Id, asked: readonly Id[] = []): number {
    const shell = shells.get(id)!;
    if (shell === 1) return heard.get(id) ?? UNUSED;
    const inner = usedBy(id).filter((to) => shells.get(to)! < shell);
    const kind = get(song, id).kind;
    // A return has something from everyone, so it sits in the middle of them.
    if (kind === "strip" && inner.length > 1) return middle(inner.map((to) => angles.get(to)!));
    if (inner.length) {
      const first = inner.reduce((a, b) => angles.get(b)! < angles.get(a)! ? b : a);
      // Something wired to a part sits just past it, clear of its name.
      const aside = shells.get(first)! > 1 ? (sizes.phrase + BESIDE / 2) / Math.max(1, radii[shell - 1]!) : 0;
      return angles.get(first)! + aside;
    }
    // What only sounds share sits by the first of those, and a shape no section plays by what it moves.
    const thing = get(song, id), moved = thing.kind === "shape" ? thing.moves.map(({ of }) => of) : [];
    const beside = outermost(song, [...users(song, id), ...moved])
      .filter((to) => shells.get(to) === shell && to !== id && !asked.includes(to));
    return beside.length ? Math.min(...beside.map((to) => wants(to, [...asked, id]))) + 1e-3 : UNUSED;
  }

  /** What a line out to this ring goes past on its way, from the first shell that uses it. */
  function passed(id: Id): Arc[] {
    const shell = shells.get(id)!, from = Math.min(...usedBy(id).map((to) => shells.get(to)!));
    return things.filter((thing) => shells.get(thing.id)! > from && shells.get(thing.id)! < shell)
      .map((thing) => ({
        at: angles.get(thing.id)!,
        wide: (sizes[thing.kind] + PAST) / radii[shells.get(thing.id)!]!,
      }));
  }

  function middle(all: readonly number[]): number {
    const sum = (of: (angle: number) => number) => all.reduce((sum, angle) => sum + of(angle), 0);
    return (Math.atan2(sum(Math.sin), sum(Math.cos)) + TAU) % TAU;
  }

  function runs(id: Id): Id[][] {
    const found: Id[][] = [];
    let before = false;
    for (const each of inOrder) {
      const plays = needs(song, each).includes(id);
      if (plays && before) found.at(-1)!.push(each);
      else if (plays) found.push([each]);
      before = plays;
    }
    return found;
  }

  const at = (angle: number, out: number): Point => ({ x: Math.sin(angle) * out, y: -Math.cos(angle) * out });
  const places = new Map<Where, Place>();
  if (playing) places.set(CORE, { x: 0, y: 0, r: size });
  for (const { id, kind } of things) {
    const angle = angles.get(id)!;
    places.set(id, { ...at(angle, radii[shells.get(id)!]!), r: sizes[kind] });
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
  const lanes = new Map<Where, number>(order.map((id, i) => [id, i]));
  const outside = (radii[1] ?? 0) + sizes.section;

  const out = things.filter((thing) => thing.kind === "strip");
  const back = out.some(({ hears }) => !hears.length);
  const rim = out.length ? (back ? radii.at(-1)! : edge + ROOM) : 0;

  return {
    places,
    shells: radii,
    rim,
    edge: rim || edge,
    turn: (from, to) => (angles.get(to) ?? 0) - (angles.get(from) ?? 0),
    lines: playing ? order.map((id) => ({ of: id, runs: runs(id) })) : [],
    track(from, to) {
      if (from === CORE || to === CORE) return (size + radii[1]! - sizes.section) / 2;
      const shell = Math.min(shells.get(from)!, shells.get(to)!);
      // Just outside the sections, every part has a lane of its own.
      const lane = lanes.get(from) ?? lanes.get(to);
      if (shell === 1 && lane !== undefined) return outside + 22 + lane * TRACK;
      const here = things.filter((thing) => shells.get(thing.id) === shell);
      const wide = Math.max(...here.map((thing) => sizes[thing.kind]));
      const next = things.filter((thing) => shells.get(thing.id) === shell + 1);
      const inward = Math.max(0, ...next.map((thing) => sizes[thing.kind]));
      const low = radii[shell]! + wide, high = (radii[shell + 1] ?? low + ROOM + inward) - inward;
      return mix(low, high, 0.62);
    },
  };
}

/**
 * Which shell each thing in the open sky is on. Sections are on the first and
 * what they play on the second. A melody that's only heard by following chords is
 * one further out, with the chords. Everything that makes or changes sound shares
 * the shell outside all the notes, however it's wired. Then come the strips, and
 * the returns outside those.
 */
function shellsOf(song: Song): Map<Id, number> {
  const mine = keepers(song);
  const shells = new Map<Id, number>(sections(song).map((section) => [section.id, 1]));
  const outward = (id: Id): number => {
    const known = shells.get(id);
    if (known !== undefined) return known;
    const shell = 1 + Math.min(...users(song, id).map(outward), Infinity);
    shells.set(id, Number.isFinite(shell) ? shell : 2);
    return shells.get(id)!;
  };
  for (const thing of song.things) if (isPlayed(thing)) outward(thing.id);
  const sounds = 1 + Math.max(1, ...shells.values());
  for (const thing of song.things) {
    if (shells.has(thing.id) || mine.has(thing.id)) continue;
    const after = comesAfter(song, thing) ? (thing.kind === "strip" && !thing.hears.length ? 2 : 1) : 0;
    shells.set(thing.id, sounds + after);
  }
  return shells;
}

/** Whether something is part of how everything comes out, after the sounds. */
function comesAfter(song: Song, thing: Thing): boolean {
  if (thing.kind === "strip") return true;
  return isEffect(thing) && users(song, thing.id).every((id) => get(song, id).kind === "strip");
}

/** A stretch of a shell that something takes up, either side of its middle. */
interface Arc {
  readonly at: number;
  readonly wide: number;
}

/**
 * Put things a gap apart, each as close as it can be to where it wants to be
 * without its line going behind a ring it isn't wired to. Null when there isn't
 * the room.
 */
export function clearOf(
  wanted: readonly { readonly angle: number; readonly past: readonly Arc[] }[],
  gap: number,
): number[] | null {
  const placed: Arc[] = [];
  for (const { angle, past } of wanted) {
    const taken = [...past, ...placed];
    const spots = [angle, ...taken.flatMap(({ at, wide }) => [at - wide, at + wide])]
      .filter((spot) => taken.every(({ at, wide }) => off(spot, at) > wide - 1e-9));
    if (!spots.length) return null;
    placed.push({ at: spots.reduce((a, b) => off(b, angle) < off(a, angle) ? b : a), wide: gap });
  }
  return placed.map(({ at }) => at);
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
