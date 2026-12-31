// Draws the sky. A ring is the same drawing at every size: coming closer only
// makes room for the detail.
import {
  type Chords,
  find,
  type Follow,
  get,
  type Id,
  isMaterial,
  type Material,
  partOn,
  type Piece,
  type Section,
  type Song,
  type Sound,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  type Thing,
  type Wire,
  wires,
} from "../song/model.ts";
import { chordName, chordNumeral, chordTones, noteName } from "../song/pitch.ts";
import { chordSteps, cycle, partStrikes, spots, type Strike, strikes } from "../song/play.ts";
import { handles } from "../song/sounds.ts";
import { DIAL_TURN, dialSize, handled, headOf, knobOf, rowOf, type Written } from "./chosen.ts";
import type { Layout, Shown } from "./layout.ts";
import { colour, type Look, type Moment } from "./look.ts";
import type { Line } from "./orbits.ts";
import { across, along, blend, round } from "./paths.ts";
import { CORE, neighbours } from "./seats.ts";
import {
  apart,
  band,
  between,
  brightOut,
  detail,
  ease,
  heightAt,
  HUB,
  lifeOf,
  lifeTurn,
  loudOut,
  mix,
  on,
  outOf,
  outOfPiece,
  type Point,
  radians,
  type Ring,
  type Span,
  spanOf,
  TAU,
} from "./ring.ts";

const DISPLAY = '"Optima", "Avenir Next", system-ui, sans-serif';
const PLAIN = '"Avenir Next", system-ui, sans-serif';
const LIVE = "#a5efb0";
const INK = "#eef1fb";

/** A colour with some of the sky showing through. */
function sheer(hex: string, alpha: number): string {
  return hex + Math.round(between(alpha) * 255).toString(16).padStart(2, "0");
}

/** Numbers around the rim wait until the name under it has moved to the middle. */
const numbers = (open: number) => between((open - 0.6) / 0.4) * 0.66;

/** How heavy a part's line is where it only passes a section, and where it plays. */
const PASSING = 0.7, PLAYING = 1.9;

interface Mark {
  readonly chosen: boolean;
  /** It shows its handles. */
  readonly dial: boolean;
  readonly leaving: boolean;
  readonly loudness: boolean;
}
const plain: Mark = { chosen: false, dial: false, leaving: false, loudness: false };

interface Frame {
  readonly song: Song;
  readonly look: Look;
  readonly moment: Moment;
  readonly layout: Layout;
}

