// The rings where sound comes out. A strip's ring faces you: left is left, right
// is right, and out is louder. What it sends hangs from the bottom of it. Round
// the outside of everything is the main, which is as long as the song.
import { aside, faded, LOUDEST, QUIETEST, travel } from "../song/fader.ts";
import { dialOf } from "../song/shape.ts";
import type { Dial, Echo, Room, Song, Strip } from "../song/model.ts";
import { find, get } from "../song/model.ts";
import { colour, type Loud } from "./look.ts";
import { INK, LIVE, type Pen, sheer } from "./pen.ts";
import { between, mix, on, type Point, type Ring, TAU } from "./ring.ts";

const FADER = [0.42, 0.93] as const;
/** How far out a level is. All the way in is off. */
export const faderOut = (level: number) => mix(FADER[0], FADER[1], travel(level));
export const faderAt = (out: number) => {
  const height = between((out - FADER[0]) / (FADER[1] - FADER[0]));
  return height <= 0.01 ? 0 : 10 ** (mix(QUIETEST, LOUDEST, height) / 20);
};

/** Hard left and hard right are a quarter of the way round from the top. */
export const sideTurn = (side: number) => side / 4;
export const sideFor = (turn: number) => between(turn * 4, -1, 1);

/** Where each send hangs, from left to right along the bottom. */
export const sendTurn = (at: number, of: number) => 0.5 - (at - (of - 1) / 2) * Math.min(0.13, 0.42 / of);

export function decibels(level: number): string {
  const value = 20 * Math.log10(Math.max(1e-9, level));
  return value <= QUIETEST
    ? "off"
    : `${value >= 0.05 ? "+" : value <= -0.05 ? "−" : ""}${Math.abs(value).toFixed(1)} dB`;
}

interface Face {
  readonly pen: Pen;
  readonly song: Song;
  readonly ring: Ring;
  readonly hex: string;
  readonly open: number;
}

/** A track to slide a knob along, lit as far as it's turned up right now. The knob stays where you put it. */
function fader({ pen, ring }: Face, turn: number, level: number, hex: string, alpha: number, moved: boolean) {
  pen.line(on(ring, turn, FADER[0]), on(ring, turn, FADER[1]), sheer(hex, 0.22 * alpha), 1.2);
  const now = on(ring, turn, faderOut(level));
  if (level > 0) pen.line(on(ring, turn, FADER[0]), now, sheer(hex, 0.85 * alpha), 3);
  if (moved) pen.disc(now, 4, sheer(LIVE, alpha));
}

export function strip(
  face: Face,
  { id, name, hears, level, side, sends, through }: Strip,
  loud: Loud | undefined,
  lifts: ReadonlyMap<string, number>,
): void {
  const by = (dial: Dial) => lifts.get(dialOf({ of: id, dial }));
  const nowAt = faded(level, by("level") ?? 0), turned = aside(side, by("side") ?? 0);
  const { pen, song, ring, hex, open } = face, { c } = pen;
  const back = hears.length ? undefined : find(song, through[0] ?? "");
  const halves = [[loud?.right ?? 0, -0.25], [loud?.left ?? 0, 0.25]] as const;
  for (const [now, from] of halves) {
    // It fills from the middle, so even a small one breathes with the music.
    const out = now > 1e-4 ? mix(0, faderOut(now), between((20 * Math.log10(now) + 52) / 12)) : 0;
    if (out <= 0) continue;
    c.beginPath();
    c.arc(ring.x, ring.y, ring.r * out, from * TAU, (from + 0.5) * TAU);
    c.closePath();
    c.fillStyle = sheer(hex, mix(0.5, 0.26, open));
    c.fill();
  }
  const alpha = between((open - 0.35) / 0.5);
  if (alpha > 0) {
    pen.circle(ring, ring.r * faderOut(1), sheer(hex, 0.26 * alpha), 1);
    const moved = by("level") !== undefined || by("side") !== undefined;
    if (turned !== side) {
      pen.line(
        on(ring, sideTurn(side), FADER[0]),
        on(ring, sideTurn(side), faderOut(level)),
        sheer(hex, 0.3 * alpha),
        1.2,
      );
    }
    fader(face, sideTurn(turned), nowAt, hex, alpha, moved);
    sends.forEach(({ to, level }, i) => {
      const other = get(song, to, "strip"), tint = colour(song, other), turn = sendTurn(i, sends.length);
      const lift = by({ sends: to });
      fader(face, turn, faded(level, lift ?? 0), tint, alpha, lift !== undefined);
      pen.knob(ring, turn, faderOut(level), other.name, tint, alpha);
    });
    pen.knob(ring, sideTurn(side), faderOut(level), "Level", hex, alpha);
  } else if (back) {
    // From far off, a return looks like what it does.
    if (back.kind === "room") reflections(face, back);
    if (back.kind === "echo") repeats(face, back);
  } else {
    pen.disc(on(ring, sideTurn(turned), faderOut(nowAt)), between(ring.r * 0.09, 1.2, 3), sheer(hex, 0.9));
  }
  const where = Math.abs(side) < 0.01
    ? ""
    : ` · ${Math.round(Math.abs(side) * 100)}% ${side < 0 ? "left" : "right"}`;
  pen.hub(ring, hex, open, name, decibels(level) + where);
}

