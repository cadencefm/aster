// Turning music into places on a ring and back. Drawing and touch share these,
// so what you see is what you can hold.
import type { Filter, Material, Section, Song, Thing, Wave, WaveShape } from "../song/model.ts";
import { get, limits } from "../song/model.ts";
import { cycle, strikes } from "../song/strikes.ts";
import { heardAt, swingOf, writtenAt } from "../song/swing.ts";
import { fromDb, upFrom } from "../song/decibels.ts";

export const TAU = 2 * Math.PI;

export interface Point {
  readonly x: number;
  readonly y: number;
}
export interface Ring extends Point {
  readonly r: number;
  /** How the steps round it bend. */
  readonly feel?: { readonly steps: number; readonly swing: number };
}

/** How a material's own steps bend. With an odd number, they swap over each time round, so it shows them even. */
export function feelOf(song: Song, material: Material, steps = cycle(song, material)): Pick<Ring, "feel"> {
  const swing = swingOf(song, material);
  return swing && steps % 2 === 0 ? { feel: { steps, swing } } : {};
}

export const mix = (a: number, b: number, t: number) => a + (b - a) * t;
export const between = (value: number, low = 0, high = 1) => Math.min(high, Math.max(low, value));
export const ease = (t: number) => t * t * (3 - 2 * t);
export const apart = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** `turn` runs from 0 to 1, clockwise from the top. `out` is 0 at the centre and 1 at the rim. */
export function on(ring: Ring, turn: number, out: number): Point {
  const angle = bent(ring, turn) * TAU;
  return { x: ring.x + Math.sin(angle) * out * ring.r, y: ring.y - Math.cos(angle) * out * ring.r };
}

export function where(ring: Ring, at: Point): { turn: number; out: number } {
  const x = at.x - ring.x, y = at.y - ring.y;
  const turn = (Math.atan2(x, -y) / TAU + 1) % 1, { feel } = ring;
  return {
    turn: feel ? writtenAt(turn * feel.steps, feel.swing) / feel.steps : turn,
    out: Math.hypot(x, y) / ring.r,
  };
}

function bent({ feel }: Ring, turn: number): number {
  return feel ? heardAt(turn * feel.steps, feel.swing) / feel.steps : turn;
}

/** The canvas angle for a turn. */
export const radians = (ring: Ring, turn: number) => (bent(ring, turn) - 0.25) * TAU;

/** The middle of every ring is kept clear for its name. */
export const HUB = 0.29;
/** The rim itself, clear of the highest note. Drag along it to choose a stretch of time. */
export const RIM = 0.955;
/** How far out from the rim the names that follow it reach, in pixels. Sections have theirs round the core. */
export const NAMED = 21;
const INNER = 0.38, OUTER = 0.9;

export interface Span {
  readonly low: number;
  readonly high: number;
}

/** The range a melody is written in, until it has notes past it. */
const USUAL: Span = { low: -2, high: 9 };

/** How far its chords take a melody down and up. */
function carried(song: Song, thing: Thing): Span {
  if (thing.kind !== "follow" || thing.how !== "move") return { low: 0, high: 0 };
  const roots = get(song, thing.chords, "chords").chords.map((chord) => chord.root);
  return { low: Math.min(0, ...roots), high: Math.max(0, ...roots) };
}

/**
 * The degrees a ring makes room for, a whole octave at a time. It allows for where the chords will take a tune.
 * At the ring you're at, the range its notes are `written` in was settled when you came. What you write there
 * can be past the edge over another chord. So then it's enough to have room for each note once.
 */
export function spanOf(song: Song, thing: Thing, written: Span | null = null): Span {
  if (thing.kind === "chords") return { low: -3, high: 5 };
  if (thing.kind !== "phrase" && thing.kind !== "follow") return { low: 0, high: 1 };
  const all = strikes(song, thing.id), far = carried(song, thing);
  const each = written ? [...Map.groupBy(all, ({ note }) => note).values()] : all.map((strike) => [strike]);
  let { low, high } = written ?? USUAL;
  low += far.low;
  high += far.high;
  while (each.some((heard) => heard.every(({ degree }) => degree < low))) low -= 7;
  while (each.some((heard) => heard.every(({ degree }) => degree > high))) high += 7;
  return { low, high };
}

/** The range a ring's notes are written in, with room for all of them over every chord. */
export function writtenIn(song: Song, thing: Thing): Span {
  const { low, high } = spanOf(song, thing), far = carried(song, thing);
  return { low: low - far.low, high: high - far.high };
}

/** How far out a degree is. Past the edge they're closer and closer together, so there's always somewhere to see one. */
export function outOf({ low, high }: Span, degree: number): number {
  const past = Math.max(low - degree, degree - high, 0), closer = past / (past + 1);
  if (degree < low) return INNER - 0.05 * closer;
  if (degree > high) return OUTER + 0.035 * closer;
  return mix(INNER, OUTER, (degree - low) / (high - low));
}

