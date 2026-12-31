// The way a wire goes. In the sky it leaves its ring, travels round the core in
// its own lane and turns in where it's heard, so it never crosses the middle.
// Near the ring you're at, wires take the short way across.
import { apart, between, mix, type Point, type Ring, TAU } from "./ring.ts";

const POINTS = 40;

/** Around the middle, `out` pixels from it, by whichever way is nearest to `about` how far round. */
export function round(
  from: Ring,
  to: Ring,
  middle: Point,
  out: number,
  corner: number,
  about = 0,
): Point[] {
  const a = polar(middle, from), b = polar(middle, to);
  const more = b.angle - a.angle - about;
  const turn = about + more - TAU * Math.round(more / TAU);
  const start = a.out + Math.sign(out - a.out) * from.r, end = b.out + Math.sign(out - b.out) * to.r;
  const bend = Math.min(Math.abs(turn) / 2, corner / Math.max(1, out)) * Math.sign(turn);
  const at = (angle: number, far: number) => ({
    x: middle.x + Math.sin(angle) * far,
    y: middle.y - Math.cos(angle) * far,
  });
  const near = (edge: number) => out + Math.sign(edge - out) * Math.min(Math.abs(edge - out), corner);
  const legs = [at(a.angle, start), at(a.angle, near(start))];
  for (let i = 1; i <= 6; i++) {
    const t = i / 6;
    legs.push(at(a.angle + bend * t * t, mix(near(start), out, 1 - (1 - t) ** 2)));
  }
  const arc = Math.max(1, Math.ceil(Math.abs(turn) / 0.06));
  for (let i = 1; i <= arc; i++) legs.push(at(a.angle + bend + (turn - 2 * bend) * i / arc, out));
  for (let i = 1; i <= 6; i++) {
    const t = 1 - i / 6;
    legs.push(at(b.angle - bend * t * t, mix(near(end), out, 1 - (1 - t) ** 2)));
  }
  legs.push(at(b.angle, end));
  return legs;
}

/** Straight across the gap between two edges, leaning a little so two never quite overlap. */
export function across(from: Ring, to: Ring): Point[] {
  const p = edge(from, to), q = edge(to, from);
  const m = { x: (p.x + q.x) / 2 + (q.y - p.y) * 0.16, y: (p.y + q.y) / 2 - (q.x - p.x) * 0.16 };
  const start = edge(from, m), end = edge(to, m);
  return Array.from({ length: POINTS + 1 }, (_, i) => {
    const t = i / POINTS, s = 1 - t;
    return {
      x: s * s * start.x + 2 * s * t * m.x + t * t * end.x,
      y: s * s * start.y + 2 * s * t * m.y + t * t * end.y,
    };
  });
}

/** Part of the way from one path to another. */
export function blend(from: readonly Point[], b: readonly Point[], t: number): readonly Point[] {
  if (t <= 0) return from;
  if (t >= 1) return b;
  const a = even(from);
  return a.map((p, i) => ({ x: mix(p.x, b[i]!.x, t), y: mix(p.y, b[i]!.y, t) }));
}

/** A place on a path, where `t` runs from 0 to 1. */
export function along(path: readonly Point[], t: number): Point {
  const legs = path.slice(1).map((p, i) => apart(p, path[i]!));
  let left = between(t) * legs.reduce((sum, each) => sum + each, 0), i = 0;
  while (i < legs.length - 1 && legs[i]! < left) left -= legs[i++]!;
  const share = legs[i] ? between(left / legs[i]!) : 0;
  return { x: mix(path[i]!.x, path[i + 1]!.x, share), y: mix(path[i]!.y, path[i + 1]!.y, share) };
}

/** Where along a path is nearest to a point, from 0 to 1, and how far off the path it is. */
export function nearest(path: readonly Point[], at: Point): { along: number; off: number } {
  let far = 0, best = 0, off = Infinity;
  for (const [i, to] of path.slice(1).entries()) {
    const from = path[i]!, leg = apart(from, to), x = to.x - from.x, y = to.y - from.y;
    const share = leg ? between(((at.x - from.x) * x + (at.y - from.y) * y) / leg ** 2) : 0;
    const away = apart(at, { x: from.x + x * share, y: from.y + y * share });
    if (away < off) [best, off] = [far + leg * share, away];
    far += leg;
  }
  return { along: far ? best / far : 0, off };
}

/** A path in two, cut `t` of the way along. */
export function split(path: readonly Point[], t: number): [Point[], Point[]] {
  const all = even(path), at = t * POINTS, before = Math.floor(at), cut = along(all, t);
  return [[...all.slice(0, before + 1), cut], [cut, ...all.slice(before + 1)]];
}

/** The same path as points an equal way apart. */
function even(path: readonly Point[]): Point[] {
  const lengths = path.slice(1).map((p, i) => apart(p, path[i]!));
  const all = lengths.reduce((sum, each) => sum + each, 0);
  const found: Point[] = [];
  let leg = 0, before = 0;
  for (let i = 0; i <= POINTS; i++) {
    const want = all * i / POINTS;
    while (leg < lengths.length - 1 && before + lengths[leg]! < want) before += lengths[leg++]!;
    const t = lengths[leg] ? between((want - before) / lengths[leg]!) : 0;
    found.push({ x: mix(path[leg]!.x, path[leg + 1]!.x, t), y: mix(path[leg]!.y, path[leg + 1]!.y, t) });
  }
  return found;
}

function polar(middle: Point, at: Point): { angle: number; out: number } {
  return { angle: Math.atan2(at.x - middle.x, middle.y - at.y), out: apart(middle, at) };
}
function edge(ring: Ring, towards: Point): Point {
  const far = Math.max(1, apart(ring, towards));
  return { x: ring.x + (towards.x - ring.x) / far * ring.r, y: ring.y + (towards.y - ring.y) / far * ring.r };
}
