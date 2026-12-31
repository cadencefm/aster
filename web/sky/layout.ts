// Where everything is right now. Opening a thing keeps it where it sits, brings
// what it's wired to within reach and moves the rest out of the way. The places
// you chose come back when you close it.
import { type Id, type Kind, type Song, wires } from "../song/model.ts";
import { apart, between, mix, type Point, type Ring, TAU } from "./ring.ts";

/** The song's own ring. It's always in reach, so it isn't one of the things. */
export const SCORE = "score";

export const closed: Record<Kind, number> = {
  phrase: 44,
  chords: 44,
  beat: 44,
  follow: 34,
  sound: 21,
  section: 56,
};

export interface Stage {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly bottom: number;
}

interface Body {
  x: number;
  y: number;
  r: number;
  /** 1 is in full view, near 0 is only a hint that something is there. */
  light: number;
}

/** Everything directly wired to a thing. */
export function neighbours(song: Song, id: Id): Id[] {
  if (id === SCORE) return [...new Set(song.visits.map((visit) => visit.section))];
  const near = wires(song).flatMap((wire) =>
    wire.from === id ? [wire.to] : wire.to === id ? [wire.from] : []
  );
  return [...new Set(near)];
}

/** Spread neighbours over the four corners. The compass needs the sides. */
function corners(from: Point, near: readonly { id: Id; at: Point }[]): Map<Id, number> {
  const seats: { id: Id; angle: number }[][] = [[], [], [], []];
  const wanted = near.map(({ id, at }) => {
    const angle = (Math.atan2(at.x - from.x, from.y - at.y) + TAU) % TAU;
    return { id, angle };
  }).sort((a, b) => a.angle - b.angle);
  for (const each of wanted) {
    const best = [0, 1, 2, 3].map((corner) => {
      const middle = (corner + 0.5) * TAU / 4;
      const off = Math.abs(((each.angle - middle + TAU * 1.5) % TAU) - TAU / 2);
      return { corner, cost: off + seats[corner]!.length * 1.4 };
    }).reduce((a, b) => b.cost < a.cost ? b : a);
    seats[best.corner]!.push(each);
  }
  const placed = new Map<Id, number>();
  seats.forEach((seat, corner) => {
    const gap = Math.min(0.46, 1 / Math.max(1, seat.length));
    seat.sort((a, b) => a.angle - b.angle).forEach(({ id }, i) => {
      placed.set(id, (corner + 0.5) * TAU / 4 + (i - (seat.length - 1) / 2) * gap);
    });
  });
  return placed;
}

export class Layout {
  readonly bodies = new Map<Id, Body>();
  readonly camera = { x: 0, y: 0, zoom: 1 };
  /** Set by hand while nothing is open. */
  #held: { x: number; y: number; zoom: number } | null = null;
  #stage: Stage = { width: 800, height: 600, top: 64, bottom: 100 };
  readonly #calm = matchMedia("(prefers-reduced-motion: reduce)");

  resize(stage: Stage): void {
    this.#stage = stage;
  }

  get centre(): Point {
    const { width, height, top, bottom } = this.#stage;
    return { x: width / 2, y: (top + height - bottom) / 2 };
  }

  /** How big an open ring is, in pixels. */
  get reach(): number {
    const { width, height, top, bottom } = this.#stage;
    return between(Math.min(width * 0.265, (height - top - bottom) * 0.315), 110, 340);
  }

  toScreen(at: Point): Point {
    const { x, y } = this.centre, { camera } = this;
    return { x: x + (at.x - camera.x) * camera.zoom, y: y + (at.y - camera.y) * camera.zoom };
  }
  toSky(at: Point): Point {
    const { x, y } = this.centre, { camera } = this;
    return { x: camera.x + (at.x - x) / camera.zoom, y: camera.y + (at.y - y) / camera.zoom };
  }
  ring(id: Id): Ring | undefined {
    const body = this.bodies.get(id);
    if (!body) return undefined;
    return id === SCORE ? body : { ...this.toScreen(body), r: body.r * this.camera.zoom };
  }

