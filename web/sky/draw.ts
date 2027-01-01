// Draws the sky. A ring is the same drawing at every size: coming closer only
// makes room for the detail.
import type { Choice } from "../desk/option.ts";
import { upFrom } from "../song/decibels.ts";
import { faded } from "../song/fader.ts";
import {
  type Chords,
  CORE,
  find,
  type Follow,
  get,
  type Id,
  isEffect,
  isMaterial,
  isPlayed,
  joined,
  type Material,
  once,
  partOn,
  type Section,
  type Shape,
  type Song,
  soundOf,
  STEPS_PER_BAR,
  STEPS_PER_BEAT,
  stretchAt,
  type Thing,
  type Where,
  type Wire,
  wires,
} from "../song/model.ts";
import { chordName, chordNumeral, chordTones, noteName } from "../song/pitch.ts";
import { chordSteps, cycle, partStrikes, passages, type Strike, strikes } from "../song/strikes.ts";
import { alongOne, onSound } from "../song/effects.ts";
import { strips } from "../song/mixing.ts";
import { hopOf, LANDED, type Trigger } from "../song/triggers.ts";
import { dialOf, levelAt } from "../song/shape.ts";
import { swingOf, writtenAt } from "../song/swing.ts";
import { lengthOf, spots } from "../song/visits.ts";
import { counted } from "./amounts.ts";
import { DIAL_TURN, dialSize, handled, headOf, knobOf, rowOf, type Written } from "./chosen.ts";
import type { Way } from "./fan.ts";
import type { Hung, Layout, Shown } from "./layout.ts";
import { colour, type Look, type Moment, nowhere, spanAt } from "./look.ts";
import type { Line } from "./orbits.ts";
import { across, along, blend, nearest, round, split } from "./paths.ts";
import { DISPLAY, INK, LIVE, Pen, PLAIN, sheer } from "./pen.ts";
import { cornerOf, type Lane, lineOf, whole } from "./shaped.ts";
import { echo, main, room, strip } from "./strips.ts";
import { drawSource, drawVoicing } from "./voicing.ts";
import {
  apart,
  band,
  between,
  ease,
  feelOf,
  HUB,
  loudOut,
  mix,
  on,
  outOf,
  outOfPiece,
  type Point,
  type Ring,
  type Span,
  TAU,
} from "./ring.ts";

/** Numbers around the rim wait until the name under it has moved to the middle. */
const numbers = (open: number) => between((open - 0.6) / 0.4) * 0.66;

/** A rest is the colour of the sky around it. */
const RESTING = "#cdd6f4";

/** The lowest and highest of some notes, with room between them. */
const reach = once((notes: readonly Strike[]) => {
  let low = Infinity, high = -Infinity;
  for (const { pitch, piece } of notes) {
    low = Math.min(low, pitch + piece * 3);
    high = Math.max(high, pitch + piece * 3);
  }
  return { low, high: Math.max(low + 4, high) };
});

/** What each kind of wire says while you're at one end of it. */
const VERBS: Readonly<Record<Wire["verb"], string>> = {
  tune: "the tune",
  chords: "the chords",
  in: "",
  plays: "heard as",
  drum: "",
  layer: "",
  filters: "",
  shapes: "how loud",
  bends: "bends it",
  shakes: "shakes it",
  fades: "how hard",
  opens: "opens it",
  moves: "moves",
  through: "",
  out: "",
  sends: "",
  pushes: "",
};

/** How far some words this wide are from a ring, or how much they cover of it when that's below zero. */
const clear = (at: Point, wide: number, ring: Ring) =>
  Math.hypot(Math.max(0, Math.abs(ring.x - at.x) - wide / 2), Math.max(0, Math.abs(ring.y - at.y) - 6)) -
  ring.r;

/** Less room than this is too little to say any of a name. */
const SCRAP = 38;
/** How wide the core's name is. */
const CORE_WIDE = 32;
/** With the whole sky drawn smaller than this, the dots at the ends of a wire get smaller along with the rings. */
const SMALL = 0.19;
/** When more wires than this say one thing at one end, only the one you point at says it. */
const SAID = 6;
const saying = once((song: Song): ReadonlyMap<string, number> => {
  const count = new Map<string, number>();
  for (const { from, to, verb } of wires(song)) {
    for (const end of [`${verb} ${from}`, `${verb} ${to}`]) count.set(end, (count.get(end) ?? 0) + 1);
  }
  return count;
});

/** How heavy a part's line is where it only passes a section, and where it plays. */
const PASSING = 0.7, PLAYING = 1.9;
/** How heavy a line is up close, once it's carrying sound instead of notes. */
const SOUNDING = 2.1;
/** The colour of sounds, for the point where notes turn into one. */
const SOUND = "#7fdcca";
/** How far along a line to an effect the notes turn into sound. */
const TURNS = 0.24;
/** How many places behind a light its tail is drawn, and how far apart they are. */
const TAIL = 5, BEHIND = 0.035;

/** How much of a line's glow a loudness is worth. Below -46 dB it's dark. */
const height = (loud: number) => upFrom(46, loud);
const loudest = ({ loud }: Moment, strip: Id) => {
  const now = loud.get(strip);
  return now ? Math.max(now.left, now.right) : 0;
};

/** How long a hit stays lit, in steps. */
const FLASH = 1.6;

/**
 * How far the playhead is through something written on a ring, from 0 to 1. It's nothing when it isn't over it.
 * With the steps in the ring, what goes past the top comes round.
 */
