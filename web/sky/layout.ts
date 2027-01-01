// Where everything is right now, and where you're looking from. Going to a ring
// only moves the camera. As a ring grows, what it's wired to drifts in to its
// edge, and drifts home to its orbit again as you leave.
import { CORE, find, isMaterial, type Song, type Where } from "../song/model.ts";
import { alongOne, type Bead, beadsOn } from "../song/effects.ts";
import { onLane, onLine } from "./beads.ts";
import { type Around, corners, holds } from "./corners.ts";
import { between as distance, part, type View } from "./camera.ts";
import { fan, notch, past, reachOf, turns, type Way } from "./fan.ts";
import { apart, between, ease, feelOf, mix, NAMED, type Point, type Ring, TAU } from "./ring.ts";
import { besides, type Orbits, orbits, sizes } from "./orbits.ts";
import { directions, type Seat, seats } from "./seats.ts";

export interface Stage {
  readonly width: number;
  readonly height: number;
  readonly top: number;
  readonly bottom: number;
  /** How much of the bottom is still taken when you aren't at a ring. */
  readonly under: number;
  /** What's beside a ring takes this much of each side, along the bottom. The whole sky only goes past its corners. */
  readonly side: number;
  /** Whether the labels are in a row of their own, which leaves more of the room to the ring you're at. */
  readonly lined: boolean;
}

/** A ring in the window. */
export interface Shown extends Ring {
  /** 1 is in full view, near 0 is only a hint that something is there. */
  readonly light: number;
  /** How far it has come out from the ring that keeps it. 0 is out of sight, and what nobody keeps is always 1. */
  readonly out: number;
}

/** A bead in the window, on its line. */
export interface Hung extends Ring {
  readonly bead: Bead;
  readonly light: number;
  /** Whether the effect has no other ring than this one. */
  readonly itself: boolean;
}

interface Home {
  x: number;
  y: number;
  size: number;
  /** How big it is beside the ring you're at, in pixels. */
  seat: number;
  /** The ring that keeps it, if one does. */
  within: Where | undefined;
  /** New things grow out of the place they were made. */
  grown: number;
}

/** A ring keeping hold of what it's wired to, and gathering it closer the bigger it is. */
interface Pull {
  hold: number;
  strength: number;
  seats: Map<Where, Seat>;
}

/** The camera rests on the whole sky or on a ring, until you move it yourself. */
type Rest = { readonly on: Where | null };

const FAINT = 0.16;
/** How much of what's gathered round a ring still shows while you're choosing. */
const HUSHED = 0.12;
/** The sky is round and what's beside it isn't, so it can be this much wider than the room between. */
const CORNERS = 80;
/** How big a ring is when it first matters, when it starts to gather things, and when you've arrived. */
const NOTICED = 0.3, COMING = 0.42, ARRIVED = 0.8;
/** What a ring keeps starts to show at this size, and shows fully this much bigger. */
const PEEKS = 6, SHOWS = 9;

/** It can change while the page is open. */
type Calm = { readonly matches: boolean };

export class Layout {
  #camera: View = { x: 0, y: 0, zoom: 1 };
  #rest: Rest | null = { on: null };
  #near: Where | null = null;
  /** How close you like to be to a ring. 1 leaves room for what's around it. Going to one never crops it. */
  #closeness = 1;
  /** How you like to see the whole sky, if you've chosen. */
  #whole: View | null = null;
  /** How far apart things sit in the sky, and around the ring you're at. Their size stays the same. */
  readonly #spread = { sky: 1, ring: 1 };

  /** Where things are heading. */
  #places = new Map<Where, Point>();
  readonly #homes = new Map<Where, Home>();
  readonly #pulls = new Map<Where, Pull>();
  /** How far a thing still has to glide after you let go of it. */
  readonly #slips = new Map<Where, Point>();
  /** The core waits in the corner while you're somewhere else in it. */
  #docked = 0;
  /**
   * Choices open beside the ring you're at and how far each has come out. When
   * there are too many to see at once, which one is in the middle and which is
   * on its way there.
   */
  #fan: { readonly way: Way; readonly out: number[]; turned: number; to: number } | null = null;
  /** How much room everything else makes for them. */
  #room = 0;
  #shown = new Map<Where, Shown>();
  #strung: readonly Bead[] = [];
  #hung: readonly Hung[] = [];
  #visit: number | null = null;
  readonly #visiting = new Set<Where>();
  #sky:
    | { readonly song: Song; readonly orbits: Orbits; feels: ReadonlyMap<Where, Pick<Ring, "feel">> }
    | null = null;

