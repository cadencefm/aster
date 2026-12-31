// Where everything is right now. Opening a thing keeps it where it sits, brings
// what it's wired to within reach and moves the rest out of the way. The places
// you chose come back when you close it.
import { get, type Id, type Kind, type Song, wires } from "../song/model.ts";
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

interface View {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
}

/** Everything directly wired to a thing. */
export function neighbours(song: Song, id: Id): Id[] {
  if (id === SCORE) return [...new Set(song.visits.map((visit) => visit.section))];
  const near = wires(song).flatMap((wire) =>
    wire.from === id ? [wire.to] : wire.to === id ? [wire.from] : []
  );
  return [...new Set(near)];
}

/** Where a neighbour sits around the open ring, and the most room it can take. */
export interface Seat {
  readonly angle: number;
  readonly room: number;
}

/**
 * Seat neighbours in the four corners, because the compass needs the sides. They
 * keep their order around the ring, each near the angle it came from, and a full
 * corner leaves each of them less room.
 */
export function seats(near: readonly { id: Id; angle: number }[], out: number): Map<Id, Seat> {
  const around = near.toSorted((a, b) => a.angle - b.angle);
  const counts = [0, 0, 0, 0];
  for (const { angle } of around) {
    const cost = (corner: number) => off(angle, (corner + 0.5) * TAU / 4) + counts[corner]! * 1.4;
    counts[[0, 1, 2, 3].reduce((a, b) => cost(b) < cost(a) ? b : a)]!++;
  }
  const places = counts.flatMap((count, corner) => {
    const gap = Math.min(0.46, 0.95 / Math.max(1, count - 1));
    const room = count > 1 ? gap * out * 0.45 : Infinity;
    const first = (corner + 0.5) * TAU / 4 - (count - 1) / 2 * gap;
    return Array.from({ length: count }, (_, i): Seat => ({ angle: first + i * gap, room }));
  });
  // Of every way to deal them out in order, take the one that moves them least.
  const moved = (turn: number) =>
    around.reduce((sum, { angle }, i) => sum + off(angle, places[(i + turn) % places.length]!.angle) ** 2, 0);
  const turn = places.map((_, i) => i).reduce((a, b) => moved(b) < moved(a) ? b : a, 0);
  return new Map(around.map(({ id }, i) => [id, places[(i + turn) % places.length]!]));
}

/** How far apart two angles are, the short way round. */
function off(a: number, b: number): number {
  return Math.abs(((a - b + TAU * 1.5) % TAU) - TAU / 2);
}

/** The angle from one place to another, clockwise from straight up. */
function towards(from: Point, to: Point): number {
  return (Math.atan2(to.x - from.x, from.y - to.y) + TAU) % TAU;
}

/** Sections sit beside the first place the song uses them. */
function firstHeard(song: Song): Map<Id, number> {
  const angles = new Map<Id, number>();
  const bars = song.visits.map((visit) => get(song, visit.section, "section").bars);
  const all = bars.reduce((sum, each) => sum + each, 0);
  let start = 0;
  song.visits.forEach((visit, i) => {
    if (!angles.has(visit.section)) angles.set(visit.section, (start + bars[i]! / 2) / all * TAU);
    start += bars[i]!;
  });
  return angles;
}

export class Layout {
  readonly bodies = new Map<Id, Body>();
  readonly camera = { x: 0, y: 0, zoom: 1 };
  #open: Id | null = null;
  /** Where you've moved the whole sky by hand. It's kept for when you come back to it. */
  #overview: View | null = null;
  /** How close you like to be to an open ring. Every ring you open uses it. */
  #focus = 1;
  /** How far apart things sit, in the whole sky and around an open ring. Their size stays the same. */
  readonly #spread = { overview: 1, focus: 1 };
  /** Where you've moved to around the open ring. Opening another starts centred on it. */
  #aside: Point | null = null;
  /** The song's ring rests in a corner of the window and opens out in the sky. */
  readonly #score = { place: { x: 0, y: 0 }, out: 0, grown: 0 };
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

