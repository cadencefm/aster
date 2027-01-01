// The rings of sounds and what they're made from. Round is one note's life, or
// one turn of it for a wave, and out is always more: louder, brighter, higher.
import { faded } from "../song/fader.ts";
import { dialOf } from "../song/shape.ts";
import { heldBack } from "../sound/compressor.ts";
import { flatten } from "../sound/drive.ts";
import {
  clamp,
  type Compressor,
  type Drive,
  type Envelope,
  type Filter,
  find,
  get,
  type Kit,
  limits,
  type Making,
  runsIn,
  type Song,
  type Sound,
  type Wave,
} from "../song/model.ts";
import { notesThrough, type Sounding } from "../song/playing.ts";
import { colour, type Look, type Moment } from "./look.ts";
import { INK, LIVE, type Pen, sheer } from "./pen.ts";
import {
  brightOut,
  ceilingOut,
  edgeOut,
  flatTurn,
  heightAt,
  heldOut,
  HUB,
  LEVEL_OUT,
  lifeOf,
  lifeTurn,
  loudOut,
  loudTurn,
  mix,
  on,
  openest,
  outOfPiece,
  type Point,
  pushFor,
  type Ring,
  shapeAt,
  swingOut,
  THROUGH_OUT,
  waveAt,
} from "./ring.ts";
import { fromDb, inDb } from "../song/decibels.ts";

interface Scene {
  readonly pen: Pen;
  readonly song: Song;
  readonly look: Look;
  readonly moment: Moment;
  readonly ring: Ring;
  readonly hex: string;
  /** How much of itself the ring has room to show. */
  readonly open: number;
}

/** Points round a ring for a smooth line. */
const SLICES = 120;

export function drawVoicing(scene: Scene, thing: Sound | Kit | Making | Drive | Compressor): void {
  switch (thing.kind) {
    case "drive":
      return drive(scene, thing);
    case "compressor":
      return compressor(scene, thing);
    case "sound":
      return sound(scene, thing);
    case "kit":
      return kit(scene, thing);
    case "wave":
      return wave(scene, thing);
    case "noise":
      return noise(scene, thing.name);
    case "envelope":
      return envelope(scene, thing);
    case "filter":
      return filter(scene, thing);
  }
}

/** The first wave you hear in a sound, or in the sounds inside it. */
function firstWave(song: Song, { hears }: Sound): Wave | undefined {
  for (const { of } of hears) {
    const each = find(song, of), wave = each?.kind === "sound" ? firstWave(song, each) : each;
    if (wave?.kind === "wave") return wave;
  }
  return undefined;
}

/** That wave, in the middle of a ring too small for anything else. */
export function drawSource(
  pen: Pen,
  song: Song,
  sound: Sound,
  ring: Ring & { light: number },
  hex: string,
) {
  const first = firstWave(song, sound);
  if (first) across(pen, first, ring, ring.r * 0.62, sheer(hex, 0.8 * ring.light));
}

/** Two turns of a wave, laid out flat. */
function across({ c }: Pen, { shape }: Wave, at: Point, width: number, stroke: string) {
  c.beginPath();
  for (let i = 0; i <= 48; i++) {
    c.lineTo(at.x + (i / 48 - 0.5) * width, at.y - shapeAt(shape, i / 24) * width * 0.18);
  }
  c.strokeStyle = stroke;
  c.lineWidth = 1.4;
  c.stroke();
}

/** A line round a ring from one turn to another. */
function trace(
  { c }: Pen,
  ring: Ring,
  from: number,
  to: number,
  out: (turn: number) => number,
  slices = SLICES,
) {
  for (let i = 0; i <= slices; i++) {
    const turn = mix(from, to, i / slices), p = on(ring, turn, out(turn));
    c.lineTo(p.x, p.y);
  }
}

/** Every note going through a sound, or through every sound that uses a thing. */
function notes({ song, moment }: Scene, thing: Sound | Making): Sounding[] {
  if (!moment.playing) return [];
  return runsIn(song, thing.id).flatMap((id) => notesThrough(song, moment.struck, id));
}

function dots(
  { pen, ring, open }: Scene,
  notes: readonly Sounding[],
  life: Envelope,
  out: (turn: number) => number,
) {
  for (const { age, gate } of notes) {
    if (age > gate + life.tail) continue;
    const turn = lifeTurn(life, age, gate), p = on(ring, turn, out(turn));
    pen.glow(p, mix(6, 18, open), LIVE, 0.8);
    pen.disc(p, mix(1.8, 4.5, open), LIVE);
  }
}