  #stage: Stage = { width: 800, height: 600, top: 64, bottom: 100, under: 100, side: 0, lined: false };
  readonly #calm: Calm;

  /** `calm` says whether everything should be where it's going straight away, for anyone who doesn't want motion. */
  constructor(calm: Calm) {
    this.#calm = calm;
  }

  resize(stage: Stage): void {
    this.#stage = stage;
  }

  /** How much of itself a ring this big shows, from its shape alone to every detail. It's all there once you arrive. */
  detail(r: number): number {
    const all = Math.min(160, this.reach * 0.98);
    return ease(between((r - all * 0.44) / (all * 0.56)));
  }
  /** Whether the labels for a ring have a row of their own. */
  get lined(): boolean {
    return this.#stage.lined;
  }

  get centre(): Point {
    const { width, height, top, bottom } = this.#stage;
    return { x: width / 2, y: (top + height - bottom) / 2 };
  }

  /** The room there is between the bars, and what's beside it. There's more of it when you aren't at a ring. */
  get room(): { readonly [edge in "left" | "right" | "top" | "bottom"]: number } {
    const { width, height, top, bottom, under, side } = this.#stage, away = this.#near === null;
    const beside = away ? 0 : side;
    return { left: beside, right: width - beside, top, bottom: height - (away ? under : bottom) };
  }

