// Everything the sound engine needs to play something, worked out from the song.
import { drumOf, onlyThrough, stripOf, strips } from "./mixing.ts";
import {
  type Effect,
  find,
  get,
  type Id,
  isEffect,
  isMaterial,
  isPlayed,
  joined,
  limits,
  type Material,
  type Mix,
  once,
  type Part,
  partOn,
  playedBy,
  remixed,
  type Section,
  sections,
  type Shape,
  shapesOn,
  type Song,
  soundOf,
  speedOf,
  STEPS_PER_BAR,
  type Visit,
} from "./model.ts";
import { chordTones } from "./pitch.ts";
import { byItself, course, oncePlayed, type Playing } from "./playing.ts";
import { dialOf, levelAt } from "./shape.ts";
import { byTime, cycle, partStrikes, passages, type Strike, strikes } from "./strikes.ts";
import { heardAt, swingOf } from "./swing.ts";
import { spotsOf } from "./visits.ts";

interface Track {
  /** Stays the same between edits. Visits with the same mix share a track, so its effects carry on between them. */
  readonly key: string;
  /** Every visit it plays on, by a name that stays the same too, so a change can find the notes it's about. */
  readonly visits: readonly string[];
  readonly sound: Id;
  /** The strip it comes out on, by its place among them. Without one, it's only there to push a compressor. */
  readonly out: number | null;
  readonly level: number;
  readonly through: readonly Effect[];
}

/** A strip, with everything it needs to run. */
export interface Lane {
  readonly id: Id;
  readonly level: number;
  readonly side: number;
  readonly through: readonly Effect[];
  /** Whether you hear it, or only what it sends. */
  readonly direct: boolean;
  /** To lanes that come after this one. */
  readonly sends: readonly LaneSend[];
  /** Whether any shape moves its level, its side or a send. */
  readonly moved: boolean;
}

export interface LaneSend {
  readonly to: number;
  readonly level: number;
  /** What a shape moves it by. */
  readonly dial: string;
}

/** Where a note goes: a track, and which of its visits this is. */
interface Place {
  readonly track: number;
  readonly visit: number;
}

export interface Cue extends Place {
  readonly at: number;
  readonly length: number;
  readonly pitch: number;
  readonly force: number;
  readonly piece: number;
}

/** A shape moving things, from one step until another. It starts from its beginning. */
interface Ride {
  readonly from: number;
  readonly to: number;
  readonly shape: Shape;
  /** What it moves, by the names the engine keeps them under. */
  readonly moves: readonly { readonly dial: string; readonly by: number }[];
}

function ride(shape: Shape, from: number, to: number): Ride {
  return { from, to, shape, moves: shape.moves.map((move) => ({ dial: dialOf(move), by: move.by })) };
}

/**
 * How far shapes have moved each thing from where it rests at a step, by the names of what they move. What
 * moves the same thing adds up. At the very end they're still where they finished, so what's dying away stays
 * as they left it. Anything that asks often can have the answer put in a map it already has.
 */
export function liftsAt(
  { rides, steps }: Pick<Plan, "rides" | "steps">,
  step: number,
  into = new Map<string, number>(),
): Map<string, number> {
  const at = Math.min(step, steps - 1e-6);
  into.clear();
  for (const { from, to, shape, moves } of rides) {
    if (at < from || at >= to) continue;
    const height = levelAt(shape, (at - from) % shape.steps);
    for (const { dial, by } of moves) into.set(dial, (into.get(dial) ?? 0) + by * height);
  }
  return into;
}

interface Ear {
  readonly by: Id;
  readonly hears: readonly Id[];
}

export interface Plan {
  readonly steps: number;
  /** How many steps go by in a second. */
  readonly speed: number;
  readonly level: number;
  readonly lanes: readonly Lane[];
  readonly tracks: readonly Track[];
  readonly cues: readonly Cue[];
  readonly rides: readonly Ride[];
  /** Every compressor, for the engine to say how far each is holding things down. */
  readonly compressors: readonly Id[];
  /** What pushes them, and the sounds to listen to for each. A kit is all of its drums. */
  readonly ears: readonly Ear[];
}

/** About how many notes there are in one turn of a material. */
function notesIn(song: Song, material: Material): number {
  switch (material.kind) {
    case "phrase":
      return material.notes.length;
    case "beat":
      return material.hits.length;
    case "chords":
      return material.chords.reduce((sum, chord) => sum + chordTones(chord).length, 0);
    case "follow": {
      const tune = get(song, material.phrase, "phrase");
      return tune.notes.length * cycle(song, material) / tune.steps;
    }
    case "shape":
      return 0;
  }
}