  /** Where a place in the song is in the window. */
  toScreen(at: Point): Point {
    return this.#shown(times(at, this.#spread.overview));
  }
  /** Which place in the song is here in the window. */
  toSky(at: Point): Point {
    return times(this.#under(at), 1 / this.#spread.overview);
  }
  #shown(at: Point): Point {
    const { x, y } = this.centre, { camera } = this;
    return { x: x + (at.x - camera.x) * camera.zoom, y: y + (at.y - camera.y) * camera.zoom };
  }
  #under(at: Point): Point {
    const { x, y } = this.centre, { camera } = this;
    return { x: camera.x + (at.x - x) / camera.zoom, y: camera.y + (at.y - y) / camera.zoom };
  }
  ring(id: Id): Ring | undefined {
    if (id === SCORE) return this.#scoreRing();
    const body = this.bodies.get(id);
    return body && { ...this.#shown(body), r: body.r * this.camera.zoom };
  }
  #scoreRing(): Ring | undefined {
    const { place, out, grown } = this.#score;
    if (!grown) return undefined;
    const open = this.#shown(place);
    return {
      x: mix(62, open.x, out),
      y: mix(this.#stage.top + 66, open.y, out),
      r: mix(40 * grown, this.reach * this.camera.zoom, out),
    };
  }

  pan(by: Point): void {
    this.camera.x -= by.x / this.camera.zoom;
    this.camera.y -= by.y / this.camera.zoom;
    this.#hold();
  }
  zoom(by: number, at: Point): void {
    const before = this.#under(at);
    this.camera.zoom = between(this.camera.zoom * by, 0.15, 5);
    if (this.#open !== null) this.#focus = this.camera.zoom;
    this.#keep(before, at);
  }
  /** Move things apart or together. In the whole sky, what's under your hand stays there. */
  spread(by: number, at: Point): void {
    if (this.#open !== null) {
      this.#spread.focus = between(this.#spread.focus * by, 0.15, 6);
      return;
    }
    const before = this.#under(at), was = this.#spread.overview;
    const change = (this.#spread.overview = between(was * by, 0.3, 6)) / was;
    for (const body of this.bodies.values()) Object.assign(body, times(body, change));
    this.#keep(times(before, change), at);
  }
  /** Look so that a place in the sky is right here in the window. */
  #keep(place: Point, at: Point): void {
    const { x, y } = this.centre, { zoom } = this.camera;
    this.camera.x = place.x - (at.x - x) / zoom;
    this.camera.y = place.y - (at.y - y) / zoom;
    this.#hold();
  }
  #hold(): void {
    if (this.#open === null) this.#overview = { ...this.camera };
    else this.#aside = { x: this.camera.x, y: this.camera.y };
  }
  /** Whether you've moved the view from where it rests. */
  get moved(): boolean {
    const { overview, focus } = this.#spread;
    return this.#open === null
      ? this.#overview !== null || overview !== 1
      : this.#aside !== null || this.#focus !== 1 || focus !== 1;
  }
  /** Go back to the view that has room for everything that matters here. */
  fit(): void {
    if (this.#open === null) [this.#overview, this.#spread.overview] = [null, 1];
    else [this.#aside, this.#focus, this.#spread.focus] = [null, 1, 1];
  }
  /** Forget where you were looking, for a different song. */
  reset(): void {
    this.#overview = this.#aside = null;
    this.#spread.overview = 1;
  }

  /** Move everything one frame closer to where it belongs. Says whether it has arrived. */
  advance(song: Song, open: Id | null, carried: { id: Id; at: Point } | null, seconds: number): boolean {
    if (open !== this.#open) this.#aside = null;
    this.#open = open;
    const goals = new Map<Id, Body>();
    const view = this.#goals(song, open, goals);
    if (carried) {
      const at = this.#under(carried.at);
      const goal = goals.get(carried.id);
      if (goal) Object.assign(goal, at, { light: 1 });
    }
    const quick = this.#calm.matches ? 1 : 1 - Math.exp(-seconds * 11);
    let moved = 0;
    const nearer = (now: number, goal: number, scale = 1) => {
      const next = Math.abs(goal - now) * scale < 0.05 ? goal : mix(now, goal, quick);
      moved = Math.max(moved, Math.abs(goal - next) * scale);
      return next;
    };
    this.camera.x = nearer(this.camera.x, view.x);
    this.camera.y = nearer(this.camera.y, view.y);
    this.camera.zoom = nearer(this.camera.zoom, view.zoom, 300);
    const score = this.#score;
    score.out = nearer(score.out, open === SCORE ? 1 : 0, 300);
    score.grown = song.visits.length ? nearer(score.grown || 0.2, 1, 40) : 0;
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
      body.x = held ? goal.x : nearer(body.x, goal.x);
      body.y = held ? goal.y : nearer(body.y, goal.y);
      body.r = nearer(body.r, goal.r);
      body.light = nearer(body.light, goal.light, 60);
    }
    return moved === 0;
  }

  #goals(song: Song, open: Id | null, goals: Map<Id, Body>): View {
    const { overview, focus } = this.#spread;
    for (const thing of song.things) {
      goals.set(thing.id, { ...times(thing.at, overview), r: closed[thing.kind], light: 1 });
    }
    const { reach } = this;
    // The song's ring needs its corner on the left while it isn't open.
    const kept = song.visits.length && open !== SCORE ? 110 : 0;
    const there = open === SCORE ? song.visits.length > 0 : open !== null && goals.has(open);
    if (open === null || !there) return this.#overview ?? this.#around([...goals.values()], kept);

    const near = neighbours(song, open);
    const from = open === SCORE ? middle(near.map((id) => goals.get(id)!)) : { ...goals.get(open)! };
    if (open === SCORE) this.#score.place = from;
    const heard = open === SCORE ? firstHeard(song) : null;
    const edge = reach + Math.max(58, reach * 0.3) * focus;
    const seated = seats(
      near.map((id) => ({ id, angle: heard?.get(id) ?? towards(from, goals.get(id)!) })),
      edge + closed.section,
    );
    for (const [id, body] of goals) {
      const seat = seated.get(id);
      if (id === open) body.r = reach;
      else if (seat) {
        const out = edge + body.r;
        body.r = Math.min(body.r, seat.room);
        body.x = from.x + Math.sin(seat.angle) * out;
        const { top, bottom, height } = this.#stage, { y } = this.centre;
        const up = -Math.cos(seat.angle) * out;
        // Until you spread them yourself, keep them inside the window.
        body.y = from.y +
          (focus > 1 ? up : between(up, top + body.r - y, height - bottom - body.r - 20 - y));
      } else {
        const far = Math.max(apart(from, body), reach * 2.5) / Math.max(1, apart(from, body));
        body.x = from.x + (body.x - from.x) * far;
        body.y = from.y + (body.y - from.y) * far;
        body.light = 0.16;
      }
    }
    return { ...(this.#aside ?? { x: from.x, y: from.y }), zoom: this.#focus };
  }

  /** A view with all of these in it, leaving some of the left side free. */
  #around(places: readonly Ring[], kept: number): View {
    if (!places.length) return { x: 0, y: 0, zoom: 1 };
    const { width, height, top, bottom } = this.#stage;
    const left = Math.min(...places.map(({ x, r }) => x - r)),
      right = Math.max(...places.map(({ x, r }) => x + r));
    const high = Math.min(...places.map(({ y, r }) => y - r)),
      low = Math.max(...places.map(({ y, r }) => y + r));
    const zoom = between(
      Math.min((width - 130 - kept) / (right - left), (height - top - bottom - 90) / (low - high)),
      0.15,
      1.1,
    );
    return { x: (left + right) / 2 - kept / 2 / zoom, y: (high + low) / 2, zoom };
  }
}

function times(at: Point, by: number): Point {
  return { x: at.x * by, y: at.y * by };
}

function middle(points: readonly Point[]): Point {
  if (!points.length) return { x: 0, y: 0 };
  return {
    x: points.reduce((sum, point) => sum + point.x, 0) / points.length,
    y: points.reduce((sum, point) => sum + point.y, 0) / points.length,
  };
}