export class Painter {
  readonly #c: CanvasRenderingContext2D;
  #width = 0;
  #height = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.#c = canvas.getContext("2d")!;
  }

  resize(width: number, height: number, density: number): void {
    this.#width = width;
    this.#height = height;
    const { canvas } = this.#c;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    this.#c.setTransform(density, 0, 0, density, 0, 0);
    this.#c.lineCap = "round";
    this.#c.lineJoin = "round";
  }

  draw(frame: Frame): void {
    const { song, look, layout } = frame;
    this.#c.clearRect(0, 0, this.#width, this.#height);
    const lines = wires(song);
    // A crowded sky softens its wires a little, so the ones you point at or hear stand out.
    const rest = Math.max(0.52, Math.min(0.66, 20 / lines.length)) * (look.hover && !look.near ? 0.8 : 1);
    this.#orbits(frame);
    for (const wire of lines) this.#wire(frame, wire, rest);
    for (const line of layout.orbits?.of.lines ?? []) this.#partLine(frame, line, rest);
    for (const id of neighbours(song, CORE)) this.#visitWire(frame, id, rest);
    this.#weave();
    const last = look.carried?.id ?? look.near;
    const light = (thing: Thing) => layout.ring(thing.id)?.light ?? 0;
    // What's faint goes behind what's gathered around the ring you're at.
    for (const thing of song.things.toSorted((a, b) => light(a) - light(b))) {
      if (thing.id !== last) this.#thing(frame, thing);
    }
    this.#names(frame);
    const top = last && find(song, last);
    if (top) {
      const trying = look.offer?.choices[look.offer.aim ?? -1];
      const item = trying?.shows === last ? trying.item : undefined;
      this.#thing(item === undefined ? frame : { ...frame, look: { ...look, item } }, top);
    }
    this.#offered(frame);
    const core = layout.ring(CORE);
    if (core) {
      this.#c.save();
      this.#c.globalAlpha = core.light;
      this.#core(frame, core);
      this.#c.restore();
    }
    if (look.join) this.#joining(frame);
  }

  // ---- Marks ------------------------------------------------------------

  #disc(at: Point, r: number, fill: string | CanvasGradient) {
    const c = this.#c;
    c.beginPath();
    c.arc(at.x, at.y, Math.max(0, r), 0, TAU);
    c.fillStyle = fill;
    c.fill();
  }
  #circle(at: Point, r: number, stroke: string, width = 1) {
    const c = this.#c;
    c.beginPath();
    c.arc(at.x, at.y, Math.max(0, r), 0, TAU);
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
  #arc(ring: Ring, from: number, to: number, out: number, stroke: string, width: number) {
    const c = this.#c;
    c.beginPath();
    c.arc(ring.x, ring.y, Math.max(0, out * ring.r), radians(from), radians(to));
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
  #line(a: Point, b: Point, stroke: string, width = 1) {
    const c = this.#c;
    c.beginPath();
    c.moveTo(a.x, a.y);
    c.lineTo(b.x, b.y);
    c.strokeStyle = stroke;
    c.lineWidth = width;
    c.stroke();
  }
  #wedge(ring: Ring, from: number, to: number, inner: number, outer: number, fill: string) {
    const c = this.#c;
    c.beginPath();
    c.arc(ring.x, ring.y, outer * ring.r, radians(from), radians(to));
    c.arc(ring.x, ring.y, inner * ring.r, radians(to), radians(from), true);
    c.closePath();
    c.fillStyle = fill;
    c.fill();
  }
  #glow(at: Point, r: number, hex: string, alpha: number) {
    const fill = this.#c.createRadialGradient(at.x, at.y, 0, at.x, at.y, r);
    fill.addColorStop(0, sheer(hex, alpha));
    fill.addColorStop(0.4, sheer(hex, alpha * 0.36));
    fill.addColorStop(1, sheer(hex, 0));
    this.#disc(at, r, fill);
  }
  #text(text: string, at: Point, fill: string, size: number, weight = 500, face = PLAIN, most?: number) {
    const c = this.#c;
    c.font = `${weight} ${size}px ${face}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = fill;
    let shown = text;
    if (most && c.measureText(text).width > most) {
      while (shown.length > 1 && c.measureText(`${shown}…`).width > most) shown = shown.slice(0, -1);
      shown = `${shown.trimEnd()}…`;
    }
    c.fillText(shown, at.x, at.y);
  }

  /** Words that follow the rim, turned so they never read upside down. */
  #around(text: string, ring: Ring, turn: number, most: number, fill: string) {
    const c = this.#c;
    c.font = `500 14px ${DISPLAY}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.fillStyle = fill;
    const under = turn > 0.25 && turn < 0.75;
    const out = ring.r + 15, letters = [...text];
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

  /** Small words lying on a wire, with a little night around them so they stay readable. */
  #label(text: string, at: Point, light: number, size = 11) {
    const c = this.#c;
    c.save();
    c.globalAlpha = light;
    c.font = `500 ${size}px ${PLAIN}`;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.strokeStyle = "#10162bee";
    c.lineWidth = 6;
    c.strokeText(text, at.x, at.y);
    c.fillStyle = "#cfd6ee";
    c.fillText(text, at.x, at.y);
    c.restore();
  }

  // ---- Wires ------------------------------------------------------------

  #wire(frame: Frame, wire: Wire, rest: number) {
    const { song, look, layout, moment } = frame;
    const from = layout.ring(wire.from), to = layout.ring(wire.to);
    if (!from || !to) return;
    const source = find(song, wire.from)!;
    const head = moment.heads.get(wire.from);
    const sounding = moment.playing && head !== undefined &&
      (moment.heads.has(wire.to) || wire.verb === "plays");
    const pointed = look.hover === wire.from || look.hover === wire.to;
    const mine = Math.max(layout.gathering(wire.from), layout.gathering(wire.to));
    const quiet = mix(sounding ? 0.85 : rest, 0.4, layout.gathered);
    const light = Math.min(from.light, to.light) * (pointed ? 1 : mix(quiet, 1, mine));
    const path = this.#path(frame, from, to, [wire.from, wire.to]);
    // In the sky, a part's line is thin until it's playing.
    const thin = wire.verb === "in" ? mix(PASSING, 1, mine) : 1;
    this.#thread(path, colour(song, source), light, pointed ? 1 : mine, thin);
    if (sounding && isMaterial(source)) this.#sparks(frame, path, source, head, light);
    const verb = { tune: "the tune", chords: "the chords", plays: "heard as", in: "" }[wire.verb];
    if (verb && mine > 0.6) {
      this.#label(verb, along(path, 0.5), (mine - 0.6) / 0.4 * Math.min(from.light, to.light));
    }
  }

  /** The core's wires stay in the sky. They'd only cross what you're working on from its corner. */
  #visitWire(frame: Frame, id: Id, rest: number) {
    const { song, look, layout } = frame;
    const from = layout.ring(id), to = layout.ring(CORE), sky = layout.orbits;
    if (!from || !to || !sky || layout.docked === 1) return;
    const near = Math.max(layout.holding(CORE), layout.holding(id));
    const mine = look.hover === CORE || look.hover === id ? 1 : layout.gathering(CORE);
    const light = Math.min(from.light, to.light) * mix(rest * 0.75, 1, mine) * (1 - layout.docked);
    const total = song.visits.reduce((sum, visit) => sum + get(song, visit.section, "section").bars, 0);
    const out = sky.of.track(id, CORE) * sky.scale, straight = across(from, to);
    for (const { start, section } of spots(song)) {
      if (section.id !== id) continue;
      // Each time it's heard has its own place on the song's rim.
      const rim = { ...on(to, (start / STEPS_PER_BAR + section.bars / 2) / total, 1), r: 0 };
      const path = blend(round(from, rim, sky.middle, out, 20 * sky.scale), straight, ease(near));
      this.#thread(path, colour(song, section), light, mine);
    }
  }

  /** The way a wire goes from here: round the core in the sky, and straight across beside the ring you're at. */
  #path({ layout }: Frame, from: Ring, to: Ring, ends: readonly [Id, Id]): readonly Point[] {
    const sky = layout.orbits;
    const near = ease(Math.max(layout.holding(ends[0]), layout.holding(ends[1])));
    const straight = across(from, to);
    // From the very middle, every way out is straight.
    if (!sky || near === 1 || [from, to].some((ring) => apart(ring, sky.middle) < ring.r)) return straight;
    const out = sky.of.track(...ends) * sky.scale;
    const path = round(from, to, sky.middle, out, 20 * sky.scale, sky.of.turn(...ends));
    return blend(path, straight, near);
  }

  /** `near` is 1 for a wire to what you're at or pointing to. Wires alike are one stroke, so sharing a lane doesn't double them. */
  #thread(path: readonly Point[], hex: string, light: number, near: number, weight = 1) {
    const key = `${hex} ${light.toFixed(2)} ${near.toFixed(2)} ${weight.toFixed(2)}`;
    const alike = this.#threads.get(key);
    if (alike) alike.paths.push(path);
    else this.#threads.set(key, { hex, light, near, weight, paths: [path] });
  }
  readonly #threads = new Map<
    string,
    { hex: string; light: number; near: number; weight: number; paths: (readonly Point[])[] }
  >();

  #weave() {
    const c = this.#c;
    const threads = [...this.#threads.values()].sort((a, b) => a.near - b.near || a.weight - b.weight);
    for (const { hex, light, near, weight, paths } of threads) {
      c.beginPath();
      for (const path of paths) {
        path.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
      }
      c.strokeStyle = sheer(hex, light * mix(0.42, 0.72, near) * Math.min(1, weight));
      c.lineWidth = mix(1.1, 1.5, near) * weight;
      c.stroke();
      for (const path of paths) {
        this.#disc(path[0]!, mix(1.8, 2.6, near), sheer(hex, light));
        this.#disc(path.at(-1)!, mix(1.8, 2.6, near), sheer(hex, light));
      }
    }
    this.#threads.clear();
  }

  /** Each attack travels down the wire to whatever hears it. */
  #sparks(frame: Frame, path: readonly Point[], source: Material, head: number, light: number) {
    const { song } = frame;
    const turn = cycle(song, source);
    const flight = song.tempo * 4 / 60 * 0.42;
    for (const strike of strikes(song, source)) {
      const since = (head - strike.at + turn) % turn;
      if (since > flight) continue;
      const t = since / flight;
      this.#glow(along(path, ease(t)), 9, LIVE, light * (1 - t) * 0.9 * (0.4 + strike.force * 0.6));
    }
  }

  /** Faint circles where things go round. */
  #orbits({ layout }: Frame) {
    const sky = layout.orbits;
    if (!sky) return;
    const light = 0.07 * (1 - layout.gathered);
    for (const out of sky.of.orbits) {
      if (out) this.#circle(sky.middle, out * sky.scale, sheer("#cdd6f4", light));
    }
  }

  /** A part's line is heavy wherever it plays, so you can see it stop and come back. */
  #partLine({ song, look, layout }: Frame, { of: id, runs }: Line, rest: number) {
    const { middle, scale, of } = layout.orbits!, lit = look.hover === id ? 1 : 0;
    const hex = colour(song, find(song, id)!);
    for (const run of runs) {
      run.forEach((here, i) => {
        // A stretch of one section is only the way in to its stop.
        const next = run[i + 1] ?? (run.length === 1 ? here : null);
        if (!next) return;
        const from = layout.ring(here)!, to = layout.ring(next)!;
        const near = Math.max(...[id, here, next].map((each) => layout.holding(each)));
        const light = Math.min(from.light, to.light) * (1 - ease(near)) * (lit || rest);
        if (light < 0.01) return;
        const path = round(from, to, middle, of.track(id, here) * scale, 20 * scale, of.turn(here, next));
        this.#thread(next === here ? path.slice(0, 2) : path, hex, light, lit, PLAYING);
      });
    }
  }

  // ---- Things -----------------------------------------------------------

  #thing(frame: Frame, thing: Thing) {
    const ring = frame.layout.ring(thing.id);
    if (ring) this.#ring(frame, thing, ring);
  }

  /** `offered` is a ring you could have but don't yet. */
  #ring(frame: Frame, thing: Thing, ring: Shown, offered = false) {
    const { song, look, moment } = frame;
    const { r } = ring, over = r * 1.7 + 30;
    if (ring.x < -over || ring.x > this.#width + over || ring.y < -over || ring.y > this.#height + over) {
      return;
    }
    const c = this.#c;
    const open = detail(r);
    const hex = colour(song, thing);
    const head = moment.playing ? moment.heads.get(thing.id) : undefined;
    c.save();
    c.globalAlpha = ring.light;
    const lit = look.hover === thing.id || look.join?.onto === thing.id;
    this.#plate(ring, hex, open, lit, head !== undefined, offered);
    switch (thing.kind) {
      case "phrase":
      case "follow":
        this.#tune(frame, ring, thing, hex, open, head);
        break;
      case "chords":
        this.#chords(frame, ring, thing, hex, open, head);
        break;
      case "beat":
        this.#beat(frame, ring, thing.id, hex, open, head);
        break;
      case "section":
        this.#section(frame, ring, thing, open, head);
        break;
      case "sound":
        this.#sound(frame, ring, thing, hex, open);
        break;
    }
    const size = thing.kind === "sound" ? 11.5 : 13;
    if (open < 0.6 && !offered && (ring.r > 7 || look.hover === thing.id)) {
      this.#named.push({ thing, ring, size, light: ring.light * (1 - open / 0.6) });
    }
    c.restore();
  }

  /**
   * Rings you could have. Each is drawn from the song you'd get by keeping it,
   * and its edge is broken until you do.
   */
  #offered(frame: Frame) {
    const { look, layout, moment } = frame, { offer } = look, { choices } = layout;
    const near = look.near === null ? undefined : layout.ring(look.near);
    if (!offer || !near) return;
    const each = offer.choices.map((choice, i) => {
      const thing = find(choice.song, choice.shows)!;
      return { choice, thing, ring: choices[i]!, hex: colour(choice.song, thing), aimed: offer.aim === i };
    });
    for (const { ring, hex, aimed } of each) {
      if (apart(near, ring) > near.r + ring.r) {
        this.#thread(across(near, ring), hex, ring.light * (aimed ? 1 : 0.5), aimed ? 1 : 0);
      }
    }
    this.#weave();
    for (const { choice, thing, ring, hex, aimed } of each) {
      const { song, shows, item } = choice;
      // The one you're trying moves with what you hear.
      const heard = aimed ? moment : { ...moment, playing: false, heads: new Map() };
      const inside: Look = {
        ...look,
        near: shows,
        item: item ?? null,
        visit: null,
        hover: aimed ? shows : null,
      };
      this.#ring({ song, layout, moment: heard, look: inside }, thing, ring, true);
      if (thing.kind === "sound") this.#made(ring, thing.pieces[look.piece] ?? thing.pieces[0]!, hex);
    }
    this.#c.font = `500 13px ${PLAIN}`;
    const names = each.map(({ choice, ring }) => {
      const wide = this.#c.measureText(choice.label).width, far = Math.max(1, apart(near, ring));
      const x = ring.x + (ring.x - near.x) / far * (ring.r + 10 + wide / 2);
      return { x, y: ring.y + (ring.y - near.y) / far * (ring.r + 13), wide };
    });
    // Names go on the far side, clear of the next ring. In a narrow window they all go underneath instead.
    const beyond = names.every(({ x, wide }) => x - wide / 2 > 8 && x + wide / 2 < this.#width - 8);
    each.forEach(({ choice, ring, aimed }, i) => {
      const at = beyond ? names[i]! : { x: ring.x, y: ring.y + ring.r + 13 };
      this.#label(choice.label, at, ring.light * (aimed ? 1 : 0.86), 13);
    });
  }

  /** What a sound starts from, in the middle of a ring too small for its handles. */
  #made(ring: Shown, { patch }: Piece, hex: string) {
    const stage = patch.stages[handles(patch).wave];
    if (stage?.kind !== "wave") return;
    this.#c.save();
    this.#c.globalAlpha = ring.light;
    this.#waveform(ring, stage.wave, hex, ring.r * 0.62);
    this.#c.restore();
  }

  readonly #named: { thing: Thing; ring: Ring; size: number; light: number }[] = [];

  /**
   * Names go over everything they might touch. A section's sits towards the
   * song and everything else's away from it, and a name moves along that line
   * until it's clear of the ones before it.
   */
  #names({ song, look, layout }: Frame) {
    const c = this.#c, middle = layout.orbits!.middle, inward = song.visits.length > 0;
    const taken: { x: number; y: number; wide: number }[] = [];
    const core = layout.ring(CORE);
    if (core) taken.push({ x: core.x, y: core.y + core.r + 17, wide: 32 });
    // What you're pointing at always gets its name, and the others make way.
    const pointed = (each: { thing: Thing }) => Number(each.thing.id === look.hover);
    this.#named.sort((a, b) => pointed(b) - pointed(a));
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineWidth = 5;
    for (const { thing, ring, size, light } of this.#named) {
      c.font = `500 ${size}px ${DISPLAY}`;
      const wide = Math.min(150, c.measureText(thing.name).width), far = apart(ring, middle);
      const way = far < 1 ? 0 : (thing.kind === "section" && inward ? -1 : 1) / far;
      const x = (ring.x - middle.x) * way, y = way ? (ring.y - middle.y) * way : 1;
      const spot = (more: number) => ({
        x: ring.x + mix(x * (ring.r + 9 + more + wide / 2), 0, layout.gathered),
        y: ring.y + mix(y * (ring.r + 13 + more), ring.r + 15, layout.gathered),
        wide,
      });
      // How far a name is from touching anything else, or how much it overlaps when that's below zero.
      const room = (at: ReturnType<typeof spot>) => {
        const others = taken.map((each) =>
          Math.max(Math.abs(each.y - at.y) - 14, Math.abs(each.x - at.x) - (each.wide + at.wide) / 2 - 4)
        );
        if (!core) return Math.min(...others);
        const across = Math.max(0, Math.abs(core.x - at.x) - wide / 2);
        const down = Math.max(0, Math.abs(core.y - at.y) - 7);
        return Math.min(...others, Math.hypot(across, down) - core.r - 3);
      };
      // Never so far in that it comes out on the other side of the song.
      const own = (at: Point) =>
        (at.x - middle.x) * (ring.x - middle.x) + (at.y - middle.y) * (ring.y - middle.y) > 0;
      const spots = [0, 8, 16, 24, 32, 40, 48].map(spot).filter((each, i) => i === 0 || own(each));
      const at = spots.find((each) => room(each) > 0) ?? spots.reduce((a, b) => room(b) > room(a) ? b : a);
      const fits = thing.id === look.hover ? 1 : mix(between(1 + room(at) / 2), 1, layout.gathered);
      if (light * fits > 0.5) taken.push(at);
      c.globalAlpha = light * fits;
      c.strokeStyle = sheer("#10162b", 0.8);
      if (wide < 150) c.strokeText(thing.name, at.x, at.y);
      this.#text(thing.name, at, sheer(INK, 0.86), size, 500, DISPLAY, 150);
    }
    c.restore();
    this.#named.length = 0;
  }

  #plate(ring: Ring, hex: string, open: number, lit: boolean, live: boolean, broken = false) {
    this.#glow(ring, ring.r * mix(1.6, 1.22, open), hex, lit ? 0.4 : live ? 0.3 : 0.17);
    const fill = this.#c.createRadialGradient(ring.x, ring.y, ring.r * 0.2, ring.x, ring.y, ring.r);
    fill.addColorStop(0, sheer("#101526", mix(0.9, 0.82, open)));
    fill.addColorStop(1, sheer("#0b1020", mix(0.92, 0.66, open)));
    this.#disc(ring, ring.r, fill);
    if (broken) this.#c.setLineDash([ring.r * TAU / 60, ring.r * TAU / 36 - ring.r * TAU / 60]);
    this.#circle(ring, ring.r, sheer(hex, lit ? 1 : 0.7), lit ? 2 : 1.3);
    this.#c.setLineDash([]);
  }

  /** The name in the middle, once there's room for it. */
  #hub(ring: Ring, hex: string, open: number, name: string, detail: string) {
    if (open < 0.25) return;
    const alpha = between((open - 0.25) / 0.75);
    this.#disc(ring, ring.r * HUB, sheer("#080c18", 0.72 * alpha));
    this.#circle(ring, ring.r * HUB, sheer(hex, 0.35 * alpha), 1);
    const size = between(ring.r * 0.082, 14, 22);
    const most = ring.r * HUB * 1.72;
    this.#c.font = `500 ${size}px ${DISPLAY}`;
    const fit = Math.max(13, size * Math.min(1, most / this.#c.measureText(name).width));
    this.#text(name, { x: ring.x, y: ring.y - size * 0.36 }, sheer(INK, alpha), fit, 500, DISPLAY, most);
    this.#text(
      detail,
      { x: ring.x, y: ring.y + size * 0.78 },
      sheer(hex, 0.92 * alpha),
      11.5,
      500,
      PLAIN,
      most,
    );
  }

  #clock(ring: Ring, steps: number, hex: string, open: number, numbered = true) {
    if (open < 0.1) return;
    const every = steps > 64 ? STEPS_PER_BEAT : 1;
    for (let step = 0; step < steps; step += every) {
      const beat = step % STEPS_PER_BEAT === 0, bar = step % STEPS_PER_BAR === 0;
      const turn = step / steps;
      this.#line(
        on(ring, turn, HUB + 0.04),
        on(ring, turn, 0.985),
        sheer(hex, open * (bar ? 0.26 : beat ? 0.15 : 0.055)),
      );
      this.#line(
        on(ring, turn, 0.985),
        on(ring, turn, beat ? 1.03 : 1.012),
        sheer(hex, open * (beat ? 0.8 : 0.4)),
      );
      const few = steps <= 32 ? beat : bar;
      if (numbered && few && step) {
        const text = steps <= 32 ? String(step / STEPS_PER_BEAT + 1) : `Bar ${step / STEPS_PER_BAR + 1}`;
        this.#text(text, on(ring, turn, 1 + 19 / ring.r), sheer("#cbd3ee", numbers(open)), 11);
      }
    }
  }

  #hand(ring: Ring, turn: number, open: number) {
    this.#line(
      on(ring, turn, HUB * Math.min(1, open * 1.4)),
      on(ring, turn, 1),
      sheer(LIVE, 0.5),
      mix(1, 1.6, open),
    );
    this.#disc(on(ring, turn, 1), mix(2.4, 4.5, open), LIVE);
  }

  /** The handle at the top. Turn it to make the round longer or shorter. */
  #handle({ look }: Frame, id: Id, ring: Ring, hex: string, open: number) {
    if (open < 0.5 || look.near !== id) return;
    const alpha = (open - 0.5) * 2;
    const at = on(ring, 0, 1);
    this.#disc(at, 8, sheer("#0b1020", alpha));
    this.#circle(at, 8, sheer(hex, alpha), 1.6);
    this.#line({ x: at.x - 3, y: at.y - 2.5 }, { x: at.x - 3, y: at.y + 2.5 }, sheer(hex, alpha), 1.4);
    this.#line({ x: at.x + 3, y: at.y - 2.5 }, { x: at.x + 3, y: at.y + 2.5 }, sheer(hex, alpha), 1.4);
  }

  #tune(frame: Frame, ring: Ring, thing: Material, hex: string, open: number, head?: number) {
    const { song, look } = frame;
    if (thing.kind !== "phrase" && thing.kind !== "follow") return;
    const steps = cycle(song, thing);
    const span = look.span?.id === thing.id ? look.span.span : spanOf(song, thing);
    this.#clock(ring, steps, hex, open);
    if (thing.kind === "follow") this.#harmony(song, ring, thing, span, open);
    else {
      for (let degree = span.low; degree <= span.high; degree++) {
        const home = ((degree % 7) + 7) % 7 === 0;
        const alpha = home ? mix(0.2, 0.34, open) : open * 0.07;
        if (alpha > 0.02) this.#circle(ring, outOf(span, degree) * ring.r, sheer(hex, alpha));
      }
    }
    const notes = strikes(song, thing);
    this.#contour(ring, notes, steps, span, hex, open);
    this.#choosing(frame, ring, thing, steps, hex, open);
    const mark = this.#marks(frame, ring, thing, span, open);
    for (const strike of notes) {
      this.#note(
        mark(strike),
        ring,
        strike,
        steps,
        outOf(span, strike.degree),
        hex,
        open,
        head,
        () =>
          thing.kind === "follow"
            ? noteName(song, strike.degree)
            : String((((strike.degree % 7) + 7) % 7) + 1),
      );
    }
    this.#grips(song, ring, thing, span, notes, mark, hex);
    if (head !== undefined) this.#hand(ring, head / steps, open);
    if (thing.kind === "phrase") {
      this.#handle(frame, thing.id, ring, hex, open);
      const followed = song.things.some((each) => each.kind === "follow" && each.phrase === thing.id);
      const empty = !thing.notes.length;
      this.#hub(
        ring,
        hex,
        open,
        thing.name,
        empty ? "press to add a note" : followed ? `${steps} steps, as written` : `${steps} steps`,
      );
    } else {
      this.#hub(
        ring,
        hex,
        open,
        thing.name,
        thing.how === "move" ? "moves with the chords" : "bends to the chords",
      );
    }
  }

  /** Behind a tune that follows chords, each chord lights the notes it holds. */
  #harmony(song: Song, ring: Ring, follow: Follow, span: Span, open: number) {
    const chords = get(song, follow.chords, "chords");
    const hex = colour(song, chords);
    const total = cycle(song, follow), round = chordSteps(chords);
    for (let start = 0; start < total; start += round) {
      let at = start;
      for (const chord of chords.chords) {
        const from = at / total, to = (at + chord.steps) / total;
        const gap = Math.min(0.004, (to - from) / 6);
        const tones = new Set(chordTones(chord).map((tone) => ((tone % 7) + 7) % 7));
        for (let degree = span.low; degree <= span.high; degree++) {
          if (!tones.has(((degree % 7) + 7) % 7)) continue;
          this.#arc(
            ring,
            from + gap,
            to - gap,
            outOf(span, degree),
            sheer(hex, mix(0.16, 0.24, open)),
            mix(1, 5, open),
          );
        }
        if (open > 0.4) {
          const middle = on(ring, (from + to) / 2, 1 - 13 / ring.r);
          this.#text(chordName(song, chord), middle, sheer(hex, open), 12.5, 600);
        }
        at += chord.steps;
      }
    }
  }

  #contour(ring: Ring, notes: readonly Strike[], steps: number, span: Span, hex: string, open: number) {
    if (notes.length < 2) return;
    const c = this.#c;
    c.beginPath();
    for (const strike of notes) {
      const p = on(ring, strike.at / steps, outOf(span, strike.degree));
      c.lineTo(p.x, p.y);
    }
    c.closePath();
    c.strokeStyle = sheer(hex, mix(0.4, 0.13, open));
    c.lineWidth = 1;
    c.stroke();
  }

  /** What's chosen or held in this ring, for drawing each note or hit. */
  #marks(
    { song, look }: Frame,
    ring: Ring,
    thing: Written,
    span: Span,
    open: number,
  ): (strike: Strike) => Mark {
    if (look.near !== thing.id || open <= 0.5) return () => plain;
    const chosen = new Set(look.chosen.notes), held = new Set(look.held?.notes);
    const turns = new Set(handled(ring, song, thing, span, look.chosen));
    return (strike) => ({
      chosen: chosen.has(strike.note) || held.has(strike.note),
      dial: turns.has(strike) && look.held?.doing !== "moving" && look.held?.doing !== "leaving",
      leaving: look.held?.doing === "leaving" && held.has(strike.note),
      loudness: look.held?.doing === "loudness" && held.has(strike.note),
    });
  }

  /** The stretch of rim you've chosen or could, and the area you're sweeping. */
  #choosing({ look }: Frame, ring: Ring, thing: Written, steps: number, hex: string, open: number) {
    if (look.near !== thing.id || open <= 0.5) return;
    const { chosen: { slice }, sweep, rim } = look, wide = 0.045 * ring.r;
    if (rim !== null) this.#arc(ring, rim - 0.012, rim + 0.012, 0.978, sheer(INK, 0.5), wide * 0.5);
    if (slice) {
      const from = slice.from / steps, to = (slice.from + slice.long) / steps;
      this.#wedge(ring, from, to, HUB, 0.955, sheer(hex, 0.09));
      this.#arc(ring, from, to, 0.978, sheer(hex, 0.5), wide * 0.7);
      for (const edge of [from, to]) this.#bar(ring, edge, 0.978);
    }
    if (sweep) this.#wedge(ring, sweep.from, sweep.to, sweep.inner, sweep.outer, sheer(INK, 0.13));
  }

  /** The handles of whatever's chosen, over everything else in the ring. */
  #grips(
    song: Song,
    ring: Ring,
    thing: Written,
    span: Span,
    all: readonly Strike[],
    mark: (strike: Strike) => Mark,
    hex: string,
  ) {
    for (const strike of all) {
      const { dial, loudness } = mark(strike);
      if (!dial) continue;
      const at = headOf(ring, song, thing, span, strike);
      this.#dial(ring, at, strike.force, hex);
      if (loudness) this.#loudness(ring, at, strike.force);
      if (thing.kind === "beat") continue;
      this.#bar(ring, (strike.at + strike.length) / cycle(song, thing), rowOf(song, thing, span, strike));
    }
  }

  /** The ring round a chosen note that turns to make it louder. */
  #dial(ring: Ring, at: Point, force: number, hex: string) {
    const dial = { ...at, r: dialSize(ring) }, low = -DIAL_TURN / 2, now = (force - 0.5) * DIAL_TURN;
    this.#arc(dial, low, DIAL_TURN / 2, 1, sheer("#0b1020", 0.7), 6);
    this.#arc(dial, low, DIAL_TURN / 2, 1, sheer(INK, 0.24), 2);
    this.#arc(dial, low, now, 1, sheer(INK, 0.95), 2.4);
    this.#bead(knobOf(ring, at, force), hex);
  }
  /** Across the end of a chosen note or stretch, for making it longer. */
  #bar(ring: Ring, turn: number, out: number) {
    const half = 8 / ring.r, from = on(ring, turn, out - half), to = on(ring, turn, out + half);
    this.#line(from, to, "#0b1020", 7);
    this.#line(from, to, INK, 3);
  }
  #bead(at: Point, hex: string) {
    this.#disc(at, 5, "#0b1020");
    this.#circle(at, 5, INK, 1.6);
    this.#disc(at, 2, hex);
  }

  #note(
    mark: Mark,
    ring: Ring,
    strike: Strike,
    steps: number,
    out: number,
    hex: string,
    open: number,
    head: number | undefined,
    name: () => string,
  ) {
    const since = head === undefined ? Infinity : (head - strike.at + steps) % steps;
    const sounding = since < strike.length;
    const from = strike.at / steps, to = (strike.at + Math.min(strike.length, steps)) / steps;
    const alpha = mark.leaving ? 0.25 : 1;
    const shade = sounding ? LIVE : hex;
    // A crowded ring gives each note less room, until you come closer.
    const room = Math.max(3.5, 1.8 * TAU * out * ring.r / steps);
    const size = mix(Math.max(1.6, ring.r * 0.045), Math.min(room, between(ring.r * 0.033, 6, 11)), open) *
      (0.72 + 0.4 * strike.force);
    const at = on(ring, from, out);
    if (to > from + 0.002) {
      this.#arc(
        ring,
        from,
        to - Math.min(0.004, (to - from) / 5),
        out,
        sheer(shade, alpha * mix(0.62, 0.55, open)),
        mix(1.4, size * 0.62, open),
      );
    }
    const flare = sounding ? 1 - 0.6 * between(since / strike.length) : 0;
    if (open > 0.2 || sounding) {
      this.#glow(at, size * mix(2.4, 3.4, flare), shade, alpha * mix(0.3, 0.85, flare));
    }
    this.#disc(at, size * (1 + flare * 0.25), sheer(shade, alpha));
    if (mark.chosen && !mark.dial) this.#circle(at, size + 4, sheer(INK, alpha * 0.9), 1.4);
    if (open > 0.55 && steps <= 96 && !(mark.dial && mark.loudness)) {
      this.#text(
        name(),
        on(ring, from, out + (mark.dial ? dialSize(ring) + 11 : size + 11) / ring.r),
        sheer(INK, alpha * (open - 0.55) * 1.9),
        11,
        600,
      );
    }
  }

  #loudness(ring: Ring, at: Point, force: number) {
    this.#text(`${Math.round(force * 100)}`, { x: at.x, y: at.y - dialSize(ring) - 12 }, INK, 12.5, 600);
  }

  #chords(frame: Frame, ring: Ring, thing: Chords, hex: string, open: number, head?: number) {
    const { song, look } = frame;
    const steps = chordSteps(thing);
    const span = spanOf(song, thing);
    this.#clock(ring, steps, hex, open, false);
    // Too small to read, the chosen chord is all that matters.
    const others = look.near === thing.id && look.item !== null ? mix(0.3, 1, open) : 1;
    let at = 0;
    thing.chords.forEach((chord, index) => {
      const from = at / steps, to = (at + chord.steps) / steps;
      at += chord.steps;
      const live = head !== undefined && head / steps >= from && head / steps < to;
      const chosen = look.near === thing.id && look.item === index;
      const shade = live ? LIVE : hex;
      if (chosen || live) this.#wedge(ring, from, to, HUB, 0.985, sheer(shade, chosen ? 0.17 : 0.1));
      const gap = Math.min(mix(0.012, 0.006, open), (to - from) / 5);
      for (const tone of chordTones(chord)) {
        const root = (((tone - chord.root) % 7) + 7) % 7 === 0;
        this.#arc(
          ring,
          from + gap,
          to - gap,
          outOf(span, tone),
          sheer(shade, (root ? 0.98 : 0.56) * (chosen ? 1 : others)),
          mix(chosen && root ? 3.4 : 1.8, root ? 8 : 5, open),
        );
      }
      if (open > 0.4) {
        this.#line(on(ring, to, HUB + 0.02), on(ring, to, 1), sheer(hex, open * 0.5), 1.2);
        if (index < thing.chords.length - 1) this.#grip(on(ring, to, 1), hex, open);
        const middle = (from + to) / 2;
        this.#text(chordName(song, chord), on(ring, middle, 1 - 17 / ring.r), sheer(INK, open), 15, 600);
        if (thing.chords.length <= 12) {
          this.#text(
            chordNumeral(song, chord),
            on(ring, middle, HUB + 0.055),
            sheer(hex, open * 0.85),
            11.5,
            600,
          );
        }
      }
    });
    if (head !== undefined) this.#hand(ring, head / steps, open);
    this.#handle(frame, thing.id, ring, hex, open);
    this.#hub(
      ring,
      hex,
      open,
      thing.name,
      `${steps / STEPS_PER_BAR} ${steps === STEPS_PER_BAR ? "bar" : "bars"}`,
    );
  }

  #grip(at: Point, hex: string, alpha: number) {
    this.#disc(at, 5, sheer("#0b1020", alpha));
    this.#circle(at, 5, sheer(hex, alpha), 1.5);
  }

  #beat(frame: Frame, ring: Ring, id: Id, hex: string, open: number, head?: number) {
    const { song } = frame;
    const thing = get(song, id, "beat");
    const { pieces } = get(song, thing.sound, "sound");
    this.#clock(ring, thing.steps, hex, open);
    pieces.forEach((piece, index) => {
      const out = outOfPiece(pieces.length, index);
      this.#circle(ring, out * ring.r, sheer(hex, mix(0.18, 0.2, open)));
      if (open > 0.4) {
        for (let step = 0; step < thing.steps; step++) {
          this.#disc(
            on(ring, step / thing.steps, out),
            step % STEPS_PER_BEAT ? 1.6 : 2.4,
            sheer(hex, open * 0.42),
          );
        }
        this.#text(piece.name, on(ring, 0.5 / thing.steps, out), sheer("#dfe4f6", open * 0.62), 10.5, 600);
      }
    });
    this.#choosing(frame, ring, thing, thing.steps, hex, open);
    const span = spanOf(song, thing), hits = strikes(song, thing);
    const mark = this.#marks(frame, ring, thing, span, open);
    for (const hit of hits) {
      const at = on(ring, hit.at / thing.steps, outOfPiece(pieces.length, hit.piece));
      const since = head === undefined ? Infinity : (head - hit.at + thing.steps) % thing.steps;
      const flare = since < 1.6 ? 1 - since / 1.6 : 0;
      const { chosen, dial, leaving } = mark(hit), alpha = leaving ? 0.25 : 1;
      const size = mix(ring.r * 0.055, between(ring.r * 0.04, 6, 13), open) * (0.6 + 0.55 * hit.force);
      if (open > 0.2 || flare) {
        this.#glow(at, size * (2.6 + flare), flare ? LIVE : hex, alpha * (0.3 + flare * 0.5));
      }
      this.#disc(at, size * (1 + flare * 0.3), sheer(flare ? LIVE : hex, alpha));
      if (chosen && !dial) this.#circle(at, size + 4, sheer(INK, alpha * 0.9), 1.4);
    }
    this.#grips(song, ring, thing, span, hits, mark, hex);
    if (head !== undefined) this.#hand(ring, head / thing.steps, open);
    this.#handle(frame, thing.id, ring, hex, open);
    this.#hub(ring, hex, open, thing.name, thing.hits.length ? `${thing.steps} steps` : "press to add a hit");
  }

  #section(frame: Frame, ring: Ring, thing: Section, open: number, head?: number) {
    const { song, look, moment } = frame;
    const steps = thing.bars * STEPS_PER_BAR;
    const hex = colour(song, thing);
    if (open > 0.1) {
      for (let bar = 0; bar < thing.bars; bar++) {
        const turn = bar / thing.bars;
        this.#line(on(ring, turn, HUB + 0.03), on(ring, turn, 1.025), sheer(hex, open * 0.36));
        if (bar) {
          this.#text(`Bar ${bar + 1}`, on(ring, turn, 1 + 24 / ring.r), sheer("#cbd3ee", numbers(open)), 11);
        }
      }
    }
    const visit = look.near === thing.id && look.visit !== null ? song.visits[look.visit] : undefined;
    const now = moment.playing && moment.what === "song"
      ? song.visits[spots(song).findLast((spot) => spot.start <= moment.position)?.index ?? 0]
      : undefined;
    thing.parts.forEach((written, index) => {
      const part = partOn(written, visit ?? (head !== undefined ? now : undefined));
      const material = find(song, part.plays) as Material;
      const shade = colour(song, material);
      const { inner, outer } = band(thing.parts.length, index);
      const chosen = open > 0.5 && look.near === thing.id && look.item === index;
      const dim = part.silent ? 0.2 : 1;
      const changed = visit?.changes[part.id] !== undefined;
      if (open > 0.3) {
        this.#wedge(
          ring,
          0,
          0.99999,
          inner,
          outer,
          sheer(shade, open * (chosen ? 0.2 : look.hover === part.plays ? 0.14 : 0.055)),
        );
        if (chosen) this.#circle(ring, outer * ring.r, sheer(shade, 0.8), 1.2);
        if (changed) this.#circle(ring, inner * ring.r, "#ffd27f", 1.6);
      }
      const notes = partStrikes(song, thing, part);
      const pitches = notes.map((strike) => strike.pitch + strike.piece * 3);
      const low = Math.min(...pitches), high = Math.max(low + 4, ...pitches);
      for (const strike of notes) {
        const height = (strike.pitch + strike.piece * 3 - low) / (high - low);
        const out = mix(inner + 0.012, outer - 0.012, height);
        const live = head !== undefined && !part.silent && head >= strike.at &&
          head < strike.at + strike.length;
        const from = strike.at / steps;
        const to = Math.min(1, (strike.at + Math.max(0.55, strike.length * 0.9)) / steps);
        this.#arc(
          ring,
          from,
          to,
          out,
          sheer(live ? LIVE : shade, dim * (live ? 1 : 0.86)),
          mix(1.2, 3, open),
        );
      }
      if (open > 0.6 && part.silent) {
        this.#text("silent here", on(ring, 0.5, (inner + outer) / 2), sheer("#dfe4f6", 0.7), 11, 600);
      }
    });
    if (head !== undefined) this.#hand(ring, head / steps, open);
    this.#handle(frame, thing.id, ring, hex, open);
    this.#hub(
      ring,
      hex,
      open,
      thing.name,
      thing.parts.length ? `${thing.bars} ${thing.bars === 1 ? "bar" : "bars"}` : "bring something in",
    );
  }

  #sound(frame: Frame, ring: Ring, thing: Sound, hex: string, open: number) {
    const { song, look, moment } = frame;
    const piece = thing.pieces[Math.min(look.near === thing.id ? look.piece : 0, thing.pieces.length - 1)]!;
    const at = handles(piece.patch);
    const envelope = piece.patch.stages[at.envelope], filter = piece.patch.stages[at.filter];
    if (envelope?.kind !== "envelope") return;
    const { top, held, off, end } = lifeOf(envelope);
    const c = this.#c;
    // Loudness fills out from the middle as the note goes round.
    c.beginPath();
    const slices = 120;
    for (let i = 0; i <= slices; i++) {
      const p = on(ring, end * i / slices, loudOut(heightAt(envelope, end * i / slices)));
      if (i) c.lineTo(p.x, p.y);
      else c.moveTo(p.x, p.y);
    }
    c.arc(ring.x, ring.y, loudOut(0) * ring.r, radians(end), radians(0), true);
    c.closePath();
    c.fillStyle = sheer(hex, mix(0.4, 0.24, open));
    c.fill();
    c.strokeStyle = sheer(hex, 0.95);
    c.lineWidth = mix(1.2, 2, open);
    c.stroke();
    if (open > 0.1) {
      for (const [turn, name] of [[top, "rise"], [held, "fall"], [off, "hold"], [end, "tail"]] as const) {
        if (name === "hold" && off === held) continue;
        this.#line(on(ring, turn, HUB + 0.02), on(ring, turn, 1), sheer(hex, open * 0.22));
      }
      this.#arc(ring, end + 0.01, 0.99, loudOut(0), sheer(hex, open * 0.2), 1);
    }
    if (filter?.kind === "filter" && open > 0.1) {
      const sweep = filter.sweep;
      const opener = sweep && piece.patch.stages[sweep.by];
      c.beginPath();
      for (let i = 0; i <= slices; i++) {
        const turn = end * i / slices;
        const lift = sweep && opener?.kind === "envelope"
          ? sweep.octaves * heightAt(opener, turn * lifeOf(opener).end / end)
          : 0;
        const p = on(ring, turn, brightOut(filter.cutoff * 2 ** lift));
        if (i) c.lineTo(p.x, p.y);
        else c.moveTo(p.x, p.y);
      }
      c.strokeStyle = sheer("#ffd8a3", open * 0.9);
      c.setLineDash([2, 6]);
      c.lineWidth = 2.2;
      c.stroke();
      c.setLineDash([]);
    }
    this.#ages(frame, ring, thing, envelope, open);
    if (open > 0.5) {
      const alpha = (open - 0.5) * 2;
      const mark = (turn: number, out: number, name: string, tint = hex) => {
        const p = on(ring, turn, out);
        this.#disc(p, 7.5, sheer("#0b1020", alpha));
        this.#circle(p, 7.5, sheer(tint, alpha), 2);
        this.#text(name, on(ring, turn, out + 23 / ring.r), sheer(INK, alpha * 0.86), 12, 600);
      };
      mark(top, loudOut(1), "Rise");
      mark(held, loudOut(envelope.hold), envelope.hold > 0.001 ? "Hold" : "Fall");
      mark(end, loudOut(0), "Tail");
      if (filter?.kind === "filter") mark(0, brightOut(filter.cutoff), "Bright", "#ffd8a3");
    }
    const wave = piece.patch.stages[at.wave];
    const detail = wave?.kind === "wave" ? wave.wave : "noise";
    const users = song.things.filter((each) =>
      isMaterial(each) && each.kind !== "follow" && each.sound === thing.id
    );
    this.#hub(ring, hex, open, thing.pieces.length > 1 ? piece.name : thing.name, detail);
    if (open > 0.6 && wave?.kind === "wave") {
      this.#waveform({ x: ring.x, y: ring.y + ring.r * HUB * 0.62 }, wave.wave, hex);
    }
    if (users.length > 1 && open > 0.6 && !moment.playing) {
      this.#text(`shared by ${users.length}`, on(ring, 0.5, HUB + 0.09), sheer(hex, 0.8), 11);
    }
  }

  #waveform(at: Point, wave: string, hex: string, width = 34) {
    const c = this.#c, height = width * 0.18;
    c.beginPath();
    for (let i = 0; i <= 48; i++) {
      const t = i / 24 % 1;
      const y = wave === "sine"
        ? Math.sin(t * TAU)
        : wave === "square"
        ? (t < 0.5 ? 1 : -1)
        : wave === "saw"
        ? 1 - 2 * t
        : 1 - 4 * Math.abs(((t + 0.75) % 1) - 0.5);
      c.lineTo(at.x + (i / 48 - 0.5) * width, at.y - y * height);
    }
    c.strokeStyle = sheer(hex, 0.8);
    c.lineWidth = 1.4;
    c.stroke();
  }

  /** Every note sounding through this now, each where it is in its life. */
  #ages(frame: Frame, ring: Ring, sound: Sound, _: unknown, open: number) {
    const { song, moment, look } = frame;
    if (!moment.playing) return;
    const perSecond = song.tempo * 4 / 60;
    for (const each of song.things) {
      if (each.kind !== "phrase" && each.kind !== "chords" && each.kind !== "beat") continue;
      if (each.sound !== sound.id) continue;
      const through = song.things.find((other) => other.kind === "follow" && other.phrase === each.id);
      const heard = through && moment.heads.has(through.id) ? through as Follow : each;
      const head = moment.heads.get(heard.id);
      if (head === undefined) continue;
      const turn = cycle(song, heard);
      for (const strike of strikes(song, heard)) {
        const piece = sound.pieces[strike.piece];
        const index = piece ? handles(piece.patch).envelope : -1;
        const envelope = piece?.patch.stages[index];
        if (envelope?.kind !== "envelope") continue;
        if (look.near === sound.id && strike.piece !== look.piece) continue;
        const age = ((head - strike.at + turn) % turn) / perSecond;
        const gate = piece!.patch.rings ? envelope.rise + envelope.fall : strike.length / perSecond;
        const over = piece!.patch.rings ? gate : gate + envelope.tail;
        if (age > over) continue;
        const where = lifeTurn(envelope, age, gate);
        const p = on(ring, where, loudOut(heightAt(envelope, where)));
        this.#glow(p, mix(6, 18, open), LIVE, 0.8);
        this.#disc(p, mix(1.8, 4.5, open), LIVE);
      }
    }
  }

  #core(frame: Frame, ring: Ring) {
    const { song, look, moment } = frame;
    const open = detail(ring.r);
    const total = song.visits.reduce((sum, visit) => sum + get(song, visit.section, "section").bars, 0);
    const lit = look.hover === CORE || look.join?.onto === CORE;
    this.#plate(ring, "#f3e7c9", open, lit, moment.playing && moment.what === "song");
    const all = spots(song);
    const here = moment.what === "song" ? all.findLast((spot) => spot.start <= moment.position) : undefined;
    for (const { index, start, section } of all) {
      const from = start / STEPS_PER_BAR / total, to = from + section.bars / total;
      const gap = all.length > 1 ? Math.min(mix(0.012, 0.005, open), (to - from) / 6) : 0;
      const hex = colour(song, section);
      const live = moment.playing && here?.index === index;
      const chosen = open > 0.5 && look.near === CORE && look.item === index;
      this.#wedge(
        ring,
        from + gap,
        to - gap,
        mix(0.6, 0.46, open),
        0.95,
        sheer(live ? LIVE : hex, chosen ? 0.34 : live ? 0.24 : mix(0.3, 0.15, open)),
      );
      if (open > 0.3) {
        const visit = song.visits[index]!;
        section.parts.forEach((written, i) => {
          const part = partOn(written, visit);
          const shade = colour(song, find(song, part.plays)!);
          const out = mix(0.91, 0.5, (i + 0.5) / section.parts.length);
          this.#arc(
            ring,
            from + gap * 2.4,
            to - gap * 2.4,
            out,
            sheer(shade, open * (part.silent ? 0.16 : 0.85)),
            part.silent ? 1 : 3.4,
          );
          if (visit.changes[part.id]) this.#disc(on(ring, from + gap * 3, out), 4, "#ffd27f");
        });
        this.#around(
          section.name,
          ring,
          (from + to) / 2,
          (to - from) * TAU * ring.r,
          sheer(INK, open * 0.92),
        );
      }
    }
    if (total && moment.what === "song") {
      const turn = moment.position / (total * STEPS_PER_BAR) % 1;
      if (moment.playing || moment.position > 0) this.#hand(ring, turn, open);
    }
    this.#hub(ring, "#f3e7c9", open, song.name, `${total} ${total === 1 ? "bar" : "bars"}`);
    if (open < 0.4) {
      this.#text(
        "Core",
        { x: ring.x, y: ring.y + ring.r + 14 },
        sheer(INK, 0.86 * (1 - open * 2.5)),
        13,
        500,
        DISPLAY,
      );
    }
  }

  #joining({ look, layout }: Frame) {
    const ring = layout.ring(look.join!.onto);
    if (!ring) return;
    this.#circle(ring, ring.r + 7, "#ffffffcc", 1.6);
    const at = { x: ring.x, y: ring.y - ring.r - 24 };
    const c = this.#c;
    c.font = `600 13px ${PLAIN}`;
    const width = c.measureText(look.join!.verb).width + 26;
    c.beginPath();
    c.roundRect(at.x - width / 2, at.y - 14, width, 28, 14);
    c.fillStyle = "#f4ead2";
    c.fill();
    this.#text(look.join!.verb, at, "#1b1a22", 13, 600);
  }
}