/** A note's loudness, filling out from the middle as it goes round. */
function loudness({ pen, ring, hex, open }: Scene, life: Envelope) {
  const { c } = pen, { top, held, off, end } = lifeOf(life);
  c.beginPath();
  trace(pen, ring, 0, end, (turn) => loudOut(heightAt(life, turn)));
  trace(pen, ring, end, 0, () => loudOut(0));
  c.closePath();
  c.fillStyle = sheer(hex, mix(0.4, 0.24, open));
  c.fill();
  c.strokeStyle = sheer(hex, 0.95);
  c.lineWidth = mix(1.2, 2, open);
  c.stroke();
  if (open < 0.1) return;
  for (const turn of new Set([top, held, off, end])) {
    pen.line(on(ring, turn, HUB + 0.02), on(ring, turn, 1), sheer(hex, open * 0.22));
  }
  pen.arc(ring, end + 0.01, 0.99, loudOut(0), sheer(hex, open * 0.2), 1);
}

function lifeKnobs({ pen, ring, hex, open }: Scene, life: Envelope) {
  if (open < 0.5) return;
  const alpha = (open - 0.5) * 2, { top, held, end } = lifeOf(life);
  pen.knob(ring, top, loudOut(1), "Rise", hex, alpha);
  pen.knob(ring, held, loudOut(life.hold), life.hold > 0.001 ? "Hold" : "Fall", hex, alpha);
  pen.knob(ring, end, loudOut(0), "Tail", hex, alpha);
}

function sound(scene: Scene, thing: Sound) {
  const { pen, song, ring, hex, open } = scene, { c } = pen;
  const life = get(song, thing.loudness, "envelope"), { end } = lifeOf(life);
  loudness(scene, life);
  const last = thing.through.at(-1), through = last === undefined ? undefined : get(song, last, "filter");
  if (through && open > 0.1) {
    // Its own envelope can take longer or shorter, so line their ends up.
    const all = through.sweep ? lifeOf(get(song, through.sweep.by, "envelope")).end : end;
    const lift = scene.moment.lifts.get(through.id) ?? 0;
    c.beginPath();
    trace(pen, ring, 0, end, (turn) => edgeOut(song, through, turn * all / end, lift));
    c.strokeStyle = sheer(colour(song, through), open * 0.9);
    c.setLineDash([2, 6]);
    c.lineWidth = 2.2;
    c.stroke();
    c.setLineDash([]);
  }
  dots(scene, notes(scene, thing), life, (turn) => loudOut(heightAt(life, turn)));
  lifeKnobs(scene, life);
  if (through && open > 0.5) {
    pen.knob(ring, 0, brightOut(through.cutoff), "Bright", colour(song, through), (open - 0.5) * 2);
  }
  const first = firstWave(song, thing), count = thing.hears.length;
  pen.hub(
    ring,
    hex,
    open,
    thing.name,
    count > 1 ? `${count} layers` : first?.shape ?? "noise",
  );
  if (open > 0.6 && first) {
    across(pen, first, { x: ring.x, y: ring.y + ring.r * HUB * 0.62 }, 34, sheer(hex, 0.8));
  }
}

/** Each drum on its own circle, as wide as it is loud. */
function kit(scene: Scene, thing: Kit) {
  const { pen, song, moment, ring, hex, open } = scene, { c } = pen, count = thing.sounds.length;
  const half = Math.min(0.085, 0.16 / Math.max(1, count - 1));
  thing.sounds.forEach((id, i) => {
    const drum = get(song, id, "sound"), life = get(song, drum.loudness, "envelope");
    const out = outOfPiece(count, i), { end } = lifeOf(life);
    pen.circle(ring, out * ring.r, sheer(hex, mix(0.18, 0.24, open)));
    c.beginPath();
    trace(pen, ring, 0, end, (turn) => out + half * heightAt(life, turn));
    trace(pen, ring, end, 0, (turn) => out - half * heightAt(life, turn));
    c.closePath();
    c.fillStyle = sheer(hex, mix(0.75, 0.5, open));
    c.fill();
    if (moment.playing) {
      const heard = notesThrough(song, moment.struck, id);
      dots(scene, heard.filter(({ age }) => age < life.rise + life.fall), life, () => out);
    }
  });
  if (open > 0.4) pen.rows(ring, thing.sounds.map((id) => find(song, id)!.name), sheer(INK, open * 0.74));
  pen.hub(ring, hex, open, thing.name, `${count} ${count === 1 ? "drum" : "drums"}`);
}