  pan(by: Point): void {
    this.#hold({ x: this.camera.x - by.x / this.camera.zoom, y: this.camera.y - by.y / this.camera.zoom });
  }
  zoom(by: number, at: Point): void {
    const before = this.toSky(at);
    const zoom = between(this.camera.zoom * by, 0.2, 2.2);
    const { x, y } = this.centre;
    this.#hold({ zoom, x: before.x - (at.x - x) / zoom, y: before.y - (at.y - y) / zoom });
  }
  #hold(change: Partial<{ x: number; y: number; zoom: number }>): void {
    Object.assign(this.camera, change);
    this.#held = { ...this.camera };
  }
  /** Go back to showing everything. */
  settle(): void {
    this.#held = null;
  }

  /** Move everything one frame closer to where it belongs. Says whether it has arrived. */
  advance(song: Song, open: Id | null, carried: { id: Id; at: Point } | null, seconds: number): boolean {
    const goals = new Map<Id, Body>();
    const view = this.#goals(song, open, goals);
    if (carried) {
      const at = this.toSky(carried.at);
      const goal = goals.get(carried.id);
      if (goal) Object.assign(goal, at, { light: 1 });
    }
    const quick = this.#calm.matches ? 1 : 1 - Math.exp(-seconds * 11);
    let moved = 0;
    const towards = (now: number, goal: number, scale = 1) => {
      const next = Math.abs(goal - now) * scale < 0.05 ? goal : mix(now, goal, quick);
      moved = Math.max(moved, Math.abs(goal - next) * scale);
      return next;
    };
    this.camera.x = towards(this.camera.x, view.x);
    this.camera.y = towards(this.camera.y, view.y);
    this.camera.zoom = towards(this.camera.zoom, view.zoom, 300);
    for (const id of this.bodies.keys()) if (!goals.has(id)) this.bodies.delete(id);
    for (const [id, goal] of goals) {
      const body = this.bodies.get(id);
      if (!body) {
        // New things grow out of the place they were made.
        this.bodies.set(id, { ...goal, r: goal.r * 0.2, light: 0 });
        moved = 1;
        continue;
      }
      const held = carried?.id === id;
      body.x = held ? goal.x : towards(body.x, goal.x);
      body.y = held ? goal.y : towards(body.y, goal.y);
      body.r = towards(body.r, goal.r);
      body.light = towards(body.light, goal.light, 60);
    }
    return moved === 0;
  }

  #goals(song: Song, open: Id | null, goals: Map<Id, Body>): { x: number; y: number; zoom: number } {
    for (const thing of song.things) goals.set(thing.id, { ...thing.at, r: closed[thing.kind], light: 1 });
    const { reach } = this;
    const dock = { x: 62, y: this.#stage.top + 66, r: 40, light: 1 };
    if (song.visits.length) goals.set(SCORE, open === SCORE ? { ...this.centre, r: reach, light: 1 } : dock);
    if (open === null || !goals.has(open)) return this.#held ?? this.#everything(song);

    const near = neighbours(song, open);
    const from = open === SCORE ? middle(near.map((id) => goals.get(id)!)) : { ...goals.get(open)! };
    const angles = corners(from, near.map((id) => ({ id, at: goals.get(id)! })));
    for (const [id, body] of goals) {
      if (id === SCORE) continue;
      const angle = angles.get(id);
      if (id === open) body.r = reach;
      else if (angle !== undefined) {
        const out = reach + body.r + Math.max(58, reach * 0.3);
        body.x = from.x + Math.sin(angle) * out;
        body.y = from.y - Math.cos(angle) * out;
      } else {
        const far = Math.max(apart(from, body), reach * 2.5) / Math.max(1, apart(from, body));
        body.x = from.x + (body.x - from.x) * far;
        body.y = from.y + (body.y - from.y) * far;
        body.light = 0.16;
      }
    }
    return { x: from.x, y: from.y, zoom: 1 };
  }

  #everything(song: Song): { x: number; y: number; zoom: number } {
    if (!song.things.length) return { x: 0, y: 0, zoom: 1 };
    const { width, height, top, bottom } = this.#stage;
    const xs = song.things.map((thing) => thing.at.x), ys = song.things.map((thing) => thing.at.y);
    const [left, right] = [Math.min(...xs), Math.max(...xs)],
      [high, low] = [Math.min(...ys), Math.max(...ys)];
    // Leave the song's own ring its place on the left.
    const kept = song.visits.length ? 110 : 0;
    const zoom = Math.max(
      0.2,
      Math.min(
        1.1,
        (width - 240 - kept) / Math.max(1, right - left),
        (height - top - bottom - 210) / Math.max(1, low - high),
      ),
    );
    return { x: (left + right) / 2 - kept / 2 / zoom, y: (high + low) / 2, zoom };
  }
}

function middle(points: readonly Point[]): Point {
  if (!points.length) return { x: 0, y: 0 };
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}