export function degreeAt(span: Span, out: number): number {
  const degree = Math.round(
    between(mix(span.low, span.high, (out - INNER) / (OUTER - INNER)), span.low, span.high),
  );
  // Rounding can leave a negative zero, which a saved song wouldn't keep.
  return degree || 0;
}

/** Drums sit on their own circles, the first nearest the middle. */
export function outOfPiece(count: number, piece: number): number {
  return mix(0.46, 0.84, count > 1 ? piece / (count - 1) : 0.5);
}

export function pieceAt(count: number, out: number): number {
  return Math.round(between(count > 1 ? (out - 0.46) / 0.38 : 0) * (count - 1));
}

/** A part's band in a section, the first part outermost. */
export function band(count: number, index: number): { inner: number; outer: number } {
  const height = Math.min(0.16, 0.58 / Math.max(1, count));
  const outer = 0.94 - index * height;
  return { inner: outer - height * 0.86, outer };
}

function bandAt(count: number, out: number): number | undefined {
  for (let i = 0; i < count; i++) {
    const { inner, outer } = band(count, i);
    if (out >= inner - 0.01 && out <= outer + 0.02) return i;
  }
  return undefined;
}

/** A bar of one part in a section. */
export interface Slot {
  readonly part: number;
  readonly bar: number;
}

export function slotAt(ring: Ring, { bars, parts }: Section, at: Point): Slot | null {
  const { turn, out } = where(ring, at), part = bandAt(parts.length, out);
  return part === undefined ? null : { part, bar: Math.min(bars - 1, Math.floor(turn * bars)) };
}

/** The stretch whose beginning is under a point in a part. The first begins at the top and stays there. */
export function edgeAt(ring: Ring, { bars, parts }: Section, part: number, at: Point): number | null {
  const { out } = where(ring, at);
  const near = parts[part]!.stretches.findIndex(({ from }, i) =>
    i > 0 && from < bars && apart(on(ring, from / bars, out), at) < 7
  );
  return near < 0 ? null : near;
}

/** Turning the handle on the rim this far adds one step, one bar in a section, or one beat in a shape. */
export const STEP_TURN = 1 / 48;
export const BAR_TURN = 1 / 14;
export const BEAT_TURN = 1 / 24;

// One note's life round a ring: it rises, falls to where it holds, and leaves
// a tail. Short times get more room than their share, since they matter most.
const RISE = 0.2, FALL = 0.3, HOLD = 0.14, TAIL = 0.28;
const shares = { rise: [0.0005, 4, RISE], fall: [0.01, 8, FALL], tail: [0.01, 8, TAIL] } as const;

function share(seconds: number, kind: keyof typeof shares): number {
  const [low, high, most] = shares[kind];
  return most * (0.06 + 0.94 * between(Math.log(seconds / low) / Math.log(high / low)));
}

export function secondsFor(turn: number, kind: keyof typeof shares): number {
  const [low, high, most] = shares[kind];
  return low * (high / low) ** between((turn / most - 0.06) / 0.94);
}

interface Life {
  readonly rise: number;
  readonly fall: number;
  readonly hold: number;
  readonly tail: number;
}

/** Where each stage of the note ends, in turns. */
export function lifeOf(envelope: Life): { top: number; held: number; off: number; end: number } {
  const top = share(envelope.rise, "rise");
  const held = top + share(envelope.fall, "fall");
  const off = held + (envelope.hold > 0.001 ? HOLD : 0);
  return { top, held, off, end: off + share(envelope.tail, "tail") };
}

/** The envelope's height at a turn round the ring. */
export function heightAt(envelope: Life, turn: number): number {
  const { top, held, off, end } = lifeOf(envelope);
  if (turn < 0 || turn >= end) return 0;
  if (turn < top) return turn / top;
  if (turn < held) {
    return envelope.hold + (1 - envelope.hold) * Math.exp(-FALL * ((turn - top) / (held - top)) ** 1.6);
  }
  if (turn < off) return envelope.hold;
  const from = envelope.hold > 0.001 ? envelope.hold : 0;
  return from * Math.exp(-FALL * (turn - off) / (end - off));
}

/** Where a note of this age is on the ring, given how long it's held. */
export function lifeTurn(envelope: Life, age: number, gate: number): number {
  const { top, held, off, end } = lifeOf(envelope);
  if (age >= gate) return mix(off, end, between((age - gate) / envelope.tail));
  if (age < envelope.rise) return top * age / envelope.rise;
  const falling = (age - envelope.rise) / envelope.fall;
  if (falling < 1) return mix(top, held, between(falling) ** (1 / 1.6));
  return mix(
    held,
    off,
    between((age - envelope.rise - envelope.fall) / Math.max(0.05, gate - envelope.rise - envelope.fall)),
  );
}