function envelope(scene: Scene, thing: Envelope) {
  const { pen, ring, hex, open } = scene;
  loudness(scene, thing);
  dots(scene, notes(scene, thing), thing, (turn) => loudOut(heightAt(thing, turn)));
  lifeKnobs(scene, thing);
  pen.hub(ring, hex, open, thing.name, thing.hold > 0.001 ? "holds, then lets go" : "fades by itself");
}

function wave(scene: Scene, thing: Wave) {
  const { pen, song, look, ring, hex, open } = scene, { c } = pen;
  pen.circle(ring, swingOut(0) * ring.r, sheer(hex, mix(0.3, 0.2, open)));
  // The louder its notes are right now, the more it lights up.
  const loud = !scene.moment.playing ? 0 : Math.max(
    0,
    ...runsIn(song, thing.id).flatMap((id) => {
      const life = get(song, get(song, id, "sound").loudness, "envelope");
      return notesThrough(song, scene.moment.struck, id).filter(({ age, gate }) => age <= gate + life.tail)
        .map(({ age, gate }) => heightAt(life, lifeTurn(life, age, gate)));
    }),
  );
  c.beginPath();
  trace(pen, ring, 0, 1, (turn) => swingOut(waveAt(song, thing, turn)), Math.round(mix(160, 720, open)));
  c.lineJoin = "round";
  c.strokeStyle = sheer(hex, 0.95);
  c.lineWidth = mix(1.3, 2.4, open);
  c.stroke();
  if (loud > 0.01) {
    c.strokeStyle = sheer(LIVE, loud * 0.9);
    c.stroke();
  }
  if (open > 0.5 && look.near === thing.id) pen.grip(ring, hex, (open - 0.5) * 2);
  pen.hub(ring, hex, open, thing.name, times(thing.ratio));
}

/** How fast a wave goes, against the note that plays it. */
function times(ratio: number): string {
  if (ratio === 1) return "at the note";
  const shown = Number(ratio.toFixed(2));
  return ratio < 1 ? `${shown} of the note` : `${shown} times the note`;
}

function noise({ pen, ring, hex, open }: Scene, name: string) {
  const { c } = pen;
  let seed = 11;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  c.beginPath();
  trace(pen, ring, 0, 1, () => swingOut(random() * 2 - 1), Math.round(mix(60, 260, open)));
  c.closePath();
  c.strokeStyle = sheer(hex, mix(0.8, 0.7, open));
  c.lineWidth = mix(1, 1.3, open);
  c.stroke();
  pen.hub(ring, hex, open, name, "every pitch at once");
}

const passes: Readonly<Record<Filter["pass"], string>> = {
  low: "keeps what's below",
  high: "keeps what's above",
  band: "keeps what's around it",
};

/** What gets through is filled in. Its edge moves in and out as the envelope opens it. */
function filter(scene: Scene, thing: Filter) {
  const { pen, song, ring, hex, open } = scene, { c } = pen;
  // While a shape moves it, a fainter line stays where it rests.
  const lift = scene.moment.lifts.get(thing.id) ?? 0;
  const edge = (turn: number) => edgeOut(song, thing, turn, lift);
  if (lift && open > 0.3) {
    c.beginPath();
    trace(pen, ring, 0, 1, (turn) => edgeOut(song, thing, turn));
    c.closePath();
    c.strokeStyle = sheer(hex, open * 0.35);
    c.lineWidth = 1;
    c.stroke();
  }
  const wide = mix(0.1, 0.03, thing.peak);
  const inner = (turn: number) =>
    thing.pass === "low" ? HUB : thing.pass === "high" ? edge(turn) : edge(turn) - wide;
  const outer = (turn: number) =>
    thing.pass === "low" ? edge(turn) : thing.pass === "high" ? 0.99 : edge(turn) + wide;
  c.beginPath();
  trace(pen, ring, 0, 1, outer);
  trace(pen, ring, 1, 0, inner);
  c.closePath();
  c.fillStyle = sheer(hex, mix(0.34, 0.2, open));
  c.fill();
  c.beginPath();
  trace(pen, ring, 0, 1, edge);
  c.closePath();
  c.strokeStyle = sheer(hex, 0.95);
  // A sharper edge is a heavier line.
  c.lineWidth = mix(1.2, 2, open) + thing.peak * mix(1, 6, open);
  c.stroke();
  const life = thing.sweep && get(song, thing.sweep.by, "envelope");
  if (life) dots(scene, notes(scene, thing), life, edge);
  if (open > 0.5) {
    const alpha = (open - 0.5) * 2;
    pen.knob(ring, brightTurn(thing), brightOut(thing.cutoff), "Bright", hex, alpha);
    if (thing.sweep) {
      const turn = openest(song, thing);
      pen.knob(ring, turn, brightOut(thing.cutoff * 2 ** thing.sweep.octaves), "Opens to", hex, alpha);
    }
  }
  pen.hub(ring, hex, open, thing.name, passes[thing.pass]);
}