/** Once round a room's ring, in seconds. */
const ROOM_TURN = 8.4;
export const roomTurn = (seconds: number) => seconds / ROOM_TURN;
export const roomFor = (turn: number) => turn * ROOM_TURN;

/** Everything a room gives back, thinning and fading until it's gone. */
function reflections({ pen, ring, hex, open }: Face, { seconds }: Room): void {
  const end = roomTurn(seconds), count = Math.round(mix(28, 90, open));
  for (let i = 0; i < count; i++) {
    // Reflections come thick and fast, a little unevenly, as they do.
    const t = (i + 0.5 * Math.sin(i * 12.9)) / count, fall = 1 - t;
    if (t < 0) continue;
    const high = mix(FADER[0], FADER[1], fall * (0.78 + 0.22 * Math.sin(i * 78.2)));
    pen.line(
      on(ring, t * end, FADER[0]),
      on(ring, t * end, high),
      sheer(hex, mix(0.2, 0.9, fall)),
      mix(1, 1.7, open),
    );
  }
}
export function room(face: Face, thing: Room): void {
  const { pen, ring, hex, open } = face, { name, seconds } = thing;
  reflections(face, thing);
  const alpha = between((open - 0.4) / 0.6);
  if (alpha > 0) pen.knob(ring, roomTurn(seconds), FADER[0], "Gone", hex, alpha);
  pen.hub(ring, hex, open, name, `${seconds.toFixed(1)} s`);
}

/** Once round an echo's ring is a bar. */
export const ECHO_TURN = 16;
export const againOut = (again: number) => mix(FADER[0], FADER[1], again);
export const againAt = (out: number) => between((out - FADER[0]) / (FADER[1] - FADER[0]));

/** Each time it comes back, for as long as you'd hear it. */
function repeats({ pen, ring, hex, open }: Face, { steps, again }: Echo): void {
  pen.line(on(ring, 0, FADER[0]), on(ring, 0, FADER[1]), sheer(INK, 0.7), mix(1.2, 2, open));
  for (let i = 1; i * steps < ECHO_TURN; i++) {
    const turn = i * steps / ECHO_TURN, height = again ** i;
    if (height < 0.02) break;
    pen.line(
      on(ring, turn, FADER[0]),
      on(ring, turn, againOut(height)),
      sheer(hex, mix(0.35, 0.95, height)),
      mix(2, 3.4, open),
    );
    if (open > 0.4) pen.disc(on(ring, turn, againOut(height)), 3.4, sheer(hex, (open - 0.4) / 0.6));
  }
}
export function echo(face: Face, thing: Echo): void {
  const { pen, ring, hex, open } = face, { name, steps, again } = thing;
  repeats(face, thing);
  const alpha = between((open - 0.4) / 0.6);
  if (alpha > 0) pen.knob(ring, steps / ECHO_TURN, againOut(again), "Again", hex, alpha);
  pen.hub(ring, hex, open, name, `every ${steps} ${steps === 1 ? "step" : "steps"}`);
}

/** The edge of everything: how loud all of it was, the last time the song came by. */
export function main(
  pen: Pen,
  middle: Point,
  out: number,
  heard: Float32Array,
  now: { readonly turn: number; readonly loud: number } | null,
  light: number,
): void {
  const { c } = pen, hex = "#f3e7c9", ring = { ...middle, r: out }, deep = between(out * 0.05, 8, 26);
  pen.circle(middle, out, sheer(hex, 0.3 * light), 1.2);
  const high = (loud: number) => loud > 0 ? between((20 * Math.log10(loud) + 40) / 40) : 0;
  c.beginPath();
  for (let i = 0; i <= heard.length; i++) {
    const p = on(ring, i / heard.length, 1 + high(heard[i % heard.length]!) * deep / out);
    c.lineTo(p.x, p.y);
  }
  for (let i = heard.length; i >= 0; i--) {
    const p = on(ring, i / heard.length, 1);
    c.lineTo(p.x, p.y);
  }
  c.fillStyle = sheer(hex, 0.3 * light);
  c.fill();
  if (!now) return;
  const at = on(ring, now.turn, 1), tip = on(ring, now.turn, 1 + high(now.loud) * deep / out);
  pen.line(at, tip, sheer(hex, 0.95 * light), 2.4);
  pen.glow(at, 10 + 14 * high(now.loud), hex, 0.7 * light);
}