function passed(
  head: number | undefined,
  { at, length }: Pick<Strike, "at" | "length">,
  steps = Infinity,
): number | null {
  if (head === undefined) return null;
  const since = head < at ? head - at + steps : head - at;
  return since < length ? since / length : null;
}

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
  readonly #pen: Pen;
  #width = 0;
  #height = 0;
  #density = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.#c = canvas.getContext("2d")!;
    this.#pen = new Pen(this.#c);
  }

  resize(width: number, height: number, density: number): void {
    this.#width = width;
    this.#height = height;
    this.#density = density;
    const { canvas } = this.#c;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
  }

  /** Start with nothing drawn and nothing waiting to be, even if the last frame failed half way. */
  #clean(): void {
    const c = this.#c;
    c.reset();
    // Safari leaves parts of the last frame on the screen unless it's told to clear them too.
    c.clearRect(0, 0, c.canvas.width, c.canvas.height);
    c.scale(this.#density, this.#density);
    c.lineCap = "round";
    c.lineJoin = "round";
    this.#threads.clear();
    this.#pours.length = this.#turns.length = 0;
  }

  draw(frame: Frame): void {
    const { song, look, layout } = frame;
    this.#clean();
    const lines = wires(song);
    // A crowded sky softens its wires a little, so the ones you point at or hear stand out.
    const rest = Math.max(0.52, Math.min(0.66, 20 / lines.length)) * (look.hover && !look.near ? 0.8 : 1);
    this.#shells(frame);
    this.#main(frame, rest);
    this.#sort(frame.moment.triggers);
    for (const wire of lines) this.#wire(frame, wire, rest);
    for (const line of layout.orbits?.of.lines ?? []) this.#partLine(frame, line, rest);
    this.#visitWires(frame, rest);
    this.#weave(frame);
    this.#beads(frame);
    const last = look.carried?.id ?? look.near, top = find(song, last);
    const light = (thing: Thing) => layout.ring(thing.id)?.light ?? 0;
    // What's faint goes behind what's gathered around the ring you're at.
    const others = song.things.filter((thing) => thing !== top).sort((a, b) => light(a) - light(b));
    for (const thing of others) this.#thing(frame, thing);
    this.#names(frame, top ? [top, ...others] : others);
    if (top) {
      const trying = look.offer?.choices[look.offer.aim ?? -1];
      const item = trying?.shows === top.id ? trying.item : undefined;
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
    if (look.pulled) this.#pulled(frame, look.pulled);
  }

  // ---- Wires ------------------------------------------------------------

  /** A wire to something still out of sight stops at the ring that keeps it. */
  #wire(frame: Frame, wire: Wire, rest: number) {
    const { layout } = frame;
    if (wire.verb === "through") return this.#effectWire(frame, wire, rest);
    if (wire.verb === "pushes") return this.#pushing(frame, wire, rest);
    const ends = [wire.from, wire.to] as const;
    const out = Math.min(...ends.map((id) => layout.ring(id)?.out ?? 0));
    if (out > 0) this.#strand(frame, wire, ends, rest, out);
    if (out === 1) return;
    const from = layout.cover(wire.from), to = layout.cover(wire.to);
    if (from !== to) this.#strand(frame, wire, [from, to], rest, 1 - out);
  }

  #strand(frame: Frame, wire: Wire, ends: readonly [Where, Where], rest: number, share: number) {
    const { song, look, layout, moment } = frame;
    const from = layout.ring(ends[0]), to = layout.ring(ends[1]);
    if (!from || !to) return;
    const source = get(song, wire.from);
    const head = moment.heads.get(wire.from);
    const sounding = moment.playing &&
      (wire.verb === "plays" ? moment.struck : moment.heads).has(wire.from) &&
      (moment.heads.has(wire.to) || wire.verb === "plays" || wire.verb === "moves");
    const pointed = look.hover === wire.from || look.hover === wire.to;
    const keeper = layout.keeper(ends[0]);
    const mine = Math.max(
      layout.gathering(ends[0]),
      layout.gathering(ends[1]),
      keeper && keeper === layout.keeper(ends[1]) ? layout.gathering(keeper) : 0,
    );
    const quiet = mix(sounding ? 0.85 : rest, 0.4, layout.gathered);
    // At an effect, what goes through it is drawn going through it.
    const through = wire.verb === "in" || wire.verb === "out" ? this.#throughAt(frame, wire) : 0;
    const light = Math.min(from.light, to.light) * (pointed ? 1 : mix(quiet, 1, mine)) * share *
      (1 - through);
    if (light < 0.01) return;
    const path = this.#path(frame, from, to, ends);
    if (wire.verb === "out" || wire.verb === "sends") {
      return this.#sounding(frame, wire, path, light, pointed ? 1 : mine);
    }
    const hex = colour(song, source);
    // In the sky, a part's line is thin until it's playing.
    const thin = wire.verb === "in" ? mix(PASSING, 1, mine) : 1;
    this.#thread(path, hex, light, pointed ? 1 : mine, thin);
    if (wire.verb === "moves") {
      if (sounding && source.kind === "shape") this.#flow(frame, path, source, head!, light);
    } else {
      // Lights go from what uses a thing out to the thing, whichever end the wire is written from.
      const outward = wire.verb === "plays";
      const [user, used] = outward ? [wire.from, wire.to] : [wire.to, wire.from];
      for (const trigger of this.#set.get(joined(user, used)) ?? []) {
        this.#light(frame, outward ? path : path.toReversed(), trigger, light);
      }
    }
    const verb = VERBS[wire.verb];
    const here = layout.gathering(ends[0]) > layout.gathering(ends[1]) ? wire.from : wire.to;
    const crowded = saying(song).get(`${wire.verb} ${here}`)! > SAID;
    // In a window as small as a phone, there's no room for words between the rings.
    if (verb && !layout.lined && mine > 0.6 && share > 0.5 && (pointed || !crowded)) {
      this.#pen.label(verb, along(path, 0.5), (mine - 0.6) / 0.4 * Math.min(from.light, to.light));
    }
  }

  /**
   * Past the sounds, a line carries sound and not notes. So it's as thick and as
   * bright as what's going down it right now. A send is as heavy as it's turned
   * up, and there's still a thread of it when it's all the way down.
   */
  #sounding({ song, moment }: Frame, wire: Wire, path: readonly Point[], light: number, near: number) {
    const strip = get(song, wire.verb === "out" ? wire.to : wire.from, "strip"), hex = colour(song, strip);
    const to = strip.sends.find((send) => send.to === wire.to);
    const lift = moment.lifts.get(dialOf({ of: strip.id, dial: { sends: wire.to } })) ?? 0;
    const sent = to && faded(to.level, lift);
    this.#thread(path, hex, light, near, sent === undefined ? 1 : mix(0.45, 1.3, height(sent)));
    this.#pour(path, hex, light, loudest(moment, strip.id) * (sent ?? 1));
  }
  #pour(path: readonly Point[], hex: string, light: number, loud: number) {
    const high = height(loud);
    if (high > 0) this.#pours.push({ path, hex, light: light * high, wide: 1.5 + 4.5 * high });
  }
  readonly #pours: { path: readonly Point[]; hex: string; light: number; wide: number }[] = [];

  /** Every strip's way out to the main, and the main itself. */
  #main(frame: Frame, rest: number) {
    const { song, look, layout, moment } = frame, sky = layout.orbits;
    if (!sky?.of.rim) return;
    const { middle, scale, of } = sky, out = of.rim * scale, light = 1 - layout.gathered * 0.85;
    for (const strip of strips(song)) {
      const ring = layout.ring(strip.id);
      // A return is already on the main, and a strip that has left its place isn't on its way there.
      if (!ring || !strip.hears.length || layout.drawn(strip.id) > 0.5) continue;
      const far = Math.max(1, apart(middle, ring));
      const at = (out: number) => ({
        x: middle.x + (ring.x - middle.x) * out / far,
        y: middle.y + (ring.y - middle.y) * out / far,
      });
      const lit = look.hover === strip.id ? 1 : 0,
        hex = colour(song, strip),
        path = [at(far + ring.r), at(out)];
      this.#thread(path, hex, light * ring.light * (lit || rest), lit);
      this.#pour(path, hex, light * ring.light, loudest(moment, strip.id));
    }
    const now = moment.playing && moment.turn !== null ? { turn: moment.turn, loud: moment.main } : null;
    main(this.#pen, middle, out, moment.round, now, light);
  }

  /**
   * What pushes a compressor has a line to it, wherever that sits on what it's holding down.
   * It carries sound, as loud as it is before anything is done to it.
   */
  #pushing(frame: Frame, { from: sound, to: compressor }: Wire, rest: number) {
    const { song, look, layout, moment } = frame, from = layout.ring(sound), itself = layout.ring(compressor);
    if (!from) return;
    const hung = layout.beads.filter(({ bead }) => bead.effect === compressor),
      only = alongOne(song).get(compressor);
    const here = layout.gathering(compressor), hex = colour(song, get(song, compressor));
    const to = only && here < 1 ? hung[0] ?? itself : itself;
    if (!to) return;
    const near = Math.max(here, layout.gathering(sound));
    const pointed = look.hover === sound || look.hover === compressor;
    const light = Math.min(from.light, to.light) * (pointed ? 1 : mix(rest, 1, near));
    if (light < 0.01) return;
    const sky = this.#path(frame, from, to, [sound, only?.to ?? compressor]);
    const path = blend(sky, across(from, to), ease(here));
    this.#thread(path, hex, light, pointed ? 1 : near, 1);
    this.#pour(path, hex, light, moment.presses.get(compressor)?.loud ?? 0);
  }

  /** Up close to an effect, the line into it starts out carrying notes and ends up carrying sound. */
  #carry(path: readonly Point[], hex: string, light: number, near: number) {
    const [notes, sound] = split(path, TURNS);
    this.#thread(notes, hex, light, near, 1);
    this.#thread(sound, hex, light, near, mix(1, SOUNDING, near));
    this.#turns.push({ at: sound[0]!, light: light * near });
  }
  readonly #turns: { at: Point; light: number }[] = [];

  /** How far you've come to an effect that's on this line. */
  #throughAt({ layout }: Frame, { from, to }: Wire): number {
    return Math.max(
      0,
      ...layout.beads.filter(({ bead }) => bead.from === from && bead.to === to)
        .map(({ bead }) => layout.gathering(bead.effect)),
    );
  }

  /**
   * A shared effect is wired to each of its beads. When you're at an effect, the
   * sections that ask for it are on one side, and on the other what comes in to
   * go through it.
   */
  #effectWire(frame: Frame, wire: Wire, rest: number) {
    const { song, look, layout, moment } = frame, { from: effect, to: section } = wire;
    const from = layout.ring(effect), to = layout.ring(section), here = layout.gathering(effect);
    const beads = layout.beads.filter(({ bead }) => bead.effect === effect && bead.to === section);
    if (!from || !to) return;
    const itself = alongOne(song).has(effect), hex = colour(song, get(song, effect));
    const pointed = look.hover === effect || look.hover === section;
    const near = Math.max(here, layout.gathering(section));
    const light = Math.min(from.light, to.light) * (pointed ? 1 : mix(rest, 1, near));
    if (!itself || here > 0) {
      const sky = this.#path(frame, from, to, [effect, section]);
      const paths = beads.length && here < 1
        ? beads.map((bead) => blend(blend(sky, across(from, bead), ease(near)), across(from, to), ease(here)))
        : [sky];
      const lit = light * (itself ? here : 1) * (from.out ?? 1);
      if (lit > 0.01) {
        for (const path of paths) {
          this.#thread(path, hex, lit, pointed ? 1 : near, mix(PASSING, 1, here));
        }
        // In the open sky, a section sets off its effect along with what goes through it.
        for (const trigger of moment.triggers) {
          if (trigger.from !== section || !trigger.through.includes(effect)) continue;
          this.#light(frame, paths[0]!.toReversed(), trigger, lit * (1 - here));
        }
      }
    }
    if (here <= 0) return;
    for (const { bead } of beads) {
      const source = get(song, bead.from), ring = layout.ring(bead.from);
      if (ring && onSound(bead)) {
        const strip = get(song, section), lit = Math.min(ring.light, from.light) * here;
        this.#thread(across(ring, from), colour(song, strip), lit, here);
        for (const path of [across(ring, from), across(from, to)]) {
          this.#pour(path, colour(song, strip), lit, loudest(moment, section));
        }
      }
      if (!ring || !isPlayed(source)) continue;
      const path = across(ring, from), lit = Math.min(ring.light, from.light) * here;
      this.#carry(path, colour(song, source), lit, here);
      // A section asks for the effect, and every note it asked for goes into it.
      for (const trigger of moment.triggers) {
        const { plays, through } = trigger;
        if (trigger.section !== section || plays !== source.id || !through.includes(effect)) continue;
        if (trigger.from === section) this.#light(frame, across(to, from), trigger, lit);
        else if (trigger.to === soundOf(song, source)) this.#light(frame, path, trigger, lit);
      }
    }
  }

  /** The effects on every line, and the points where notes turn into sound. */
  #beads({ song, look, layout, moment }: Frame) {
    for (const { at, light } of this.#turns) {
      this.#pen.disc(at, 5, sheer("#0b1020", light));
      this.#pen.disc(at, 3, sheer(SOUND, light));
    }
    this.#turns.length = 0;
    for (const hung of layout.beads) {
      const { bead: { effect, from, to }, light, r, itself } = hung;
      if (itself && r > 5) continue;
      const lit = look.hover === effect || look.hover === from || look.hover === to;
      const playing = moment.playing && moment.heads.has(from) && moment.heads.has(to);
      const shine = light * (lit || playing ? 1 : 0.85) * (1 - layout.gathering(effect));
      if (shine < 0.01) continue;
      const hex = colour(song, get(song, effect));
      if (lit || playing) this.#pen.glow(hung, r * 2.6, hex, 0.5 * shine);
      this.#pen.disc(hung, r + Math.min(1.6, r * 0.4), sheer("#0b1020", shine));
      this.#pen.disc(hung, r * (r > 5 ? 0.45 : 1), sheer(hex, shine));
      if (r > 5) this.#pen.circle(hung, r, sheer(hex, shine), 1.6);
    }
  }

  /** The effect in your hand, still tied to where it was. */
  #pulled({ song, layout }: Frame, { bead, at, verb }: NonNullable<Look["pulled"]>) {
    const from = layout.beads.find((each) => same(each, bead)), hex = colour(song, get(song, bead.effect));
    if (from) {
      this.#c.setLineDash([3, 5]);
      this.#pen.line(from, at, sheer(hex, 0.6), 1.2);
      this.#c.setLineDash([]);
    }
    this.#pen.glow(at, 26, hex, 0.5);
    this.#pen.disc(at, 11, "#0b1020");
    this.#pen.disc(at, 5, hex);
    this.#pen.circle(at, 11, hex, 1.8);
    if (verb) this.#says(verb, { x: at.x, y: at.y - 34 });
  }

  /** The core's wires stay in the sky. They'd only cross what you're working on from its corner. */
  #visitWires(frame: Frame, rest: number) {
    const { song, look, layout } = frame;
    const to = layout.ring(CORE), sky = layout.orbits, total = lengthOf(song);
    if (!to || !sky || !total || layout.docked === 1) return;
    for (const { index, start, steps, section } of spots(song)) {
      const from = layout.ring(section.id);
      if (!from) continue;
      const near = Math.max(layout.holding(CORE), layout.holding(section.id));
      const mine = look.hover === CORE || look.hover === section.id ? 1 : layout.gathering(CORE);
      const light = Math.min(from.light, to.light) * mix(rest * 0.75, 1, mine) * (1 - layout.docked);
      const out = sky.of.track(section.id, CORE) * sky.scale;
      // Each time it's heard has its own place on the song's rim.
      const rim = { ...on(to, (start + steps / 2) / total, 1), r: 0 };
      const path = blend(round(from, rim, sky.middle, out, 20 * sky.scale), across(from, to), ease(near));
      this.#thread(path, colour(song, section), light, mine);
      const bright = Math.min(from.light, to.light) * (1 - layout.docked);
      for (const trigger of this.#set.get(`${index}`) ?? []) {
        this.#light(frame, path.toReversed(), trigger, bright);
      }
    }
  }

  /** The way a wire goes from here: round the core in the sky, and straight across beside the ring you're at. */
  #path({ layout }: Frame, from: Ring, to: Ring, ends: readonly [Where, Where]): readonly Point[] {
    const sky = layout.orbits;
    const near = ease(Math.max(layout.holding(ends[0]), layout.holding(ends[1])));
    const straight = across(from, to);
    const keeper = layout.keeper(ends[0]), other = layout.keeper(ends[1]);
    if (keeper !== undefined || other !== undefined) {
      const hub = keeper !== undefined && keeper === other ? layout.ring(keeper) : undefined;
      if (!hub || near === 1) return straight;
      // Between two things a ring keeps, a wire goes round that ring, the way it would go round the core.
      const inner = Math.min(apart(hub, from) - from.r, apart(hub, to) - to.r);
      return blend(round(from, to, hub, mix(hub.r, inner, 0.5), (inner - hub.r) * 0.4), straight, near);
    }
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

  #weave({ layout }: Frame) {
    const c = this.#c, dot = 1.8 * Math.min(1, (layout.orbits?.scale ?? 1) / SMALL);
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
        for (const end of [path[0]!, path.at(-1)!]) {
          this.#pen.disc(end, mix(dot, 2.6, near), sheer(hex, light));
        }
      }
    }
    this.#threads.clear();
    c.save();
    c.globalCompositeOperation = "lighter";
    for (const { path, hex, light, wide } of this.#pours) {
      for (const [width, share] of [[wide * 2.6, 0.16], [wide, 0.5]] as const) {
        c.beginPath();
        path.forEach((p, i) => i ? c.lineTo(p.x, p.y) : c.moveTo(p.x, p.y));
        c.strokeStyle = sheer(hex, light * share);
        c.lineWidth = width;
        c.stroke();
      }
    }
    c.restore();
    this.#pours.length = 0;
  }

  /** Triggers by the wire they're on: from one thing to another, or out of the core to a visit. */
  readonly #set = new Map<string, Trigger[]>();
  #sort(triggers: readonly Trigger[]) {
    this.#set.clear();
    for (const trigger of triggers) {
      const key = trigger.from === null ? `${trigger.visit}` : joined(trigger.from, trigger.to);
      const others = this.#set.get(key);
      if (others) others.push(trigger);
      else this.#set.set(key, [trigger]);
    }
  }

  /** One thing setting off the next. It turns the colour of an effect where it picks one up, and lands with a flash. */
  #light(frame: Frame, path: readonly Point[], trigger: Trigger, light: number) {
    const { along: gone, force, through, section, plays } = trigger;
    const strength = light * (0.45 + force * 0.55);
    const last = through.at(-1);
    const driven = last && colour(frame.song, get(frame.song, last));
    if (gone > 1) {
      const left = 1 - (gone - 1) / LANDED;
      this.#pen.glow(path.at(-1)!, mix(24, 13, left), driven ?? LIVE, strength * left ** 2);
      return;
    }
    // Before its bead, it's still only a part of the section.
    const bead = driven && trigger.from === section && trigger.to === plays
      ? frame.layout.beads.find(({ bead }) =>
        bead.effect === last && bead.from === plays && bead.to === section
      )
      : undefined;
    const met = bead ? nearest(path, bead).along : 0;
    const at = (t: number) => driven && t >= met ? driven : LIVE;
    for (let i = TAIL; i > 0; i--) {
      const t = gone - i * BEHIND, faint = 1 - i / (TAIL + 1);
      if (t > 0) this.#pen.disc(along(path, t), 0.8 + 1.4 * faint, sheer(at(t), strength * faint * 0.6));
    }
    const head = along(path, gone), bright = strength * mix(0.6, 1, gone);
    this.#pen.glow(head, 13, at(gone), bright);
    this.#pen.disc(head, 2.1, sheer(at(gone), bright));
  }

  /** A shape has nothing to strike, so what travels is how high it is. */
  #flow({ song }: Frame, path: readonly Point[], shape: Shape, head: number, light: number) {
    const turn = cycle(song, shape), flight = hopOf(song);
    for (let step = Math.floor(head); step > head - flight; step--) {
      const t = (head - step) / flight, height = levelAt(shape, (step + turn) % turn);
      this.#pen.glow(along(path, t), 5 + 6 * height, colour(song, shape), light * (1 - t) * height);
    }
  }

  /** Faint circles where things go round. */
  #shells({ layout }: Frame) {
    const sky = layout.orbits;
    if (!sky) return;
    const light = 0.07 * (1 - layout.gathered);
    for (const out of sky.of.shells) {
      if (out && out !== sky.of.rim) this.#pen.circle(sky.middle, out * sky.scale, sheer("#cdd6f4", light));
    }
  }

  /** A part's line is heavy wherever it plays, so you can see it stop and come back. */
  #partLine({ song, look, layout }: Frame, { of: id, runs }: Line, rest: number) {
    const { middle, scale, of } = layout.orbits!, lit = look.hover === id ? 1 : 0;
    const hex = colour(song, get(song, id));
    for (const run of runs) {
      run.forEach((here, i) => {
        // A stretch of one section is only the way in to its stop.
        const next = run[i + 1] ?? (run.length === 1 ? here : null);
        if (!next) return;
        const from = layout.ring(here)!, to = layout.ring(next)!;
        // Its line is a place in the sky, so it goes when the sections it stops at leave theirs.
        const near = Math.max(
          ...[id, here, next].map((each) => layout.holding(each)),
          ...[here, next].map((each) => layout.drawn(each)),
        );
        const light = Math.min(from.light, to.light) * (1 - ease(near)) *
          (lit || mix(rest, 0.22, layout.gathered));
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

  /** Whether any of a ring, or what's just around it, is in the window. */
  #inView({ x, y, r }: Ring): boolean {
    const over = r * 1.7 + 30;
    return x >= -over && x <= this.#width + over && y >= -over && y <= this.#height + over;
  }

  /** `offered` is a ring you could have but don't yet. */
  #ring(frame: Frame, thing: Thing, ring: Shown, offered = false) {
    if (!this.#inView(ring)) return;
    const { song, look, layout, moment } = frame;
    const c = this.#c;
    const open = layout.detail(ring.r);
    const hex = colour(song, thing);
    const head = moment.playing ? moment.heads.get(thing.id) : undefined;
    c.save();
    c.globalAlpha = ring.light;
    const lit = look.hover === thing.id || look.join?.onto === thing.id;
    const live = head !== undefined || isEffect(thing) && moment.playing &&
        frame.layout.beads.some(({ bead: { effect, from, to } }) =>
          effect === thing.id && moment.heads.has(from) && moment.heads.has(to)
        );
    this.#pen.plate(ring, hex, open, lit, live, offered);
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
      case "shape":
        this.#shape(frame, ring, thing, hex, open, head);
        break;
      case "section":
        this.#section(frame, ring, thing, open, head);
        break;
      case "strip":
        strip({ pen: this.#pen, song, ring, hex, open }, thing, moment.loud.get(thing.id), moment.lifts);
        break;
      case "room":
        room({ pen: this.#pen, song, ring, hex, open }, thing);
        break;
      case "echo":
        echo({ pen: this.#pen, song, ring, hex, open }, thing);
        break;
      default:
        drawVoicing({ pen: this.#pen, song, look, moment, ring, hex, open }, thing);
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
    const each = offer.choices.flatMap((choice, i) => {
      if (choices[i]!.light < 0.02) return [];
      const thing = get(choice.song, choice.shows);
      const feel = isMaterial(thing) ? feelOf(choice.song, thing) : {};
      return [{
        choice,
        thing,
        ring: { ...choices[i]!, ...feel },
        hex: colour(choice.song, thing),
        aimed: offer.aim === i,
      }];
    });
    for (const { ring, hex, aimed } of each) {
      if (apart(near, ring) > near.r + ring.r) {
        this.#thread(across(near, ring), hex, ring.light * (aimed ? 1 : 0.5), aimed ? 1 : 0);
      }
    }
    this.#weave(frame);
    for (const { choice, thing, ring, hex, aimed } of each) {
      const { song, shows, item } = choice;
      // The one you're trying moves with what you hear.
      const heard = aimed
        ? moment
        : { ...moment, playing: false, heads: nowhere, struck: nowhere, sounding: new Map(), triggers: [] };
      const inside: Look = {
        ...look,
        near: shows,
        item: item ?? null,
        visit: null,
        hover: aimed ? shows : null,
      };
      this.#ring({ song, layout, moment: heard, look: inside }, thing, ring, true);
      if (thing.kind === "sound") drawSource(this.#pen, song, thing, ring, hex);
    }
    if (layout.turns) return this.#alongside(offer.way, near, each);
    const names = each.map(({ choice, ring }) => {
      const wide = this.#pen.wide(choice.label, 13), far = Math.max(1, apart(near, ring));
      const x = ring.x + (ring.x - near.x) / far * (ring.r + 10 + wide / 2);
      return { x, y: ring.y + (ring.y - near.y) / far * (ring.r + 13), wide };
    });
    // Names go on the far side, clear of the next ring. In a narrow window they all go underneath instead.
    const beyond = names.every(({ x, wide }) => x - wide / 2 > 8 && x + wide / 2 < this.#width - 8);
    each.forEach(({ choice, ring, aimed }, i) => {
      const at = beyond ? names[i]! : { x: ring.x, y: ring.y + ring.r + 13 };
      this.#pen.label(choice.label, at, ring.light * (aimed ? 1 : 0.86), 13);
    });
  }

  /** Names round a wheel, each as big as its ring allows. With no room outside they go inside. */
  #alongside(way: Way, near: Ring, each: readonly { choice: Choice; ring: Shown }[]) {
    const upright = way === "left" || way === "right";
    for (const { choice: { label }, ring } of each) {
      const large = between(ring.r * 0.36, 11, 16), far = Math.max(1, apart(near, ring));
      const x = (ring.x - near.x) / far, y = (ring.y - near.y) / far;
      const outside = (x < 0 ? ring.x : this.#width - ring.x) - ring.r - 18;
      const out = upright && outside < 90 ? -1 : 1;
      // Along the top or bottom, the one in the middle stands clear of its neighbours, so its name can be longer.
      const above = ring.r * 2 + 12 + between((ring.light - 0.8) / 0.2) * 120;
      const most = !upright ? above : out > 0 ? outside : 150;
      const full = this.#pen.wide(label, large), size = Math.max(11, large * Math.min(1, most / full));
      const wide = Math.min(most, full * size / large);
      const at = {
        x: ring.x + out * x * (ring.r + 10 + wide / 2),
        y: ring.y + out * y * (ring.r + 13),
      };
      this.#pen.label(label, at, ring.light, size, most);
    }
  }

  /** Where the core's name goes: under it, or to one side when a ring is there. In a tiny sky there may be no room. */
  #beside(frame: Frame, { x, y, r }: Ring): Point | undefined {
    const rings = this.#open(frame), side = r + 8 + CORE_WIDE / 2, over = r + 14;
    const spots = [{ x, y: y + over }, { x: x - side, y }, { x: x + side, y }, { x, y: y - over }];
    return spots.find((at) => rings.every((ring) => clear(at, CORE_WIDE, ring) > 1));
  }

  /** Everything you can see in the open sky, however small, or beside the ring you're at. */
  #open({ song, layout }: Frame): Shown[] {
    return song.things.flatMap(({ id }) => {
      const ring = layout.ring(id), kept = layout.keeper(id) !== undefined;
      const open = !kept || layout.drawn(id) > 0.5 || layout.gathering(id) > 0.5;
      return open && ring && ring.light > 0.3 ? [ring] : [];
    });
  }

  /**
   * Names go over everything but rings. A section's sits towards the song and
   * everything else's away from it, and a name moves along that line until it's
   * clear of the ones before it. It's always nearest its own ring, so it never
   * looks like another one's name.
   */
  #names(frame: Frame, things: readonly Thing[]) {
    const { song, look, layout } = frame;
    const c = this.#c, middle = layout.orbits!.middle, inward = song.visits.length > 0;
    /** Where there's a name already, and which ring it's for. */
    const taken: { x: number; y: number; wide: number; of: Ring }[] = [];
    const core = layout.ring(CORE);
    const at = core && this.#beside(frame, core);
    if (core && at) taken.push({ ...at, wide: CORE_WIDE, of: core });
    // What you're pointing at always gets its name, and the others make way.
    const pointed = (thing: Thing) => Number(thing.id === look.hover);
    // What a ring keeps comes out on its far side, so its own name slides round underneath while that's still faint.
    const crowded = new Map<Where, number>();
    for (const { id } of song.things) {
      const keeper = layout.keeper(id), out = layout.ring(id)?.out ?? 0;
      if (keeper !== undefined) crowded.set(keeper, Math.max(crowded.get(keeper) ?? 0, out));
    }
    const rings = this.#open(frame), open = layout.room;
    c.save();
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.lineWidth = 5;
    for (const thing of things.toSorted((a, b) => pointed(b) - pointed(a))) {
      const ring = layout.ring(thing.id);
      if (!ring || !this.#inView(ring) || ring.r <= 7 && !pointed(thing)) continue;
      // Close enough to read, a ring says its name inside.
      const light = ring.light * (1 - layout.detail(ring.r) / 0.6);
      if (light <= 0) continue;
      const size = isMaterial(thing) || thing.kind === "section" ? 13 : 11.5;
      c.font = `500 ${size}px ${DISPLAY}`;
      const full = c.measureText(thing.name).width, far = apart(ring, middle);
      const way = far < 1 ? 0 : (thing.kind === "section" && inward ? -1 : 1) / far;
      const side = ring.x < middle.x ? -1 : 1, aside = between((crowded.get(thing.id) ?? 0) * 4) * 2 * side;
      const angle = way
        ? Math.atan2((ring.y - middle.y) * way, (ring.x - middle.x) * way) + aside
        : Math.PI / 2;
      // Round the ring you're at, a name is on the far side of its own ring, where no line reaches it.
      const beyond = ring.y < layout.centre.y ? -ring.r - 13 : ring.r + 15;
      const reach = ring.r + Math.min(150, full) + 80;
      const close = rings.filter((each) => apart(each, ring) > 0 && apart(each, ring) < reach + each.r);
      // There it has what's left between the rings on either side. It says less when that isn't enough, and
      // nothing when there's only room for a letter or two.
      let left = ring.x < open.left ? 6 : open.left + 6;
      let right = ring.x > open.right ? this.#width - 6 : open.right - 6;
      for (const each of close) {
        const across = Math.sqrt(Math.max(0, (each.r + 9) ** 2 - (ring.y + beyond - each.y) ** 2));
        if (across && each.x < ring.x) left = Math.max(left, each.x + across);
        else if (across) right = Math.min(right, each.x - across);
      }
      for (const each of taken) {
        if (Math.abs(each.y - ring.y - beyond) > 13) continue;
        if (each.of.x < ring.x) left = Math.max(left, each.x + each.wide / 2 + 6);
        else right = Math.min(right, each.x - each.wide / 2 - 6);
      }
      const most = mix(150, between(right - left, 20, 150), layout.gathered), wide = Math.min(most, full);
      const inside = between(ring.x, left + wide / 2, right - wide / 2);
      const spot = (more: number, turn = 0) => {
        const x = Math.cos(angle + turn), y = Math.sin(angle + turn);
        return {
          x: mix(ring.x + x * (ring.r + 9 + more + wide / 2), inside, layout.gathered),
          y: ring.y + mix(y * (ring.r + 13 + more), beyond, layout.gathered),
          wide,
        };
      };
      // How far a name is from touching anything else, or how much it overlaps when that's below zero.
      const room = (at: ReturnType<typeof spot>) => {
        const others = taken.map((each) =>
          Math.max(Math.abs(each.y - at.y) - 14, Math.abs(each.x - at.x) - (each.wide + at.wide) / 2 - 4)
        );
        others.push(...close.map((each) => clear(at, wide, each) - 1));
        if (!core) return Math.min(...others);
        const across = Math.max(0, Math.abs(core.x - at.x) - wide / 2);
        const down = Math.max(0, Math.abs(core.y - at.y) - 7);
        return Math.min(...others, Math.hypot(across, down) - core.r - 3);
      };
      // Never so far in that it comes out on the other side of the song.
      const own = (at: Point) =>
        (at.x - middle.x) * (ring.x - middle.x) + (at.y - middle.y) * (ring.y - middle.y) > 0;
      const mine = (at: Point) => close.every((each) => clear(at, wide, ring) < clear(at, wide, each));
      const spots = [0, 8, 16, 24, 32, 40, 48].map((more) => spot(more));
      // In a short song a section is too close to the core for a name in between, so it goes to one side.
      if (thing.kind === "section") spots.push(spot(0, Math.PI / 2), spot(0, -Math.PI / 2));
      const good = spots.filter((each, i) => i === 0 || own(each) && mine(each));
      const at = good.find((each) => room(each) > 0) ?? good.reduce((a, b) => room(b) > room(a) ? b : a);
      // In the open sky, what a ring keeps is close together, so its names wait until each has room.
      const roomy = layout.keeper(thing.id) === undefined ? 1 : between((ring.r - 12) / 6);
      if (full > most && most < SCRAP && !pointed(thing)) continue;
      const fits = thing.id === look.hover ? 1 : mix(between(1 + room(at) / 2) * roomy, 1, layout.gathered);
      if (light * fits > 0.5) taken.push({ ...at, of: ring });
      c.globalAlpha = light * fits;
      c.strokeStyle = sheer("#10162b", 0.8);
      if (full <= most) c.strokeText(thing.name, at.x, at.y);
      this.#pen.text(thing.name, at, sheer(INK, 0.86), size, 500, DISPLAY, most);
    }
    c.restore();
  }

  #clock(ring: Ring, steps: number, hex: string, open: number, numbered = true) {
    if (open < 0.1) return;
    const every = steps > 64 ? STEPS_PER_BEAT : 1;
    for (let step = 0; step < steps; step += every) {
      const beat = step % STEPS_PER_BEAT === 0, bar = step % STEPS_PER_BAR === 0;
      const turn = step / steps;
      this.#pen.line(
        on(ring, turn, HUB + 0.04),
        on(ring, turn, 0.985),
        sheer(hex, open * (bar ? 0.26 : beat ? 0.15 : 0.055)),
      );
      this.#pen.line(
        on(ring, turn, 0.985),
        on(ring, turn, beat ? 1.03 : 1.012),
        sheer(hex, open * (beat ? 0.8 : 0.4)),
      );
      const few = steps <= 32 ? beat : bar;
      if (numbered && few && step) {
        const text = steps <= 32 ? String(step / STEPS_PER_BEAT + 1) : `Bar ${step / STEPS_PER_BAR + 1}`;
        this.#pen.text(text, on(ring, turn, 1 + 19 / ring.r), sheer("#cbd3ee", numbers(open)), 11);
      }
    }
  }

  #handle({ look }: Frame, id: Id, ring: Ring, hex: string, open: number) {
    if (open >= 0.5 && look.near === id) this.#pen.grip(ring, hex, (open - 0.5) * 2);
  }

  #tune(frame: Frame, ring: Ring, thing: Material, hex: string, open: number, head?: number) {
    const { song, look } = frame;
    if (thing.kind !== "phrase" && thing.kind !== "follow") return;
    const steps = cycle(song, thing);
    const span = spanAt(look, song, thing);
    this.#clock(ring, steps, hex, open);
    if (thing.kind === "follow") this.#harmony(song, ring, thing, span, open);
    else {
      for (let degree = span.low; degree <= span.high; degree++) {
        const home = ((degree % 7) + 7) % 7 === 0;
        const alpha = home ? mix(0.2, 0.34, open) : open * 0.07;
        if (alpha > 0.02) this.#pen.circle(ring, outOf(span, degree) * ring.r, sheer(hex, alpha));
      }
    }
    const notes = strikes(song, thing.id);
    this.#contour(ring, notes, steps, span, hex, open);
    this.#choosing(frame, ring, thing, steps, hex, open);
    const mark = this.#marks(frame, ring, thing, span, open);
    for (const strike of notes) {
      this.#note(
        mark(strike),
        ring,
        strike,
        steps,
        rowOf(song, thing, span, strike),
        hex,
        open,
        head,
        () =>
          thing.kind === "follow"
            ? noteName(song, strike.degree, undefined, strike.alter)
            : `${["♭", "", "♯"][strike.alter + 1]}${((strike.degree % 7) + 7) % 7 + 1}`,
      );
    }
    this.#grips(song, ring, thing, span, notes, mark, hex);
    if (head !== undefined) this.#pen.hand(ring, head / steps, open);
    if (thing.kind === "phrase") {
      this.#handle(frame, thing.id, ring, hex, open);
      const followed = song.things.some((each) => each.kind === "follow" && each.phrase === thing.id);
      const empty = !thing.notes.length;
      this.#pen.hub(
        ring,
        hex,
        open,
        thing.name,
        empty
          ? "press to add a note"
          : followed
          ? `${counted(steps, "step")}, as written`
          : counted(steps, "step"),
      );
    } else {
      this.#pen.hub(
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
          this.#pen.arc(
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
          this.#pen.text(chordName(song, chord), middle, sheer(hex, open), 12.5, 600);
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
      const p = on(ring, strike.at / steps, outOf(span, strike.degree + strike.alter / 2));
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
    if (rim !== null) this.#pen.arc(ring, rim - 0.012, rim + 0.012, 0.978, sheer(INK, 0.5), wide * 0.5);
    if (slice) {
      const from = slice.from / steps, to = (slice.from + slice.long) / steps;
      this.#pen.wedge(ring, from, to, HUB, 0.955, sheer(hex, 0.09));
      this.#pen.arc(ring, from, to, 0.978, sheer(hex, 0.5), wide * 0.7);
      for (const edge of [from, to]) this.#bar(ring, edge, 0.978);
    }
    if (sweep) this.#pen.wedge(ring, sweep.from, sweep.to, sweep.inner, sweep.outer, sheer(INK, 0.13));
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
    this.#pen.arc(dial, low, DIAL_TURN / 2, 1, sheer("#0b1020", 0.7), 6);
    this.#pen.arc(dial, low, DIAL_TURN / 2, 1, sheer(INK, 0.24), 2);
    this.#pen.arc(dial, low, now, 1, sheer(INK, 0.95), 2.4);
    this.#bead(knobOf(ring, at, force), hex);
  }
  /** Across the end of a chosen note or stretch, for making it longer. */
  #bar(ring: Ring, turn: number, out: number) {
    const half = 8 / ring.r, from = on(ring, turn, out - half), to = on(ring, turn, out + half);
    this.#pen.line(from, to, "#0b1020", 7);
    this.#pen.line(from, to, INK, 3);
  }
  #bead(at: Point, hex: string) {
    this.#pen.disc(at, 5, "#0b1020");
    this.#pen.circle(at, 5, INK, 1.6);
    this.#pen.disc(at, 2, hex);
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
    const gone = passed(head, strike, steps), lit = gone !== null;
    const from = strike.at / steps, to = (strike.at + Math.min(strike.length, steps)) / steps;
    const alpha = mark.leaving ? 0.25 : 1;
    const shade = lit ? LIVE : hex;
    // A crowded ring gives each note less room, until you come closer.
    const room = Math.max(3.5, 1.8 * TAU * out * ring.r / steps);
    const size = mix(Math.max(1.6, ring.r * 0.045), Math.min(room, between(ring.r * 0.033, 6, 11)), open) *
      (0.72 + 0.4 * strike.force);
    const at = on(ring, from, out);
    if (to > from + 0.002) {
      this.#pen.arc(
        ring,
        from,
        to - Math.min(0.004, (to - from) / 5),
        out,
        sheer(shade, alpha * mix(0.62, 0.55, open)),
        mix(1.4, size * 0.62, open),
      );
    }
    const flare = lit ? 1 - 0.6 * gone : 0;
    if (open > 0.2 || lit) {
      this.#pen.glow(at, size * mix(2.4, 3.4, flare), shade, alpha * mix(0.3, 0.85, flare));
    }
    this.#pen.disc(at, size * (1 + flare * 0.25), sheer(shade, alpha));
    if (mark.chosen && !mark.dial) this.#pen.circle(at, size + 4, sheer(INK, alpha * 0.9), 1.4);
    if (open > 0.55 && steps <= 96 && !(mark.dial && mark.loudness)) {
      this.#pen.text(
        name(),
        on(ring, from, out + (mark.dial ? dialSize(ring) + 11 : size + 11) / ring.r),
        sheer(INK, alpha * (open - 0.55) * 1.9),
        11,
        600,
      );
    }
  }

  #loudness(ring: Ring, at: Point, force: number) {
    this.#pen.text(`${Math.round(force * 100)}`, { x: at.x, y: at.y - dialSize(ring) - 12 }, INK, 12.5, 600);
  }

  #chords(frame: Frame, ring: Ring, thing: Chords, hex: string, open: number, head?: number) {
    const { song, look } = frame;
    const steps = chordSteps(thing);
    const span = spanAt(look, song, thing);
    this.#clock(ring, steps, hex, open, false);
    // Too small to read, the chosen chord is all that matters.
    const others = look.near === thing.id && look.item !== null ? mix(0.3, 1, open) : 1;
    let at = 0;
    thing.chords.forEach((chord, index) => {
      const from = at / steps, to = (at + chord.steps) / steps;
      const live = passed(head, { at, length: chord.steps }) !== null;
      at += chord.steps;
      const chosen = look.near === thing.id && look.item === index;
      const shade = live ? LIVE : hex;
      if (chosen || live) this.#pen.wedge(ring, from, to, HUB, 0.985, sheer(shade, chosen ? 0.17 : 0.1));
      const gap = Math.min(mix(0.012, 0.006, open), (to - from) / 5);
      for (const tone of chordTones(chord)) {
        const root = (((tone - chord.root) % 7) + 7) % 7 === 0;
        this.#pen.arc(
          ring,
          from + gap,
          to - gap,
          outOf(span, tone),
          sheer(shade, (root ? 0.98 : 0.56) * (chosen ? 1 : others)),
          mix(chosen && root ? 3.4 : 1.8, root ? 8 : 5, open),
        );
      }
      if (open > 0.4) {
        this.#pen.line(on(ring, to, HUB + 0.02), on(ring, to, 1), sheer(hex, open * 0.5), 1.2);
        if (index < thing.chords.length - 1) this.#grip(on(ring, to, 1), hex, open);
        const middle = (from + to) / 2;
        this.#pen.text(chordName(song, chord), on(ring, middle, 1 - 17 / ring.r), sheer(INK, open), 15, 600);
        if (thing.chords.length <= 12) {
          this.#pen.text(
            chordNumeral(song, chord),
            on(ring, middle, HUB + 0.055),
            sheer(hex, open * 0.85),
            11.5,
            600,
          );
        }
      }
    });
    if (head !== undefined) this.#pen.hand(ring, head / steps, open);
    this.#handle(frame, thing.id, ring, hex, open);
    this.#pen.hub(
      ring,
      hex,
      open,
      thing.name,
      `${steps / STEPS_PER_BAR} ${steps === STEPS_PER_BAR ? "bar" : "bars"}`,
    );
  }

  #grip(at: Point, hex: string, alpha: number) {
    this.#pen.disc(at, 5, sheer("#0b1020", alpha));
    this.#pen.circle(at, 5, sheer(hex, alpha), 1.5);
  }

  #beat(frame: Frame, ring: Ring, id: Id, hex: string, open: number, head?: number) {
    const { song } = frame;
    const thing = get(song, id, "beat");
    const drums = get(song, thing.sound, "kit").sounds.map((id) => get(song, id).name);
    this.#clock(ring, thing.steps, hex, open);
    drums.forEach((_, index) => {
      const out = outOfPiece(drums.length, index);
      this.#pen.circle(ring, out * ring.r, sheer(hex, mix(0.18, 0.2, open)));
      if (open > 0.4) {
        for (let step = 0; step < thing.steps; step++) {
          this.#pen.disc(
            on(ring, step / thing.steps, out),
            step % STEPS_PER_BEAT ? 1.6 : 2.4,
            sheer(hex, open * 0.42),
          );
        }
      }
    });
    if (open > 0.4) this.#pen.rows(ring, drums, sheer("#dfe4f6", open * 0.7));
    this.#choosing(frame, ring, thing, thing.steps, hex, open);
    const span = spanAt(frame.look, song, thing), hits = strikes(song, thing.id);
    const mark = this.#marks(frame, ring, thing, span, open);
    for (const hit of hits) {
      const at = on(ring, hit.at / thing.steps, outOfPiece(drums.length, hit.piece));
      const gone = passed(head, { at: hit.at, length: FLASH }, thing.steps),
        flare = gone === null ? 0 : 1 - gone;
      const { chosen, dial, leaving } = mark(hit), alpha = leaving ? 0.25 : 1;
      const size = mix(ring.r * 0.055, between(ring.r * 0.04, 6, 13), open) * (0.6 + 0.55 * hit.force);
      if (open > 0.2 || flare) {
        this.#pen.glow(at, size * (2.6 + flare), flare ? LIVE : hex, alpha * (0.3 + flare * 0.5));
      }
      this.#pen.disc(at, size * (1 + flare * 0.3), sheer(flare ? LIVE : hex, alpha));
      if (chosen && !dial) this.#pen.circle(at, size + 4, sheer(INK, alpha * 0.9), 1.4);
    }
    this.#grips(song, ring, thing, span, hits, mark, hex);
    if (head !== undefined) this.#pen.hand(ring, head / thing.steps, open);
    this.#handle(frame, thing.id, ring, hex, open);
    this.#pen.hub(
      ring,
      hex,
      open,
      thing.name,
      thing.hits.length ? counted(thing.steps, "step") : "press to add a hit",
    );
  }

  #shape(frame: Frame, ring: Ring, thing: Shape, hex: string, open: number, head?: number) {
    this.#clock(ring, thing.steps, hex, open);
    this.#pen.circle(ring, loudOut(0) * ring.r, sheer(hex, mix(0.3, 0.22, open)));
    this.#pen.circle(ring, loudOut(1) * ring.r, sheer(hex, 0.12 * open));
    this.#line(ring, thing, whole(thing), hex, mix(0.22, 0.13, open), mix(1.3, 2.4, open));
    if (open > 0.4) {
      // The more corners a line has, the less each needs to stand out from it.
      const size = open * between(80 / thing.corners.length, 2.4, 4.5);
      thing.corners.forEach((_, i) => {
        const at = cornerOf(ring, thing, i);
        this.#pen.disc(at, size + 1.5, "#0b1020");
        this.#pen.disc(at, size, hex);
      });
    }
    if (head !== undefined) {
      this.#pen.hand(ring, head / thing.steps, open);
      const at = on(ring, head / thing.steps, loudOut(levelAt(thing, head)));
      this.#pen.glow(at, mix(7, 20, open), LIVE, 0.9);
      this.#pen.disc(at, mix(1.6, 5, open), LIVE);
    }
    this.#handle(frame, thing.id, ring, hex, open);
    const bars = thing.steps / STEPS_PER_BAR;
    const long = Number.isInteger(bars) ? counted(bars, "bar") : counted(thing.steps, "step");
    this.#pen.hub(ring, hex, open, thing.name, thing.moves.length ? long : "drop it on a sound");
  }

  /** A shape's line, filled down to where things rest. */
  #line(ring: Ring, shape: Shape, lane: Lane, hex: string, fill: number, wide: number) {
    const c = this.#c, line = lineOf(ring, shape, lane), rest = lane.out(0);
    c.beginPath();
    for (const p of line) c.lineTo(p.x, p.y);
    c.strokeStyle = sheer(hex, 0.95);
    c.lineWidth = wide;
    c.stroke();
    for (let i = 48; i >= 0; i--) {
      const p = on(ring, mix(lane.from, lane.to, i / 48), rest);
      c.lineTo(p.x, p.y);
    }
    c.closePath();
    c.fillStyle = sheer(hex, fill);
    c.fill();
  }

  #section(frame: Frame, ring: Ring, thing: Section, open: number, head?: number) {
    const { song, look, moment } = frame;
    const steps = thing.bars * STEPS_PER_BAR;
    const hex = colour(song, thing);
    if (open > 0.1) {
      for (let bar = 0; bar < thing.bars; bar++) {
        const turn = bar / thing.bars;
        this.#pen.line(on(ring, turn, HUB + 0.03), on(ring, turn, 1.025), sheer(hex, open * 0.36));
        if (bar) {
          this.#pen.text(
            `Bar ${bar + 1}`,
            on(ring, turn, 1 + 24 / ring.r),
            sheer("#cbd3ee", numbers(open)),
            11,
          );
        }
      }
    }
    const visit = look.near === thing.id && look.visit !== null ? song.visits[look.visit] : undefined;
    const now = moment.playing ? moment.spot?.visit : undefined;
    thing.parts.forEach((written, index) => {
      // The ring you're at shows what you'd change, and the others show what you hear.
      const part = partOn(written, look.near === thing.id ? visit : head !== undefined ? now : undefined);
      const { inner, outer } = band(thing.parts.length, index), middle = (inner + outer) / 2;
      const chosen = open > 0.5 && look.near === thing.id && look.item === index;
      const here = chosen ? stretchAt(part, look.bar) : -1;
      const quietly = head !== undefined && moment.parts ? !moment.parts.has(part.id) : part.silent;
      const dim = quietly ? 0.2 : 1;
      const changed = visit?.changes[part.id] !== undefined;
      const notes = partStrikes(song, thing, part), { low, high } = reach(notes);
      // Too small to tell one note from the next, a stretch is one mark.
      const small = TAU * ring.r * middle / steps < 0.4;
      let next = 0;
      for (const { index: stretch, from, to, plays } of passages(song, thing, part)) {
        const shade = plays ? colour(song, plays) : RESTING;
        const start = from / steps, end = Math.min(0.99999, to / steps);
        if (open > 0.3) {
          const lit = here === stretch
            ? 0.24
            : chosen
            ? 0.1
            : plays && look.hover === plays.id
            ? 0.14
            : 0.055;
          this.#pen.wedge(
            ring,
            start,
            end,
            inner,
            outer,
            sheer(shade, open * (plays || chosen ? lit : 0.02)),
          );
          if (chosen) {
            this.#pen.arc(ring, start, end, outer, sheer(shade, here === stretch ? 0.9 : 0.4), 1.2);
          }
          if (start) {
            this.#pen.line(on(ring, start, inner), on(ring, start, outer), sheer(INK, open * 0.5), 1.4);
          }
        }
        if (!plays) continue;
        if (small) {
          const height = (outer - inner) * ring.r * 0.5;
          this.#pen.arc(ring, start, end, middle, sheer(shade, dim * 0.6), Math.max(1, height));
          continue;
        }
        if (plays.kind === "shape") {
          const out = (height: number) => mix(inner + 0.012, outer - 0.012, height);
          const lane = { from: start, to: end, steps: to - from, out };
          this.#line(ring, plays, lane, shade, dim * 0.2, mix(1, 1.8, open) * (quietly ? 0.5 : 1));
          continue;
        }
        const lane = { ...ring, ...feelOf(song, plays, steps) };
        const played = head === undefined ? undefined : writtenAt(head, swingOf(song, plays));
        const quiet: { from: number; to: number; out: number }[] = [], loud: typeof quiet = [];
        for (; next < notes.length && notes[next]!.at < to; next++) {
          const { at, length, pitch, piece } = notes[next]!;
          // What goes past the end isn't drawn, so it doesn't come round.
          const live = !quietly && passed(played, { at, length }) !== null;
          (live ? loud : quiet).push({
            from: at / steps,
            to: Math.min(1, (at + Math.max(0.55, length * 0.9)) / steps),
            out: mix(inner + 0.012, outer - 0.012, (pitch + piece * 3 - low) / (high - low)),
          });
        }
        this.#pen.arcs(lane, quiet, sheer(shade, dim * 0.86), mix(1.2, 3, open));
        this.#pen.arcs(lane, loud, sheer(LIVE, dim), mix(1.2, 3, open));
      }
      if (open > 0.3 && changed) this.#pen.circle(ring, inner * ring.r, "#ffd27f", 1.6);
      if (chosen && look.bar) this.#mark(ring, look.bar / thing.bars, inner, outer);
      if (look.join?.onto === thing.id && look.join.slot?.part === index) {
        const { bar } = look.join.slot, after = part.stretches.find((each) => each.from > bar)?.from;
        const end = Math.min(0.99999, (after ?? thing.bars) / thing.bars);
        this.#pen.wedge(ring, bar / thing.bars, end, inner, outer, "#f4ead266");
        this.#mark(ring, bar / thing.bars, inner, outer);
      }
      if (open > 0.6 && part.silent) {
        this.#pen.text("silent here", on(ring, 0.5, (inner + outer) / 2), sheer("#dfe4f6", 0.7), 11, 600);
      }
    });
    if (head !== undefined) this.#pen.hand(ring, head / steps, open);
    this.#handle(frame, thing.id, ring, hex, open);
    this.#pen.hub(
      ring,
      hex,
      open,
      thing.name,
      thing.parts.length ? counted(thing.bars, "bar") : "bring something in",
    );
  }

  /** A bar in a part, where something could begin. */
  #mark(ring: Ring, turn: number, inner: number, outer: number) {
    this.#pen.line(on(ring, turn, inner), on(ring, turn, outer), "#f4ead2", 2.2);
    this.#pen.disc(on(ring, turn, outer), 3.4, "#f4ead2");
  }

  #core(frame: Frame, ring: Ring) {
    const { song, look, layout, moment } = frame;
    const open = layout.detail(ring.r);
    const total = lengthOf(song), bars = total / STEPS_PER_BAR;
    const lit = look.hover === CORE || look.join?.onto === CORE;
    this.#pen.plate(ring, "#f3e7c9", open, lit, moment.playing && moment.turn !== null);
    const all = spots(song);
    for (const { index, start, steps, section, visit } of all) {
      const from = start / total, to = from + steps / total;
      const gap = all.length > 1 ? Math.min(mix(0.012, 0.005, open), (to - from) / 6) : 0;
      const hex = colour(song, section);
      const live = moment.playing && moment.spot?.index === index;
      const chosen = open > 0.5 && look.near === CORE && look.item === index;
      this.#pen.wedge(
        ring,
        from + gap,
        to - gap,
        mix(0.6, 0.46, open),
        0.95,
        sheer(live ? LIVE : hex, chosen ? 0.34 : live ? 0.24 : mix(0.3, 0.15, open)),
      );
      if (open > 0.3) {
        section.parts.forEach((written, i) => {
          const part = partOn(written, visit);
          const out = mix(0.91, 0.5, (i + 0.5) / section.parts.length);
          const first = from + gap * 2.4, last = to - gap * 2.4;
          for (const passage of passages(song, section, part)) {
            if (!passage.plays) continue;
            this.#pen.arc(
              ring,
              mix(first, last, passage.from / steps),
              mix(first, last, passage.to / steps),
              out,
              sheer(colour(song, passage.plays), open * (part.silent ? 0.16 : 0.85)),
              part.silent ? 1 : 3.4,
            );
          }
          if (visit.changes[part.id]) this.#pen.disc(on(ring, from + gap * 3, out), 4, "#ffd27f");
        });
        this.#pen.around(
          section.name,
          ring,
          (from + to) / 2,
          (to - from) * TAU * ring.r,
          sheer(INK, open * 0.92),
        );
      }
    }
    if (moment.spot && moment.turn !== null && (moment.playing || moment.turn > 0)) {
      this.#pen.hand(ring, moment.turn, open);
    }
    this.#pen.hub(ring, "#f3e7c9", open, song.name, counted(bars, "bar"));
    const at = open < 0.4 && this.#beside(frame, ring);
    if (at) this.#pen.text("Core", at, sheer(INK, 0.86 * (1 - open * 2.5)), 13, 500, DISPLAY);
  }

  #joining({ look, layout }: Frame) {
    const ring = layout.ring(look.join!.onto);
    if (!ring) return;
    this.#pen.circle(ring, ring.r + 7, "#ffffffcc", 1.6);
    this.#says(look.join!.verb, { x: ring.x, y: ring.y - ring.r - 24 });
  }

  /** What letting go would do. */
  #says(verb: string, at: Point) {
    const c = this.#c;
    c.font = `600 13px ${PLAIN}`;
    const width = c.measureText(verb).width + 26;
    c.beginPath();
    c.roundRect(at.x - width / 2, at.y - 14, width, 28, 14);
    c.fillStyle = "#f4ead2";
    c.fill();
    this.#pen.text(verb, at, "#1b1a22", 13, 600);
  }
}

function same({ bead: { effect, from, to } }: Hung, other: Hung["bead"]): boolean {
  return effect === other.effect && from === other.from && to === other.to;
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