/** How loud what goes in is, round a drive's ring. The start is quiet and the end is as loud as it gets. */
const QUIET = limits.push[1];
/** How many times the wave goes up and down on the way. */
const WAVES = 18;

/** A wave that gets louder as it goes round, until it reaches the ceiling and goes flat. */
function drive({ pen, moment, ring, hex, open }: Scene, { id, name, push, edge, level }: Drive) {
  const loud = faded(level, moment.lifts.get(dialOf({ of: id, dial: "level" })) ?? 0);
  const { c } = pen, top = ceilingOut(loud) - LEVEL_OUT;
  const waves = open > 0.3 ? WAVES : 7, slices = waves * 24;
  // The wave is as it's pushed right now. The knob stays where you put it.
  const now = clamp(push + (moment.lifts.get(id) ?? 0), ...limits.push);
  const pushed = (turn: number) => fromDb(now - QUIET * (1 - turn)) * Math.sin(turn * waves * 2 * Math.PI);
  c.beginPath();
  trace(pen, ring, 0, 1, (turn) => LEVEL_OUT + top * flatten(pushed(turn), edge), slices);
  trace(pen, ring, 1, 0, () => LEVEL_OUT, slices);
  c.fillStyle = sheer(hex, mix(0.4, 0.24, open));
  c.fill();
  c.beginPath();
  trace(pen, ring, 0, 1, (turn) => LEVEL_OUT + top * flatten(pushed(turn), edge), slices);
  c.strokeStyle = sheer(hex, 0.95);
  c.lineWidth = mix(1, 1.8, open);
  c.stroke();
  if (open > 0.4) {
    const alpha = (open - 0.4) / 0.6;
    for (const out of [LEVEL_OUT + top, LEVEL_OUT - top]) {
      pen.circle(ring, ring.r * out, sheer(hex, 0.3 * alpha), 1);
    }
    pen.knob(ring, flatTurn(push), ceilingOut(level), "Goes flat", hex, alpha);
  }
  pen.hub(ring, hex, open, name, push < 0.25 ? "not pushed" : `pushed ${Math.round(push)} dB`);
}

/** Where a filter's own brightness is held, clear of the place it opens to. */
export const brightTurn = (filter: Filter): number => filter.sweep ? 0.97 : 0;

// Round is how loud what it goes by is, up to as loud as can be. In from the rim is
// how far that holds everything down, so the deeper the bite, the firmer it is.
function compressor({ pen, song, moment, ring, hex, open }: Scene, thing: Compressor) {
  const { c } = pen, { name, over, ratio, by } = thing;
  // The curve starts wherever a shape has moved it to. The knobs stay where you put them.
  const start = clamp(over + (moment.lifts.get(thing.id) ?? 0), ...limits.over);
  const outAt = (turn: number) => heldOut(heldBack(-pushFor(turn), { over: start, ratio }));
  const from = loudTurn(-48), to = loudTurn(0), slices = open > 0.3 ? SLICES : 40;
  c.beginPath();
  trace(pen, ring, from, to, outAt, slices);
  trace(pen, ring, to, from, () => THROUGH_OUT, slices);
  c.fillStyle = sheer(hex, mix(0.45, 0.24, open));
  c.fill();
  c.beginPath();
  trace(pen, ring, from, to, outAt, slices);
  c.strokeStyle = sheer(hex, 0.95);
  c.lineWidth = mix(1, 1.8, open);
  c.stroke();
  const press = moment.presses.get(thing.id);
  if (press && press.loud > 0.004) {
    // It takes a moment to catch up, so the light leaves the curve and comes back to it.
    const at = on(ring, loudTurn(inDb(press.loud)), heldOut(press.held));
    pen.glow(at, mix(8, 26, open), hex, 0.7);
    pen.disc(at, mix(1.8, 5, open), LIVE);
  }
  if (open > 0.4) {
    const alpha = (open - 0.4) / 0.6;
    pen.knob(ring, loudTurn(over), THROUGH_OUT, "Start", hex, alpha);
    pen.knob(ring, to, heldOut(heldBack(0, { over, ratio })), "Holds", hex, alpha);
  }
  pen.hub(
    ring,
    hex,
    open,
    name,
    by === undefined ? `${Math.round(ratio * 10) / 10} to 1` : `under ${find(song, by)!.name}`,
  );
}