/**
 * About how many notes there are to play at the most, whatever you play by itself. It never makes them, because
 * a small file can ask for billions. What stops partway counts as if it went on, and so does a part that's
 * silent, because you can still hear it alone.
 */
export const busiest = once((song: Song): number => {
  /** A shape is one thing to run however often it comes round. */
  const turns = (material: Material, steps: number) =>
    material.kind === "shape" ? 1 : Math.ceil(steps / cycle(song, material)) * notesIn(song, material);
  const notes = (playing: Playing) => {
    const { steps, sections, materials } = course(song, playing);
    const arranged = sections.flatMap(({ section, visit }) =>
      section.parts.flatMap((part) => passages(song, section, partOn(part, visit)))
    );
    return arranged.reduce((sum, { from, to, plays }) => sum + (plays ? turns(plays, to - from) : 0), 0) +
      materials.reduce((sum, { material }) => sum + turns(material, steps), 0);
  };
  const alone = song.things.filter((each) => each.kind === "section" || isMaterial(each));
  return alone.reduce((most, { id }) => Math.max(most, notes({ thing: id })), notes("song"));
});

/** How many effects there are to run at the most. Each strip has its own, and so does each track. */
const running = once((song: Song): number => {
  const tracks = new Map<string, number>();
  for (const section of sections(song)) {
    for (const visit of [undefined, ...spotsOf(song, section.id).map(({ visit }) => visit)]) {
      for (const written of section.parts) {
        const part = partOn(written, visit), count = part.through.length;
        const sounds = count ? playedBy(part).map((id) => get(song, id)).filter(isPlayed) : [];
        for (const id of sounds.map((each) => soundOf(song, each))) {
          const sound = get(song, id), pieces = sound.kind === "kit" ? [...sound.sounds.keys()] : [0];
          for (const piece of pieces) {
            const strip = stripOf(song, id, piece)?.id ?? "";
            tracks.set(joined(mixOf(section, written, visit), id, strip), count);
          }
        }
      }
    }
  }
  return strips(song).reduce((sum, { through }) => sum + through.length, 0) +
    tracks.values().reduce((sum, count) => sum + count, 0);
});

/** Visits with the same mix for a part share its tracks, so its effects carry on between them. */
const mixOf = ({ id }: Section, part: Part, visit?: Visit): string =>
  visit && remixed(part, visit) ? joined(id, part.id, visit.id) : joined(id, part.id);

/** Whether there's little enough in a song for a browser to play it. */
export const playable = (song: Song): boolean =>
  busiest(song) <= limits.plays && running(song) <= limits.running;

export function effects(song: Song, through: readonly Id[]): Effect[] {
  return through.map((id) => find(song, id)).filter((each) => each !== undefined).filter(isEffect);
}

/** A strike as it's heard. What swings is where it falls in the song, so a ring of five steps alternates. */
function cue({ at, length, pitch, force, piece }: Strike, start: number, swing: number, place: Place): Cue {
  const from = heardAt(start + at, swing);
  return { at: from, length: heardAt(start + at + length, swing) - from, pitch, force, piece, ...place };
}

/** Every strip, ready to run. */
const lanes = once((song: Song): readonly Lane[] => {
  const all = strips(song), at = new Map(all.map(({ id }, i) => [id, i]));
  return all.map(({ id, level, side, through, sends }) => ({
    id,
    level,
    side,
    through: effects(song, through),
    direct: true,
    sends: sends.map(({ to, level }) => ({
      to: at.get(to)!,
      level,
      dial: dialOf({ of: id, dial: { sends: to } }),
    })),
    moved: shapesOn(song, id).length > 0,
  }));
});

/** The most notes that can sound at once. */
export const VOICES = 64;

/** When more notes begin together than can sound, the loudest of them do. */
function loudest(cues: readonly Cue[], tracks: readonly Track[]): readonly Cue[] {
  const loud = ({ force, track }: Cue) => force * tracks[track]!.level;
  if (cues.every(({ at }, i) => cues[i + VOICES]?.at !== at)) return cues;
  return [...Map.groupBy(cues, ({ at }) => at).values()].flatMap((all) =>
    all.length > VOICES ? all.toSorted((a, b) => loud(b) - loud(a)).slice(0, VOICES) : all
  );
}