const LOUD = [0.38, 0.92] as const;
export const loudOut = (height: number) => mix(LOUD[0], LOUD[1], height);
export const loudAt = (out: number) => between((out - LOUD[0]) / (LOUD[1] - LOUD[0]));

const DARK = 40, BRIGHT = 16000;
export const brightOut = (hz: number) =>
  mix(LOUD[0], LOUD[1], between(Math.log(hz / DARK) / Math.log(BRIGHT / DARK)));
export const brightAt = (out: number) => DARK * (BRIGHT / DARK) ** loudAt(out);

// A filter's ring is one note's life, the same as its envelope's. How bright it
// lets the sound be is how far out its edge is.
export function edgeOut(song: Song, { cutoff, sweep }: Filter, turn: number, moved = 0): number {
  const lift = sweep ? sweep.octaves * heightAt(get(song, sweep.by, "envelope"), turn) : 0;
  return brightOut(cutoff * 2 ** (lift + moved));
}
/** When the envelope that opens a filter is all the way open. */
export function openest(song: Song, { sweep }: Filter): number {
  return sweep ? lifeOf(get(song, sweep.by, "envelope")).top : 0;
}

// A wave's ring is the note going round once, so a wave twice as fast goes up
// and down twice on the way.
const LEVEL = 0.66, SWING = 0.22;
export const swingOut = (value: number) => LEVEL + SWING * value;

// A drive's ring goes from quiet to loud, and a wave on it grows until it goes flat.
export const LEVEL_OUT = LEVEL;
const REACH = 0.3, SOFTEST = 30;
/** How far out a drive's ceiling is, by how loud it is. */
export const ceilingOut = (level: number) => LEVEL + REACH * Math.max(0.08, upFrom(SOFTEST, level));
export const ceilingAt = (out: number) => {
  const height = between((out - LEVEL) / REACH);
  return height <= 0.08 ? 0 : fromDb((height - 1) * SOFTEST);
};
/** It begins just past the top and ends just before it. */
const FIRST = 0.03, LAST = 0.97;
/** How far back from its loud end somewhere is, from 0 to 1. */
const backAt = (turn: number) => between((LAST - turn) / (LAST - FIRST));
const [, MOST_PUSH] = limits.push;
/** Where on the way round a drive starts to go flat. The harder it's pushed, the sooner. */
export const flatTurn = (push: number) => mix(LAST, FIRST, push / MOST_PUSH);
export const pushFor = (turn: number) => backAt(turn) * MOST_PUSH;

// A compressor's ring goes from quiet to loud too, and how far out it is says how
// much gets through. Whatever it holds down bends in from the rim.
export const THROUGH_OUT = 0.88;
const HELD_OUT = 0.44, MOST_HELD = 40;
export const heldOut = (held: number) => mix(THROUGH_OUT, HELD_OUT, between(held / MOST_HELD));
export const heldAt = (out: number) => between((THROUGH_OUT - out) / (THROUGH_OUT - HELD_OUT)) * MOST_HELD;
const [QUIETEST_START] = limits.over;
/** Where on the way round something this loud is, in dB. */
export const loudTurn = (loud: number) => mix(LAST, FIRST, between(loud / QUIETEST_START));
export const loudFor = (turn: number) => mix(0, QUIETEST_START, backAt(turn));

export function shapeAt(shape: WaveShape, turn: number): number {
  const t = turn - Math.floor(turn);
  switch (shape) {
    case "sine":
      return Math.sin(t * TAU);
    case "square":
      return t < 0.5 ? 1 : -1;
    case "saw":
      return 1 - 2 * t;
    case "triangle":
      return 1 - 4 * Math.abs(((t + 0.75) % 1) - 0.5);
  }
}
/** How high a wave is at a turn of its note, with whatever shakes it. */
export function waveAt(song: Song, { shape, ratio, shake }: Wave, turn: number): number {
  const shaken = shake ? shake.depth / TAU * waveAt(song, get(song, shake.by, "wave"), turn) : 0;
  return shapeAt(shape, turn * ratio + shaken);
}

/** The times round you can turn a wave to. Slower than its note goes below it. */
const TIMES = [0.125, 0.25, 0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16];
export const TIMES_TURN = 1 / 16;
export function timesFrom(ratio: number, by: number): number {
  if (!by) return ratio;
  const at = TIMES.reduce(
    (best, each, i) => Math.abs(Math.log(each / ratio)) < Math.abs(Math.log(TIMES[best]! / ratio)) ? i : best,
    0,
  );
  return TIMES[between(at + by, 0, TIMES.length - 1)]!;
}