/** The night itself. Drawn once for each size of window. */
export function night(canvas: HTMLCanvasElement, width: number, height: number, density: number): void {
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  const c = canvas.getContext("2d")!;
  c.setTransform(density, 0, 0, density, 0, 0);
  const sky = c.createLinearGradient(0, 0, 0, height);
  sky.addColorStop(0, "#080c1a");
  sky.addColorStop(0.55, "#0e1730");
  sky.addColorStop(0.86, "#1d2442");
  sky.addColorStop(1, "#3a2c49");
  c.fillStyle = sky;
  c.fillRect(0, 0, width, height);
  const dawn = c.createRadialGradient(
    width * 0.62,
    height * 1.16,
    0,
    width * 0.62,
    height * 1.16,
    width * 0.75,
  );
  dawn.addColorStop(0, "#e79a7a55");
  dawn.addColorStop(0.45, "#a8637022");
  dawn.addColorStop(1, "#a8637000");
  c.fillStyle = dawn;
  c.fillRect(0, 0, width, height);
  let seed = 7;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < width * height / 900; i++) {
    const x = random() * width, y = random() * height, size = random() ** 6;
    const low = 1 - 0.75 * (y / height) ** 3;
    c.globalAlpha = (0.12 + 0.7 * random() ** 3) * low;
    c.fillStyle = ["#dfe8ff", "#ffe9d4", "#c9d6ff"][i % 3]!;
    c.beginPath();
    c.arc(x, y, 0.35 + size * 1.1, 0, TAU);
    c.fill();
  }
  c.globalAlpha = 1;
}