/** Working one out takes a while for a long song, and several ask for the same one. */
export const plan = oncePlayed((song, playing): Plan => {
  const tracks: Track[] = [];
  const cues: Cue[] = [], rides: Ride[] = [];
  const { strip: alone } = byItself(song, playing), { steps, sections, materials } = course(song, playing);
  const heard = alone && onlyThrough(song, alone.id);
  const compressors = song.things.filter((each) => each.kind === "compressor");
  const ears = [...new Set(compressors.flatMap(({ by }) => by ?? []))].map((by): Ear => {
    const thing = find(song, by);
    return { by, hears: thing?.kind === "kit" ? thing.sounds : [by] };
  });
  const pushing = new Set(ears.flatMap(({ hears }) => hears));
  const places = new Map<string, Place>(), outs = lanes(song).map(({ id }) => id);
  const known = new Map<string, { track: number; visits: string[] }>();
  /**
   * Where a hit or a note goes, unless nobody would hear what it does. Each track has one
   * sound and comes out on one strip, so a kit whose kick has a strip to itself needs two.
   */
  const placeFor = (
    { key, visit, level, through }: Mix & { key: string; visit: string },
    sound: Id,
    piece: number,
  ): Place | undefined => {
    const strip = stripOf(song, sound, piece), silent = heard && strip && !heard.has(strip.id);
    if (!strip || silent && !pushing.has(drumOf(song, sound, piece))) return undefined;
    const named = (from: string) => joined(from, sound, silent ? "" : strip.id);
    const already = places.get(named(visit));
    if (already) return already;
    let on = known.get(named(key));
    if (!on) {
      const visits: string[] = [], out = silent ? null : outs.indexOf(strip.id);
      const track = { key: named(key), visits, sound, out, level, through: effects(song, through) };
      known.set(named(key), on = { track: tracks.push(track) - 1, visits });
    }
    const place = { track: on.track, visit: on.visits.push(named(visit)) - 1 };
    places.set(named(visit), place);
    return place;
  };
  const lay = (section: Section, start: number, visit?: Song["visits"][number]) => {
    for (const written of section.parts) {
      const part = partOn(written, visit);
      if (part.silent) continue;
      const key = mixOf(section, written, visit);
      const mix = { ...part, key, visit: joined(section.id, part.id, ...visit ? [visit.id] : []) };
      for (const { from, to, plays } of passages(song, section, part)) {
        if (plays?.kind === "shape") rides.push(ride(plays, start + from, start + to));
      }
      for (const strike of partStrikes(song, section, part)) {
        const place = placeFor(mix, soundOf(song, strike.plays), strike.piece);
        if (place) cues.push(cue(strike, start, swingOf(song, strike.plays), place));
      }
    }
  };
  const layAlone = (material: Material, end: number, way: readonly Id[]) => {
    if (material.kind === "shape") return void rides.push(ride(material, 0, end));
    const key = joined("", material.id), mix = { key, visit: key, level: 1, through: way };
    const sound = soundOf(song, material);
    for (let start = 0; start < end; start += cycle(song, material)) {
      for (const strike of strikes(song, material.id)) {
        if (start + strike.at >= end) continue;
        const place = placeFor(mix, sound, strike.piece);
        if (place) cues.push(cue(strike, start, swingOf(song, material), place));
      }
    }
  };
  for (const { section, start, visit } of sections) lay(section, start, visit);
  for (const { material, through } of materials) layAlone(material, steps, through);
  // On the way to a return, all that's heard is what goes there.
  const mixed = lanes(song).map((lane) =>
    heard?.has(lane.id) && lane.id !== alone!.id
      ? { ...lane, direct: false, sends: lane.sends.filter(({ to }) => heard.has(outs[to]!)) }
      : lane
  );
  return {
    steps,
    speed: speedOf(song),
    level: song.level,
    lanes: mixed,
    tracks,
    cues: loudest(cues.sort(byTime), tracks),
    rides,
    compressors: compressors.map(({ id }) => id),
    ears,
  };
});

/** Where to start so you hear something: here if it's about to come in, or else the bar where it next does. */
export function soonest(song: Song, playing: Playing, from: number): number {
  const { tracks, cues: all } = plan(song, playing);
  const cues = all.filter(({ track }) => tracks[track]!.out !== null);
  const next = cues.find(({ at }) => at >= from) ?? cues[0];
  if (!next || next.at >= from && next.at - from < STEPS_PER_BAR) return from;
  return Math.floor(next.at / STEPS_PER_BAR) * STEPS_PER_BAR;
}