  /** The room there is for the sky. However small the window, there's always some. */
  get #free(): { readonly across: number; readonly down: number } {
    const { width, height, top, bottom, side } = this.#stage;
    return { across: Math.max(width - 2 * side, 40), down: Math.max(height - top - bottom, 40) };
  }

  /** How big a ring is when you go to it, in pixels. */
  get reach(): number {
    const { across, down } = this.#free;
    if (!this.#stage.lined) return between(Math.min(across * 0.265, down * 0.315), 110, 340);
    return between(Math.min(across * 0.4, down * 0.42), 60, 340);
  }

  get view(): View {
    return this.#camera;
  }

  /** The ring you're at, or null when no ring is close enough. */
  get near(): Where | null {
    return this.#near;
  }
  /** Whether you're close enough to a ring for it to have gathered everything it's wired to. */
  get arrived(): boolean {
    return this.#near !== null && this.#fullness(this.#near) >= ARRIVED && this.gathering(this.#near) > 0.4;
  }
  /** How big a ring is, where 1 is how big it is when you go to it. */
  #fullness(id: Where): number {
    return (this.ring(id)?.r ?? 0) / this.reach;
  }
  /** How strongly a ring has gathered what it's wired to, from 0 to 1. */
  gathering(id: Where): number {
    return this.#pulls.get(id)?.strength ?? 0;
  }
  /** How much of the sky has given way to the rings that have gathered things. */
  get gathered(): number {
    return between([...this.#pulls.values()].reduce((sum, { strength }) => sum + strength, 0));
  }
  /** How far the core has gone to its corner, from 0 to 1. */
  get docked(): number {
    return this.#docked;
  }

  ring(id: Where): Shown | undefined {
    return this.#shown.get(id);
  }
  /** Every effect on a line, where you see it. */
  get beads(): readonly Hung[] {
    return this.#hung;
  }
  /** The ring that keeps this one to itself, if one does. */
  keeper(id: Where): Where | undefined {
    return this.#homes.get(id)?.within;
  }
  /** What you can see of a thing: the thing itself, or the ring it's still inside. */
  cover(id: Where): Where {
    const keeper = this.keeper(id);
    return keeper === undefined || this.ring(id)?.out === 1 ? id : this.cover(keeper);
  }
  /** Whether a ring is close enough to write in. Further away it's something to go to. */
  within(id: Where): boolean {
    return id === this.#near && (this.ring(id)?.r ?? 0) >= Math.min(130, this.reach * 0.95);
  }
  /** Whether a thing has left its own place to be beside the ring you're at. */
  away(id: Where): boolean {
    if (id === CORE) return this.#docked > 0.5;
    return this.#visiting.has(id);
  }

  /** The orbits around the core, in the window. */
  get orbits(): { readonly middle: Point; readonly scale: number; readonly of: Orbits } | null {
    const scale = this.#camera.zoom * this.#spread.sky;
    return this.#sky && { middle: this.#over({ x: 0, y: 0 }), scale, of: this.#sky.orbits };
  }
  /** How much a ring has started to matter, from 0 to 1. */
  holding(id: Where): number {
    return this.#pulls.get(id)?.hold ?? 0;
  }

  /** How far a ring has left its own place to sit beside one you're at, from 0 to 1. */
  drawn(id: Where): number {
    return Math.max(
      0,
      ...[...this.#pulls].map(([near, { hold, seats }]) => near !== id && seats.has(id) ? hold : 0),
    );
  }

  /** Where a place in the song is in the window. */
  toScreen(at: Point): Point {
    return this.#over(times(at, this.#spread.sky));
  }
  /** Which place in the song is here in the window. */
  toSky(at: Point): Point {
    return times(this.#under(at), 1 / this.#spread.sky);
  }
  #over(at: Point): Point {
    const { x, y } = this.centre, camera = this.#camera;
    return { x: x + (at.x - camera.x) * camera.zoom, y: y + (at.y - camera.y) * camera.zoom };
  }
  #under(at: Point): Point {
    const { x, y } = this.centre, camera = this.#camera;
    return { x: camera.x + (at.x - x) / camera.zoom, y: camera.y + (at.y - y) / camera.zoom };
  }

  // ---- Choosing ---------------------------------------------------------

  /** Open this many choices on one side of the ring you're at. If they have to turn, one starts in the middle. */
  open(way: Way, count: number, first = 0): void {
    this.#fan = { way, out: Array(count).fill(0), turned: first, to: first };
  }
  fold(): void {
    this.#fan = null;
  }

  /** Whether there are too many choices to see at once, so you turn through them. */
  get turns(): boolean {
    return this.#fan !== null && turns(this.#fan.out.length);
  }
  /** How far you move across the choices to turn them by one. */
  get notch(): number {
    return notch(this.#stage);
  }
  /** The choice in the middle, or the one that's about to be. */
  get facing(): number {
    const { to, out } = this.#fan!, count = out.length;
    return ((Math.round(to) % count) + count) % count;
  }
  /** Turn them by this much, under your hand or gliding on by themselves. */
  turn(by: number, gliding = false): void {
    if (!this.#fan) return;
    this.#fan.to += by;
    if (!gliding) this.#fan.turned = this.#fan.to;
  }
  /** Turn one to the middle, the short way round. */
  face(index: number): void {
    if (this.#fan) this.#fan.to = Math.round(this.#fan.to + past(index, this.#fan.to, this.#fan.out.length));
  }

  #seats(ring: Ring) {
    const { way, out, turned } = this.#fan!;
    return fan(way, out.length, ring, this.#stage, turned);
  }

  /** Where each choice is on its way out from the ring. */
  get choices(): readonly Shown[] {
    const ring = this.#near === null ? undefined : this.#shown.get(this.#near);
    if (!this.#fan || !ring) return [];
    const { out } = this.#fan;
    return this.#seats(ring).map((seat, i) => {
      const t = out[i]!, far = Math.max(1, apart(ring, seat)), rim = ring.r / far;
      const from = { x: mix(ring.x, seat.x, rim), y: mix(ring.y, seat.y, rim), r: seat.r * 0.3 };
      return { ...blend(from, seat, t), light: t * seat.light, out: 1 };
    });
  }
  /** The choice here, by where it will be once it's all the way out. */
  choiceAt(at: Point): number | null {
    const ring = this.#near === null ? undefined : this.#shown.get(this.#near);
    if (!this.#fan || !ring) return null;
    let best: number | null = null, nearest = Infinity;
    this.#seats(ring).forEach((seat, i) => {
      const far = apart(seat, at);
      if (seat.light > 0.1 && far <= reachOf(seat) && far - seat.r < nearest) {
        [best, nearest] = [i, far - seat.r];
      }
    });
    return best;
  }

  // ---- Looking around ---------------------------------------------------

  /** How close you like to be to a ring, going by the one you're at if you've moved nearer to it or further off. */
  get closeness(): number {
    return !this.#rest && this.arrived ? this.#fullness(this.#near!) : this.#closeness;
  }
  set closeness(closeness: number) {
    this.#closeness = between(closeness, ARRIVED, 8);
  }

  /** Go to a ring, or step back to the whole sky with null. */
  go(id: Where | null): void {
    // However you were looking just now is how you'll look next time, unless you were still on the way.
    if (!this.#rest) {
      if (this.arrived) this.#closeness = this.closeness;
      else if (this.#near === null && this.#camera.zoom * sizes.section < this.reach / 2) {
        this.#whole = this.#camera;
      }
    }
    this.#near = id;
    this.#rest = { on: id };
  }

  pan(by: Point): void {
    const { x, y, zoom } = this.#camera;
    this.#take({ x: x - by.x / zoom, y: y - by.y / zoom, zoom });
  }

  /**
   * Come closer or step back. The place under your hand stays there, unless
   * you're on your way to a ring. Then the ring comes to the middle instead.
   */
  zoom(by: number, at: Point, onto: Where | null = null): void {
    const { zoom } = this.#camera, { centre, reach } = this;
    const size = (this.#near === null ? undefined : this.#homes.get(this.#near))?.size ?? sizes.section;
    const next = between(
      zoom * by,
      Math.min(0.15, this.#everything().zoom),
      Math.max(zoom, 8 * reach / size),
    );
    const grew = next / zoom;
    const ring = onto === null || grew <= 1 ? undefined : this.#home(onto);
    if (!ring) return this.#take(this.#keeping(this.#under(at), at, next));
    const there = ease(between((ring.r / reach - 0.9) / 0.4));
    const goal = (axis: "x" | "y") =>
      mix(
        centre[axis] + (ring[axis] - centre[axis]) / grew,
        at[axis] + (ring[axis] - at[axis]) * grew,
        there,
      );
    this.#take(this.#keeping(this.#homes.get(onto!)!, { x: goal("x"), y: goal("y") }, next));
  }

  /** Move things apart or together. In the sky, what's under your hand stays there. */
  spread(by: number, at: Point): void {
    if (this.#near !== null) {
      this.#spread.ring = between(this.#spread.ring * by, 0.15, 6);
      return this.#arrange();
    }
    const before = this.#under(at), was = this.#spread.sky;
    const change = (this.#spread.sky = between(was * by, 0.3, 6)) / was;
    for (const [id, home] of this.#homes) {
      // What a ring keeps goes where it goes, no further from it than before.
      if (home.within === undefined) this.#shift(id, times(home, change - 1));
    }
    this.#take(this.#keeping(times(before, change), at, this.#camera.zoom));
  }

  /** Whether you've moved the view from where it rests. */
  get moved(): boolean {
    if (!this.#rest) return true;
    return this.#near === null
      ? this.#whole !== null || this.#spread.sky !== 1
      : this.#closeness !== 1 || this.#spread.ring !== 1;
  }
  /** Go back to the view that has room for everything that matters here. */
  fit(): void {
    if (this.#near === null) [this.#whole, this.#spread.sky] = [null, 1];
    else [this.#closeness, this.#spread.ring] = [1, 1];
    this.#rest = { on: this.#near };
  }
  /** Forget where you were looking, for a different song. */
  reset(): void {
    this.#near = this.#whole = null;
    this.#rest = { on: null };
    this.#spread.sky = 1;
  }

  /** The view that puts a place in the sky right here in the window. */
  #keeping(place: Point, at: Point, zoom: number): View {
    const { x, y } = this.centre;
    return { x: place.x - (at.x - x) / zoom, y: place.y - (at.y - y) / zoom, zoom };
  }
  /** Your hand has the camera now. */
  #take(view: View): void {
    this.#camera = view;
    this.#rest = null;
    this.#near = this.#strongest();
    this.#arrange();
  }

  /** A ring in its own place, whether or not it's there right now. */
  #home(id: Where): Ring | undefined {
    const home = this.#homes.get(id);
    return home && { ...this.#over(home), r: home.size * home.grown * this.#camera.zoom };
  }
  #outside(id: Where): boolean {
    const ring = this.#home(id), { width, height } = this.#stage;
    if (!ring) return false;
    const { x, y, r } = ring;
    return x + r < 0 || x - r > width || y + r < 0 || y - r > height;
  }

  /**
   * How much a ring matters from here, from how big it is and how far it is
   * from the middle. It's at its strongest anywhere in the middle and fades
   * towards the edge, so moving between two rings trades one for the other.
   */
  #pullOf(id: Where): { hold: number; strength: number } {
    const ring = this.#home(id);
    // On the way somewhere, the rings you pass don't join in.
    if (!ring || this.#rest && this.#rest.on !== id) return { hold: 0, strength: 0 };
    const { reach } = this, full = ring.r / reach;
    const inside = (ring.r - apart(this.centre, ring)) / reach;
    const central = ease(between((inside + 0.3) / 0.6));
    const over = (low: number, high: number) => ease(between((full - low) / (high - low))) * central;
    return { hold: over(NOTICED, COMING), strength: over(COMING, ARRIVED) };
  }

  /** The ring that matters most from here. */
  #strongest(): Where | null {
    let best: Where | null = null, most = 0.01;
    for (const id of this.#homes.keys()) {
      const { hold, strength } = this.#pullOf(id);
      if (hold + strength > most) [best, most] = [id, hold + strength];
    }
    return best;
  }

  // ---- Every frame ------------------------------------------------------

  /** Move everything one frame closer to where it belongs. Says whether it has arrived. */
  advance(
    song: Song,
    carried: { id: Where; at: Point } | null,
    seconds: number,
    visit: number | null = null,
  ): boolean {
    const quick = this.#calm.matches ? 1 : 1 - Math.exp(-seconds * 11);
    let moved = 0;
    const nearer = (now: number, goal: number, scale = 1) => {
      const next = Math.abs(goal - now) * scale < 0.05 ? goal : mix(now, goal, quick);
      moved = Math.max(moved, Math.abs(goal - next) * scale);
      return next;
    };

    const empty = !this.#homes.size;
    if (this.#sky?.song !== song || this.#visit !== visit) this.#strung = beadsOn(song, visit);
    this.#visit = visit;
    this.#settle(song, nearer);
    if (this.#near !== null && !this.#homes.has(this.#near)) this.go(null);

    const goal = this.#goal();
    if (goal) {
      const arrived = distance(this.#camera, goal) < 0.05 || empty && this.#near === null;
      this.#camera = arrived ? goal : part(this.#camera, goal, quick);
      if (!arrived) moved = Math.max(moved, distance(this.#camera, goal));
    }

    const waits = this.#near === null ? this.#outside(CORE) : this.#near !== CORE;
    this.#docked = nearer(this.#docked, waits ? 1 : 0, 300);

    this.#gather(song, nearer);

    this.#room = nearer(this.#room, this.#fan ? 1 : 0, 300);
    if (this.#fan) {
      const { out: all, turned, to } = this.#fan;
      all.forEach((out, i) => {
        // They open from the middle outwards.
        const far = this.turns ? past(i, turned, all.length) : i - (all.length - 1) / 2;
        if (this.#room > Math.min(Math.abs(far) * 0.05, 0.9)) all[i] = nearer(out, 1, 300);
      });
      this.#fan.turned = nearer(turned, to, 100);
    }

    for (const [id, slip] of this.#slips) {
      const left = times(slip, 1 - quick);
      if (Math.hypot(left.x, left.y) < 0.05) this.#slips.delete(id);
      else this.#slips.set(id, left);
      moved = 1;
    }
    this.#arrange();
    if (carried && this.#shown.has(carried.id)) {
      const { x, y } = this.#shown.get(carried.id)!, slip = this.#slips.get(carried.id) ?? { x: 0, y: 0 };
      this.#slips.set(carried.id, { x: carried.at.x - x + slip.x, y: carried.at.y - y + slip.y });
      this.#arrange();
    }
    return moved === 0;
  }

  /** Bring every home towards its place in the song. */
  #settle(song: Song, nearer: (now: number, goal: number, scale?: number) => number): void {
    const { sky } = this.#spread, { zoom } = this.#camera;
    if (this.#sky?.song !== song) {
      const feels = song.things.filter(isMaterial).map((each) => [each.id, feelOf(song, each)] as const);
      this.#sky = { song, orbits: orbits(song), feels: new Map(feels) };
    }
    const { places } = this.#sky.orbits;
    for (const id of this.#homes.keys()) if (!places.has(id)) this.#homes.delete(id);
    this.#places = new Map();
    for (const [id, { x, y, r, within }] of places) {
      const keeper = within === undefined ? undefined : this.#places.get(within)!;
      const place = keeper ? { x: keeper.x + x, y: keeper.y + y } : times({ x, y }, sky);
      this.#places.set(id, place);
      const kind = find(song, id)?.kind, seat = kind ? besides[kind] : r;
      const home = this.#homes.get(id);
      if (!home) {
        this.#homes.set(id, { ...place, size: r, seat, within, grown: nearer(0.2, 1, 60) });
        continue;
      }
      home.within = within;
      home.seat = seat;
      this.#shift(id, {
        x: nearer(home.x, place.x, zoom) - home.x,
        y: nearer(home.y, place.y, zoom) - home.y,
      });
      home.size = nearer(home.size, r, zoom);
      home.grown = nearer(home.grown, 1, 60);
    }
  }

  /** Move a ring, and everything it keeps with it. */
  #shift(id: Where, { x, y }: Point): void {
    if (!x && !y) return;
    const home = this.#homes.get(id)!;
    home.x += x;
    home.y += y;
    for (const [each, { within }] of this.#homes) if (within === id) this.#shift(each, { x, y });
  }

  /** Where the camera rests, or null while you hold it. */
  #goal(): View | null {
    if (!this.#rest) return null;
    const { on } = this.#rest;
    if (on === null) return this.#whole ?? this.#everything();
    const { across, down } = this.#free;
    const r = Math.min(this.reach * this.#closeness, across / 2, down / 2);
    return { ...this.#places.get(on)!, zoom: r / this.#homes.get(on)!.size };
  }

  /** A view with everything in it. */
  #everything(): View {
    if (!this.#places.size) return { x: 0, y: 0, zoom: 1 };
    const { width, height, top, under, side, lined } = this.#stage;
    const across = Math.max(side ? width - 2 * side + CORNERS : width, 40),
      down = Math.max(height - top - under, 40);
    const all = [...this.#places].map(([id, place]) => ({ ...place, home: this.#homes.get(id)! }))
      .filter(({ home }) => home.within === undefined).map(({ x, y, home }) => ({ x, y, r: home.size }));
    const rim = (this.#sky?.orbits.rim ?? 0) * this.#spread.sky;
    if (rim) all.push({ x: 0, y: 0, r: rim });
    let left = Math.min(...all.map(({ x, r }) => x - r)), right = Math.max(...all.map(({ x, r }) => x + r));
    let high = Math.min(...all.map(({ y, r }) => y - r)), low = Math.max(...all.map(({ y, r }) => y + r));
    // Once there's a song, it stays in the middle.
    if (this.#places.has(CORE)) {
      right = Math.max(right, -left);
      low = Math.max(low, -high);
      [left, high] = [-right, -low];
    }
    // Leave space around it, but never more than it gets itself. A small window has none to spare.
    const beside = (room: number, space: number) => Math.max(room - (lined ? 32 : space), room / 2);
    const zoom = Math.min(beside(across, 130) / (right - left), beside(down, 90) / (low - high));
    const view = {
      x: (left + right) / 2,
      y: (high + low) / 2,
      zoom: Math.min(zoom, 1.1, this.reach * NOTICED * 0.96 / 72),
    };
    // There's more room for this than for a ring, so its middle is further down.
    return this.#keeping(view, { x: width / 2, y: (top + height - under) / 2 }, view.zoom);
  }

  /** Let each ring that matters from here gather what it's wired to. */
  #gather(song: Song, nearer: (now: number, goal: number, scale?: number) => number): void {
    for (const id of this.#homes.keys()) {
      const goal = this.#pullOf(id), pull = this.#pulls.get(id) ?? { hold: 0, strength: 0, seats: new Map() };
      pull.hold = nearer(pull.hold, goal.hold, 300);
      pull.strength = nearer(pull.strength, goal.strength, 300);
      if (pull.hold === 0 && pull.strength === 0) {
        this.#pulls.delete(id);
        continue;
      }
      const near = directions(song, id, this.#places), around = this.#around(id);
      const wanted = seats(near, this.reach + this.#gap + sizes.section, around ? holds(around) : undefined);
      const tucked = around && corners(wanted, (each) => this.#homes.get(each)!.seat, around);
      pull.seats = new Map([...wanted].map(([each, { angle, room }]) => {
        const now = pull.seats.get(each), to = tucked?.get(each), from = now?.tucked ?? to;
        const turn = now ? ((angle - now.angle + TAU * 1.5) % TAU) - TAU / 2 : 0;
        return [each, {
          angle: now ? nearer(now.angle, now.angle + turn, 300) : angle,
          room,
          ...(to && from &&
            { tucked: { x: nearer(from.x, to.x), y: nearer(from.y, to.y), r: nearer(from.r, to.r) } }),
        }];
      }));
      this.#pulls.set(id, pull);
    }
    for (const id of this.#pulls.keys()) if (!this.#homes.has(id)) this.#pulls.delete(id);
  }

  /** The room round a ring at rest, when the window has none beside it. */
  #around(id: Where): Around | null {
    const { side, lined } = this.#stage,
      { across, down } = this.#free,
      { x, y } = this.centre,
      core = this.#corner;
    if (!lined) return null;
    return {
      r: this.reach + (id === CORE ? NAMED : 0),
      far: this.#gap,
      across: across / 2,
      down: down / 2,
      // The core waits in the corner of this room, unless there's some beside it or you're at the core.
      taken: side || id === CORE ? null : { x: core.x - x, y: core.y - y, r: core.r },
    };
  }

  /** The room between a ring and what sits around it. */
  get #gap(): number {
    return Math.max(58, this.reach * 0.3);
  }

  /** Work out where every ring is in the window. */
  #arrange(): void {
    const homes = new Map([...this.#homes.keys()].map((id) => [id, this.#home(id)!]));
    const pulls = [...this.#pulls].filter(([id]) => homes.has(id));
    // What a ring keeps goes wherever that ring goes, until you come to it for itself.
    const settle = (
      id: Where,
      rings: ReadonlyMap<Where, Ring>,
      except: Where | null,
      holds: number,
    ): Ring => {
      const home = homes.get(id)!, { within } = this.#homes.get(id)!;
      const pulling = pulls.filter(([near]) => near !== except);
      if (within === undefined) return this.#beside(id, home, pulling, rings);
      const from = homes.get(within)!, keeper = settle(within, rings, except ?? (holds ? id : null), 0);
      const scale = keeper.r / from.r;
      const along = {
        x: keeper.x + (home.x - from.x) * scale,
        y: keeper.y + (home.y - from.y) * scale,
        r: home.r * scale,
      };
      return this.#beside(id, blend(along, home, ease(holds)), pulling, rings);
    };
    // A ring can be leaving one place for another, so find those before what sits around them.
    const held = new Map(pulls.map(([id, { hold }]) => [id, settle(id, homes, null, hold)]));
    this.#visiting.clear();
    this.#shown = new Map([...homes].map(([id, home]) => {
      const ring = held.get(id) ?? settle(id, held, null, 0);
      if (apart(ring, home) > 2) this.#visiting.add(id);
      const slip = this.#slips.get(id);
      let seated = this.holding(id), aside = 0;
      for (const [near, { strength, seats }] of pulls) {
        if (seats.has(id)) seated = Math.max(seated, strength);
        else if (near !== id) aside += strength;
      }
      const out = this.#homes.get(id)!.within === undefined
        ? 1
        : Math.max(seated, ease(between((ring.r - PEEKS) / SHOWS)));
      const hushed = id === this.#near ? 1 : mix(1, HUSHED, this.#room);
      const light = (slip ? 1 : mix(1, FAINT, between(aside)) * hushed) * out;
      const shown = slip ? { x: ring.x + slip.x, y: ring.y + slip.y, r: ring.r } : ring;
      return [
        id,
        id === CORE ? this.#dock(shown, light) : { ...shown, light, out, ...this.#sky?.feels.get(id) },
      ];
    }));
    this.#string();
  }

  /** Put each bead on its line. An effect that's only on one line is the bead, until you go to it. */
  #string(): void {
    const sky = this.orbits, only = this.#sky ? alongOne(this.#sky.song) : new Map<Where, Bead>();
    this.#hung = this.#strung.flatMap((bead): Hung[] => {
      const from = this.#shown.get(bead.from), to = this.#shown.get(bead.to);
      if (!from || !to || !sky) return [];
      const near = ease(Math.max(this.holding(bead.from), this.holding(bead.to)));
      const straight = onLine(bead, from, to), { middle, scale, of } = sky;
      // With nothing in the middle, lines go straight across the sky as well.
      const lane = near === 1 || apart(to, middle) < to.r || apart(from, middle) < from.r
        ? straight
        : onLane(bead, to, middle, of.track(bead.from, bead.to) * scale, scale);
      const ring = blend(lane, straight, near), light = Math.min(from.light, to.light);
      return [{ ...ring, bead, light, itself: only.has(bead.effect) }];
    });
    for (const { bead: { effect }, x, y, r, light, itself } of this.#hung) {
      const own = this.#shown.get(effect), hold = ease(this.holding(effect));
      if (!own || !itself || this.#slips.has(effect)) continue;
      if (hold < 1) this.#visiting.add(effect);
      const ring = blend({ x, y, r }, own, hold);
      this.#shown.set(effect, { ...own, ...ring, light: mix(light, own.light, hold), out: 1 });
    }
  }

  /** Where a ring is once everything pulling on it has had its share. */
  #beside(id: Where, home: Ring, pulls: [Where, Pull][], rings: ReadonlyMap<Where, Ring>): Ring {
    const { ring: spread } = this.#spread, { seat: size, grown } = this.#homes.get(id)!;
    const { top, bottom, height } = this.#stage, { y: middle } = this.centre;
    return pulls.reduce((now, [near, { hold, strength, seats }]) => {
      const seat = seats.get(id), ring = rings.get(near);
      if (!seat || !ring || near === id) return now;
      const full = ring.r / this.reach, { tucked } = seat;
      if (tucked) {
        const r = tucked.r * Math.min(1, full) * grown, out = full * mix(1, spread, 0.5);
        const sat = { x: ring.x + tucked.x * out, y: ring.y + tucked.y * out, r };
        const least = Math.hypot(tucked.x, tucked.y) * full;
        return blend(blend(now, this.#leashed(home, ring, r, least), hold), sat, strength);
      }
      const r = Math.min(size, seat.room * Math.min(1, full)) * grown;
      const out = ring.r + this.#gap * spread + r, up = -Math.cos(seat.angle) * out;
      // Everything stays inside the window until you come closer or spread it out yourself.
      const loose = spread > 1 ? 1 : ease(between((full - 1) / 0.4));
      const inside = between(up, top + r - middle, height - bottom - r - 20 - middle);
      const sat = { x: ring.x + Math.sin(seat.angle) * out, y: ring.y + mix(inside, up, loose), r };
      return blend(blend(now, this.#leashed(home, ring, r, out), hold), sat, strength);
    }, home);
  }

  /** What's wired to the ring you're at waits at the window's edge when its own place is further out. */
  #leashed(home: Ring, ring: Ring, r: number, least: number): Ring {
    const { width, height, top, bottom } = this.#stage, far = apart(ring, home);
    const room = (from: number, to: number, low: number, high: number) =>
      to > high ? (high - from) / (to - from) : to < low ? (low - from) / (to - from) : 1;
    const share = Math.min(
      room(ring.x, home.x, r + 16, width - r - 16),
      room(ring.y, home.y, top + r, height - bottom - r - 20),
    );
    const kept = between(share, Math.min(1, least / Math.max(1, far)), 1);
    return { x: mix(ring.x, home.x, kept), y: mix(ring.y, home.y, kept), r: mix(r, home.r, kept ** 3) };
  }

  /** Where the core waits while you're somewhere else. It's smaller where there's nothing beside the ring. */
  get #corner(): Ring {
    const { top, side, lined } = this.#stage;
    return lined && !side ? { x: 31, y: top + 29, r: 23 } : { x: 62, y: top + 66, r: 40 };
  }
  #dock(ring: Ring, light: number): Shown {
    const there = this.#docked;
    return { ...blend(ring, this.#corner, there), light: mix(light, 1, there), out: 1 };
  }
}

function times(at: Point, by: number): Point {
  return { x: at.x * by, y: at.y * by };
}
function blend(a: Ring, b: Ring, t: number): Ring {
  return { x: mix(a.x, b.x, t), y: mix(a.y, b.y, t), r: mix(a.r, b.r, t) };
}
