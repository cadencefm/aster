// The marks every ring is drawn with.
import { between, HUB, mix, NAMED, on, outOfPiece, type Point, radians, type Ring, TAU } from "./ring.ts";

export const DISPLAY = '"Optima", "Avenir Next", system-ui, sans-serif';
export const PLAIN = '"Avenir Next", system-ui, sans-serif';
export const LIVE = "#a5efb0";
export const INK = "#eef1fb";

/** A colour with some of the sky showing through. */
export function sheer(hex: string, alpha: number): string {
  return hex + Math.round(between(alpha) * 255).toString(16).padStart(2, "0");
}

/** Where the name of something inside a ring goes. */
const past = (ring: Ring, turn: number, out: number): Point => on(ring, turn, out + 23 / ring.r);

export class Pen {
  readonly c: CanvasRenderingContext2D;

  constructor(c: CanvasRenderingContext2D) {
    this.c = c;
  }

  disc(at: Point, r: number, fill: string | CanvasGradient) {
    const c = this.c;
    c.beginPath();
    c.arc(at.x, at.y, Math.max(0, r), 0, TAU);
    c.fillStyle = fill;
    c.fill();
  }
  circle(at: Point, r: number, stroke: string, width = 1) {
    const c = this.c;
    c.beginPath();
    c.arc(at.x, at.y, Math.max(0, r), 0, TAU);
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
  arc(ring: Ring, from: number, to: number, out: number, stroke: string, width: number) {
    const c = this.c;
    c.beginPath();
    c.arc(ring.x, ring.y, Math.max(0, out * ring.r), radians(ring, from), radians(ring, to));
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
  /** Many arcs of one colour in one stroke. */
  arcs(
    ring: Ring,
    each: readonly { from: number; to: number; out: number }[],
    stroke: string,
    width: number,
  ) {
    if (!each.length) return;
    const c = this.c;
    c.beginPath();
    for (const { from, to, out } of each) {
      const start = on(ring, from, out);
      c.moveTo(start.x, start.y);
      c.arc(ring.x, ring.y, Math.max(0, out * ring.r), radians(ring, from), radians(ring, to));
    }
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
  line(a: Point, b: Point, stroke: string, width = 1) {
    const c = this.c;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
  wedge(ring: Ring, from: number, to: number, inner: number, outer: number, fill: string) {
    const c = this.c;
    c.beginPath();
    c.arc(ring.x, ring.y, outer * ring.r, radians(ring, from), radians(ring, to));
    c.arc(ring.x, ring.y, inner * ring.r, radians(ring, to), radians(ring, from), true);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  glow(at: Point, r: number, hex: string, alpha: number) {
    const fill = this.c.createRadialGradient(at.x, at.y, 0, at.x, at.y, r);
    fill.addColorStop(0, sheer(hex, alpha));
    fill.addColorStop(0.4, sheer(hex, alpha * 0.36));
    fill.addColorStop(1, sheer(hex, 0));
    this.disc(at, r, fill);
  }
  text(text: string, at: Point, fill: string, size: number, weight = 500, face = PLAIN, most?: number) {
    const c = this.c;
    c.font = `${weight} ${size}px ${face}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = fill;
    c.fillText(this.#short(text, most), at.x, at.y);
  }
  /** As much of some words as there's room for, in the size the pen is set to. */
  #short(text: string, most = Infinity): string {
    const c = this.c;
    if (c.measureText(text).width <= most) return text;
    let shown = text;
    while (shown.length > 1 && c.measureText(`${shown}…`).width > most) shown = shown.slice(0, -1);
    return `${shown.trimEnd()}…`;
  }

  /** Some words on one line, or on two if they're too wide for it in the size the pen is set to. */
  #lines(text: string, most: number): string[] {
    if (this.c.measureText(text).width <= most) return [text];
    const words = text.split(" ");
    const wide = (from: number, to?: number) => this.c.measureText(words.slice(from, to).join(" ")).width;
    // Break it where the wider of the two is narrowest.
    const ends = words.slice(1).map((_, i) => i + 1);
    const end = ends.reduce(
      (a, b) => Math.max(wide(0, b), wide(b)) < Math.max(wide(0, a), wide(a)) ? b : a,
      1,
    );
    return [words.slice(0, end), words.slice(end)].filter((each) => each.length).map((each) =>
      each.join(" ")
    );
  }

  /** What each circle in a ring is for, just before the top, once they're far enough apart to read. */
  rows(ring: Ring, names: readonly string[], fill: string) {
    const gap = names.length > 1 ? ring.r * (outOfPiece(names.length, 1) - outOfPiece(names.length, 0)) : 12;
    const size = Math.min(11.5, gap * 0.94), c = this.c;
    if (size < 7.5) return;
    c.font = `600 ${size}px ${PLAIN}`;
    c.textAlign = "right";
    c.textBaseline = "middle";
    c.fillStyle = fill;
    names.forEach((name, i) => {
      c.fillText(name, ring.x - 15, ring.y - outOfPiece(names.length, i) * ring.r);
    });
  }

  /** Words that follow the rim, turned so they never read upside down. */
  around(text: string, ring: Ring, turn: number, most: number, fill: string) {
    const c = this.c;
    c.font = `500 14px ${DISPLAY}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = fill;
    const under = turn > 0.25 && turn < 0.75;
    const out = ring.r + NAMED - 6, letters = [...text];
    const total = c.measureText(text).width;
    if (total > most) return;
    let along = -total / 2;
    for (const letter of letters) {
      const width = c.measureText(letter).width;
      const angle = turn * TAU + (under ? -1 : 1) * (along + width / 2) / out;
      c.save();
      c.translate(ring.x + Math.sin(angle) * out, ring.y - Math.cos(angle) * out);
      c.rotate(under ? angle + Math.PI : angle);
      c.fillText(letter, 0, 0);
      c.restore();
      along += width;
    }
  }

  /** How wide a label comes out. */
  wide(text: string, size = 11): number {
    const c = this.c;
    c.save();
    c.font = `500 ${size}px ${PLAIN}`;
    const { width } = c.measureText(text);
    c.restore();
    return width;
  }

  /** Small words lying on a wire, with a little night around them so they stay readable. */
  label(text: string, at: Point, light: number, size = 11, most?: number) {
    const c = this.c;
    c.save();
    c.globalAlpha = light;
    c.font = `500 ${size}px ${PLAIN}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.strokeStyle = "#10162bee";
    c.lineWidth = 6;
    const shown = this.#short(text, most);
    c.strokeText(shown, at.x, at.y);
    c.fillStyle = "#cfd6ee";
    c.fillText(shown, at.x, at.y);
    c.restore();
  }

  plate(ring: Ring, hex: string, open: number, lit: boolean, live: boolean, broken = false) {
    this.glow(ring, ring.r * mix(1.6, 1.22, open), hex, lit ? 0.4 : live ? 0.3 : 0.17);
    const fill = this.c.createRadialGradient(ring.x, ring.y, ring.r * 0.2, ring.x, ring.y, ring.r);
    fill.addColorStop(0, sheer("#101526", mix(0.9, 0.82, open)));
    fill.addColorStop(1, sheer("#0b1020", mix(0.92, 0.66, open)));
    this.disc(ring, ring.r, fill);
    if (broken) this.c.setLineDash([ring.r * TAU / 60, ring.r * TAU / 36 - ring.r * TAU / 60]);
    this.circle(ring, ring.r, sheer(hex, lit ? 1 : 0.7), lit ? 2 : 1.3);
    this.c.setLineDash([]);
  }

  /** Something to hold inside a ring, with its name just past it. */
  knob(ring: Ring, turn: number, out: number, name: string, hex: string, alpha: number) {
    const at = on(ring, turn, out);
    this.disc(at, 7.5, sheer("#0b1020", alpha));
    this.circle(at, 7.5, sheer(hex, alpha), 2);
    this.text(name, past(ring, turn, out), sheer(INK, alpha * 0.86), 12, 600);
  }

  /** Many of those. Each has its name for as long as that's clear of the ones before it. */
  knobs(ring: Ring, all: readonly { turn: number; out: number; name: string; hex: string }[], alpha: number) {
    const said: { at: Point; wide: number }[] = [];
    for (const { turn, out, name, hex } of all) {
      const at = past(ring, turn, out), wide = this.wide(name, 12);
      const clear = said.every((each) =>
        Math.abs(each.at.x - at.x) > (each.wide + wide) / 2 + 5 || Math.abs(each.at.y - at.y) > 13
      );
      if (clear) said.push({ at, wide });
      this.knob(ring, turn, out, clear ? name : "", hex, alpha);
    }
  }

  /** The grip on the rim. Turn it to make a ring longer or shorter. */
  grip(ring: Ring, hex: string, alpha: number) {
    const at = on(ring, 0, 1);
    this.disc(at, 8, sheer("#0b1020", alpha));
    this.circle(at, 8, sheer(hex, alpha), 1.6);
    for (const x of [at.x - 3, at.x + 3]) {
      this.line({ x, y: at.y - 2.5 }, { x, y: at.y + 2.5 }, sheer(hex, alpha), 1.4);
    }
  }

  /** The name in the middle, once there's room for it. Says how far down the words go. */
  hub(ring: Ring, hex: string, open: number, name: string, detail: string): number {
    if (open < 0.25) return ring.y;
    const alpha = between((open - 0.25) / 0.75);
    this.disc(ring, ring.r * HUB, sheer("#080c18", 0.72 * alpha));
    this.circle(ring, ring.r * HUB, sheer(hex, 0.35 * alpha), 1);
    const size = between(ring.r * 0.082, 14, 22);
    const most = ring.r * HUB * 1.72;
    this.c.font = `500 ${size}px ${DISPLAY}`;
    const fit = Math.max(13, size * Math.min(1, most / this.c.measureText(name).width));
    this.text(name, { x: ring.x, y: ring.y - size * 0.36 }, sheer(INK, alpha), fit, 500, DISPLAY, most);
    this.c.font = `500 11.5px ${PLAIN}`;
    const lines = this.#lines(detail, most), first = ring.y + size * 0.78;
    lines.forEach((line, i) => {
      const at = { x: ring.x, y: first + i * 13 };
      this.text(line, at, sheer(hex, 0.92 * alpha), 11.5, 500, PLAIN, most);
    });
    return first + (lines.length - 1) * 13 + 6;
  }

  hand(ring: Ring, turn: number, open: number) {
    this.line(
      on(ring, turn, HUB * Math.min(1, open * 1.4)),
      on(ring, turn, 1),
      sheer(LIVE, 0.5),
      mix(1, 1.6, open),
    );
    this.disc(on(ring, turn, 1), mix(2.4, 4.5, open), LIVE);
  }
}
