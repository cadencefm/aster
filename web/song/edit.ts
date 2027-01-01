// Every change to a song. Each takes a song and returns a new one, so a gesture
// can try a change, compare it and let it go again.
import {
  type Beat,
  type Change,
  type Chord,
  type Chords,
  clamp,
  find,
  type Follow,
  get,
  type Hit,
  type Id,
  isEffect,
  isMaterial,
  limits,
  type Material,
  type Note,
  type Part,
  type PartId,
  partOf,
  partOn,
  type Phrase,
  playedBy,
  relinked,
  type Section,
  sections,
  type Song,
  STEPS_PER_BEAT,
  type Stretch,
  type Thing,
  type Visit,
} from "./model.ts";
import { addSound, copySound, isPart, neededBy, takeApart } from "./making.ts";
import { needsStrip, removeStrip } from "./mixing.ts";
import { entriesOf, keysOf } from "./records.ts";
import { glass, halo, kit, round } from "./sounds.ts";
import { usual } from "./ways.ts";
import { stretched } from "./shape.ts";
import { add, copyIn, fresh, type Made, prune, put, unnumbered } from "./things.ts";
import { spotsOf } from "./visits.ts";

/** What a song is called until someone names it. */
export const NEW = "New song";

/** Whether someone named this song. One that's still "New song 2" only has the name it started with. */
export const isNamed = ({ name }: Song): boolean => unnumbered(name) !== NEW;

export function emptySong(name = NEW): Song {
  return {
    name,
    tempo: 104,
    tonic: 2,
    scale: "major",
    swing: 0,
    level: 0.7,
    things: [],
    visits: [],
  };
}

export function setOctave(song: Song, id: Id, octave: number): Song {
  const thing = find(song, id);
  if (thing?.kind !== "phrase" && thing?.kind !== "chords") return song;
  return put(song, { ...thing, octave: octaves(octave) });
}
const octaves = (octave: number) => Math.round(clamp(octave, ...limits.octave));

/** A new material arrives with a sound, so nothing you make is silent by accident. */
export function addPhrase(song: Song, role: "tune" | "bass" = "tune"): Made {
  const made = addSound(song, role === "bass" ? round : glass);
  return add<Phrase>(made.song, "phrase", role === "bass" ? "Bass" : "Melody", (id, name) => ({
    kind: "phrase",
    id,
    name,
    steps: 16,
    octave: role === "bass" ? -2 : 0,
    notes: [],
    sound: made.id,
  }));
}

export function addChords(song: Song): Made {
  const made = addSound(song, halo);
  return add<Chords>(made.song, "chords", "Chords", (id, name) => ({
    kind: "chords",
    id,
    name,
    octave: -1,
    chords: [{ steps: 16, root: 0, seventh: false }],
    sound: made.id,
  }));
}

export function addBeat(song: Song): Made {
  const made = addSound(song, kit);
  return add<Beat>(made.song, "beat", "Beat", (id, name) => ({
    kind: "beat",
    id,
    name,
    steps: 16,
    hits: [],
    sound: made.id,
  }));
}

/** Hear a phrase through chords. Sections that played the phrase now play the result. */
export function follow(song: Song, phrase: Id, chords: Id): Made {
  const existing = song.things.find((each) => each.kind === "follow" && each.phrase === phrase);
  if (existing?.kind === "follow") return { song: put(song, { ...existing, chords }), id: existing.id };
  const a = get(song, phrase, "phrase"), b = get(song, chords, "chords");
  const made = add<Follow>(song, "follow", `${a.name} over ${b.name}`, (id, name) => ({
    kind: "follow",
    id,
    name,
    phrase,
    chords,
    how: "move",
  }));
  return { song: replay(made.song, phrase, made.id), id: made.id };
}

/** Swap what sections play, or leave a rest there. Each part's mix, its timing and its visits stay as they are. */
function replay(song: Song, from: Id, to: Id | null): Song {
  const swap = (all: readonly Stretch[]) =>
    all.map((each) => each.plays === from ? { ...each, plays: to } : each);
  let next = song;
  song.visits.forEach(({ section, changes }, index) => {
    for (const [part, { stretches }] of entriesOf(changes)) {
      if (stretches) next = putStretches(next, { section, part, visit: index }, swap(stretches));
    }
  });
  for (const { id: section, parts } of sections(song)) {
    for (const { id: part, stretches } of parts) {
      next = putStretches(next, { section, part }, swap(stretches));
    }
  }
  return next;
}

export function another(song: Song, id: Id): Made {
  const thing = get(song, id);
  if (thing.kind === "follow") {
    const copy = another(song, thing.phrase);
    return follow(copy.song, copy.id, thing.chords);
  }
  if (thing.kind === "sound" || thing.kind === "kit") return copySound(song, id);
  return copyIn(song, [thing]);
}

/** Something you bring in arrives as its strip has it, through whatever it goes through where it's played already. */
function arrives(song: Song, { id }: Material): Omit<Part, "id" | "stretches"> {
  return { level: 1, octave: 0, silent: false, through: usual(song, id) };
}

/** A section with nothing in it yet, played from a place in the song. */
function sectionAt(song: Song, index: number, bars: number): Made {
  const made = add<Section>(song, "section", "Section", (id, name) => ({
    kind: "section",
    id,
    name,
    bars,
    parts: [],
  }));
  return { song: visit(made.song, made.id, index), id: made.id };
}

export function addSection(song: Song): Made {
  return sectionAt(song, song.visits.length, 4);
}

/** What a section plays when you bring something in. A phrase that follows chords is played as it's heard. */
export function heardAs(song: Song, id: Id): Material {
  const followed = song.things.find((each) => each.kind === "follow" && each.phrase === id);
  const material = followed ?? find(song, id);
  if (!material || !isMaterial(material)) {
    throw new Error("Only a melody, chords, a beat or a shape can go in a section.");
  }
  return material;
}

/** Put a material in a section, from its start to its end. */
export function bringIn(song: Song, section: Id, plays: Id): Song {
  const into = get(song, section, "section"), material = heardAs(song, plays);
  if (into.parts.flatMap(playedBy).includes(material.id)) return song;
  if (into.parts.length >= limits.parts) throw new Error(`A section holds up to ${limits.parts} parts.`);
  const id = fresh(into.parts.map((part) => part.id), "part");
  return put(song, {
    ...into,
    parts: [...into.parts, { id, stretches: [{ from: 0, plays: material.id }], ...arrives(song, material) }],
  });
}

export type Role = "tune" | "bass" | "chords" | "beat";

/** The chords a section is built on: what it plays, or what something in it follows. */
export function chordsIn(song: Song, section: Id): Chords | undefined {
  const heard = get(song, section, "section").parts.flatMap(playedBy).map((id) => get(song, id));
  const own = heard.find((each) => each.kind === "chords");
  const followed = heard.find((each) => each.kind === "follow");
  return own ?? (followed && get(song, followed.chords, "chords"));
}

/** Something new for a section to play. A melody or a bass follows the section's chords, if it has any. */
export function addPart(song: Song, section: Id, role: Role): Made {
  const chords = chordsIn(song, section);
  let made = role === "chords" ? addChords(song) : role === "beat" ? addBeat(song) : addPhrase(song, role);
  if (chords && (role === "tune" || role === "bass")) made = follow(made.song, made.id, chords.id);
  return { song: bringIn(made.song, section, made.id), id: made.id };
}

/** Play a copy of something from the start of a bar, so it can change without the others. */
export function playOwn(song: Song, at: At, bar: number, of: Id): Made {
  const made = another(song, of);
  return { song: playFrom(made.song, at, bar, made.id), id: made.id };
}

/** A part of a section, everywhere the section plays or on one visit. */
export interface At {
  readonly section: Id;
  readonly part: PartId;
  readonly visit?: number | undefined;
}

function heardAt(song: Song, { section, part, visit }: At): { bars: number; stretches: readonly Stretch[] } {
  const into = get(song, section, "section"), written = partOf(into, part), { bars } = into;
  return { bars, stretches: partOn(written, visit === undefined ? undefined : song.visits[visit]).stretches };
}

/** Play something else from the start of a bar, or nothing. It lasts until the part's next stretch. */
export function playFrom(song: Song, at: At, bar: number, plays: Id | null): Song {
  const { bars, stretches } = heardAt(song, at);
  if (bar < 0 || bar >= bars) return song;
  const next: Stretch = { from: bar, plays: plays && heardAs(song, plays).id };
  const others = stretches.filter((each) => each.from !== bar);
  return putStretches(song, at, [...others, next].toSorted((a, b) => a.from - b.from));
}

/**
 * Start a stretch in another bar. It covers whatever it's moved over, so moved to
 * the end of its section it's gone.
 */
export function moveStretch(song: Song, at: At, index: number, bar: number): Song {
  const { bars, stretches } = heardAt(song, at);
  const from = clamp(Math.round(bar), 0, bars);
  return putStretches(song, at, [
    ...stretches.slice(0, index).filter((each) => each.from < from),
    ...(from < bars ? [{ ...stretches[index]!, from }] : []),
    ...stretches.slice(index + 1).filter((each) => each.from > from),
  ]);
}

/** Take a stretch out. What came before it plays on, and without one the next comes in at the start. */
export function removeStretch(song: Song, at: At, index: number): Song {
  const [first, ...rest] = heardAt(song, at).stretches.toSpliced(index, 1);
  return putStretches(song, at, first ? [{ ...first, from: 0 }, ...rest] : []);
}

const alike = (a: readonly Stretch[], b: readonly Stretch[]) =>
  a.length === b.length && a.every(({ from, plays }, i) => from === b[i]!.from && plays === b[i]!.plays);

/**
 * A part that no longer plays anything leaves its section. On one visit it's silent,
 * and what it plays there is up to the section again.
 */
function putStretches(song: Song, at: At, stretches: readonly Stretch[]): Song {
  const { section, part, visit } = at;
  if (alike(stretches, heardAt(song, at).stretches)) return song;
  const empty = stretches.every(({ plays }) => plays === null), into = get(song, section, "section");
  if (visit !== undefined) {
    const written = partOf(into, part).stretches;
    return changePart(
      song,
      section,
      part,
      empty ? { silent: true, stretches: written } : { stretches },
      visit,
    );
  }
  if (empty) return removePart(song, section, part);
  const parts = into.parts.map((each) => each.id === part ? { ...each, stretches } : each);
  return put(song, { ...into, parts });
}

export function visit(song: Song, section: Id, index: number): Song {
  if (song.visits.length >= limits.visits) throw new Error("This song can't get any longer.");
  const id = fresh(song.visits.map((each) => each.id), "visit");
  return { ...song, visits: song.visits.toSpliced(index, 0, { id, section, changes: {} }) };
}

/** Which visit comes after the last one to a section. If the song never goes there, that's a new one at the end. */
export const visitAfter = (song: Song, section: Id): number =>
  (spotsOf(song, section).at(-1)?.index ?? song.visits.length - 1) + 1;

/** A new section that begins with the same parts, for the song to move on to. */
export function andThen(song: Song, section: Id): Made {
  const made = another(song, section);
  return { song: visit(made.song, made.id, visitAfter(song, section)), id: made.id };
}

/** A new section as long as this one with nothing in it yet, for the song to move on to. */
export function andThenEmpty(song: Song, section: Id): Made {
  return sectionAt(song, visitAfter(song, section), get(song, section, "section").bars);
}

export function moveVisit(song: Song, from: number, to: number): Song {
  const goal = clamp(to, 0, song.visits.length - 1);
  return { ...song, visits: song.visits.toSpliced(from, 1).toSpliced(goal, 0, song.visits[from]!) };
}

export function removeVisit(song: Song, index: number): Song {
  return { ...song, visits: song.visits.toSpliced(index, 1) };
}

/**
 * Change a part everywhere its section plays, or on one visit. A visit only
 * keeps what differs, so a later change to the section still reaches it.
 */
export function changePart(song: Song, section: Id, part: PartId, to: Change, index?: number): Song {
  const into = get(song, section, "section");
  const change = {
    ...to,
    ...(to.level === undefined ? {} : { level: clamp(to.level, ...limits.level) }),
    ...(to.octave === undefined ? {} : { octave: octaves(to.octave) }),
  };
  const written = partOf(into, part);
  if (index === undefined) {
    const parts = into.parts.map((each) => each.id === part ? { ...each, ...change } : each);
    return put(song, { ...into, parts });
  }
  const at = song.visits[index]!;
  const wanted = { ...at.changes[part], ...change };
  const { stretches = written.stretches, through = written.through, ...rest } = wanted;
  const keys = keysOf(rest);
  const differs: Change = {
    ...Object.fromEntries(keys.filter((key) => rest[key] !== written[key]).map((key) => [key, rest[key]])),
    ...(alike(stretches, written.stretches) ? {} : { stretches }),
    ...(through.join() === written.through.join() ? {} : { through }),
  };
  const { [part]: _, ...others } = at.changes;
  const changes = Object.keys(differs).length ? { ...others, [part]: differs } : others;
  return { ...song, visits: song.visits.with(index, { ...at, changes }) };
}

function forget(visit: Visit, part: PartId): Visit {
  const { [part]: _, ...changes } = visit.changes;
  return { ...visit, changes };
}

export function removePart(song: Song, section: Id, part: PartId): Song {
  const into = get(song, section, "section");
  const next = put(song, { ...into, parts: into.parts.filter((each) => each.id !== part) });
  return { ...next, visits: next.visits.map((each) => each.section === section ? forget(each, part) : each) };
}

/** Everything goes on without it. */
function withoutEffect(song: Song, id: Id): Song {
  const off = <T extends { readonly through?: readonly Id[] }>(way: T): T =>
    way.through?.includes(id) ? { ...way, through: way.through.filter((each) => each !== id) } : way;
  const all = song.things.reduce(
    (next, each) =>
      each.kind === "section"
        ? put(next, { ...each, parts: each.parts.map(off) })
        : each.kind === "strip"
        ? put(next, off(each))
        : next,
    song,
  );
  // What a visit does differently can be the same again without it.
  return prune(song.visits.reduce((next, { section, changes }, index) =>
    entriesOf(changes).reduce(
      (next, [part, change]) => changePart(next, section, part, off(change), index),
      next,
    ), all));
}

/** Why something has to stay, in words, or null if you can remove it. */
export function mustStay(song: Song, thing: Thing): string | null {
  if (thing.kind === "strip") return needsStrip(song, thing);
  if (isPart(song, thing)) return neededBy(song, thing.id);
  return thing.kind === "sound" || thing.kind === "kit" ? "Something still plays through this." : null;
}

/** The same for any one of its chords. */
export function chordMustStay({ chords }: Chords): string | null {
  return chords.length < 2 ? "There has to be one chord to play." : null;
}

export function remove(song: Song, id: Id): Song {
  const thing = find(song, id);
  if (!thing) return song;
  if (isPart(song, thing)) return takeApart(song, id);
  if (isEffect(thing)) return withoutEffect(song, id);
  if (thing.kind === "strip") return removeStrip(song, id);
  const why = mustStay(song, thing);
  if (why !== null) throw new Error(why);
  let next = song;
  for (const each of song.things) {
    if (each.kind !== "follow") continue;
    if (each.id === id || each.chords === id) {
      next = replay(next, each.id, each.phrase);
      next = { ...next, things: next.things.filter((other) => other.id !== each.id) };
    } else if (each.phrase === id) next = remove(next, each.id);
  }
  next = replay(next, id, null);
  return prune({
    ...next,
    things: next.things.filter((other) => other.id !== id),
    visits: next.visits.filter((each) => each.section !== id),
  });
}

export function resize(song: Song, id: Id, length: number): Song {
  const thing = get(song, id);
  const steps = Math.round(clamp(length, ...limits.steps));
  switch (thing.kind) {
    case "phrase":
      return put(song, { ...thing, steps, notes: thing.notes.filter((note) => note.at < steps) });
    case "beat":
      return put(song, { ...thing, steps, hits: thing.hits.filter((hit) => hit.at < steps) });
    case "shape":
      return put(song, stretched(thing, Math.round(clamp(length, ...limits.shape))));
    case "section":
      return put(song, { ...thing, bars: Math.round(clamp(length, ...limits.bars)) });
    case "chords": {
      const before = thing.chords.slice(0, -1).reduce((sum, chord) => sum + chord.steps, 0);
      const last = { ...thing.chords.at(-1)!, steps: Math.max(1, steps - before) };
      return put(song, { ...thing, chords: thing.chords.with(-1, last) });
    }
    default:
      return song;
  }
}

function tidy(note: Note, steps: number): Note {
  return {
    at: Math.round(clamp(note.at, 0, steps - 1)),
    degree: Math.round(clamp(note.degree, ...limits.degree)),
    ...(note.alter ? { alter: note.alter } : {}),
    length: clamp(note.length, 0.25, limits.steps[1]),
    force: clamp(note.force, 0.05, 1),
  };
}

export function addNote(song: Song, id: Id, note: Note): { song: Song; index: number } {
  const phrase = get(song, id, "phrase");
  if (phrase.notes.length >= limits.notes) throw new Error("This melody can't hold any more notes.");
  return {
    song: put(song, { ...phrase, notes: [...phrase.notes, tidy(note, phrase.steps)] }),
    index: phrase.notes.length,
  };
}

export function changeNote(song: Song, id: Id, index: number, change: Partial<Note>): Song {
  const phrase = get(song, id, "phrase");
  const note = tidy({ ...phrase.notes[index]!, ...change }, phrase.steps);
  return put(song, { ...phrase, notes: phrase.notes.with(index, note) });
}

/** Put notes half a step above or below their degree, or back in the key. */
export function alter(song: Song, id: Id, notes: readonly number[], by: 1 | 0 | -1): Song {
  const phrase = get(song, id, "phrase"), picked = new Set(notes);
  return put(song, {
    ...phrase,
    notes: phrase.notes.map(({ alter: _, ...note }, index) =>
      picked.has(index) ? (by ? { ...note, alter: by } : note) : phrase.notes[index]!
    ),
  });
}

/** A change to several notes or hits at once, and where they are in the list afterwards. */
export interface Moved {
  readonly song: Song;
  readonly notes: readonly number[];
}

interface Shift {
  readonly steps?: number;
  /** Degrees for notes, drums for hits. */
  readonly up?: number;
  readonly longer?: number;
  readonly louder?: number;
}

/**
 * Change notes or hits together. They go round past the top, and stop when the
 * first of them can't go any higher or lower, so they keep their shape. A hit
 * that lands on another takes its place.
 */
export function shift(song: Song, id: Id, notes: readonly number[], by: Shift): Moved {
  const thing = writing(song, id), picked = new Set(notes);
  const { steps = 0, longer = 0, louder = 0 } = by;
  const together = (rows: readonly number[], [low, high]: readonly [number, number]) =>
    clamp(by.up ?? 0, low - Math.min(...rows), high - Math.max(...rows));
  const later = (at: number) => (((at + steps) % thing.steps) + thing.steps) % thing.steps;
  if (!notes.length) return { song, notes };
  if (thing.kind === "phrase") {
    const up = together(notes.map((index) => thing.notes[index]!.degree), limits.degree);
    if (!steps && !up && !longer && !louder) return { song, notes };
    const change = (note: Note) =>
      tidy({
        ...note,
        at: later(note.at),
        degree: note.degree + up,
        length: longer ? Math.max(1, note.length + longer) : note.length,
        force: note.force + louder,
      }, thing.steps);
    return {
      song: put(song, {
        ...thing,
        notes: thing.notes.map((note, index) => picked.has(index) ? change(note) : note),
      }),
      notes,
    };
  }
  const drums = get(song, thing.sound, "kit").sounds.length;
  const up = together(notes.map((index) => thing.hits[index]!.piece), [0, drums - 1]);
  if (!steps && !up && !louder) return { song, notes };
  const cell = (hit: Hit) => `${hit.piece} ${hit.at}`;
  const moved = thing.hits.map((hit, index) =>
    picked.has(index)
      ? { at: later(hit.at), piece: hit.piece + up, force: clamp(hit.force + louder, 0.05, 1) }
      : hit
  );
  const taken = new Set(notes.map((index) => cell(moved[index]!)));
  const stays = moved.map((hit, index) => picked.has(index) || !taken.has(cell(hit)));
  const place = (index: number) => stays.slice(0, index).filter(Boolean).length;
  return {
    song: put(song, { ...thing, hits: moved.filter((_, index) => stays[index]) }),
    notes: notes.map(place),
  };
}

function writing(song: Song, id: Id): Phrase | Beat {
  const thing = find(song, id);
  if (thing?.kind !== "phrase" && thing?.kind !== "beat") throw new Error(`${id} has no notes of its own.`);
  return thing;
}

export function takeOut(song: Song, id: Id, notes: readonly number[]): Song {
  const thing = writing(song, id), gone = new Set(notes);
  const left = <T>(list: readonly T[]) => list.filter((_, index) => !gone.has(index));
  return put(
    song,
    thing.kind === "phrase" ? { ...thing, notes: left(thing.notes) } : { ...thing, hits: left(thing.hits) },
  );
}

/**
 * Play these again straight after themselves. How long they last is counted in
 * whole beats unless you say. Repeating everything doubles the round. Anything
 * else that would run past the end returns null.
 */
export function again(song: Song, id: Id, notes: readonly number[], long?: number): Moved | null {
  const thing = writing(song, id), list = thing.kind === "phrase" ? thing.notes : thing.hits;
  if (!notes.length) return null;
  const picked = notes.map((index) => list[index]!);
  const ends = picked.map((each) => each.at + ("length" in each ? each.length : 1));
  const from = Math.floor(Math.min(...picked.map((each) => each.at)) / STEPS_PER_BEAT) * STEPS_PER_BEAT;
  const to = Math.ceil(Math.max(...ends) / STEPS_PER_BEAT) * STEPS_PER_BEAT;
  let by = long ?? Math.min(to - from, thing.steps), { steps } = thing;
  if (picked.some((each) => each.at + by >= steps) || by + by > steps) {
    if (notes.length < list.length || steps * 2 > limits.steps[1]) return null;
    by = steps;
    steps *= 2;
  }
  const row = (each: Note | Hit) => "degree" in each ? each.degree : each.piece, where: number[] = [];
  const further = <T extends Note | Hit>(list: readonly T[]): T[] => {
    const next = [...list];
    for (const index of notes) {
      const each = list[index]!,
        already = next.findIndex((other) => other.at === each.at + by && row(other) === row(each));
      where.push(already < 0 ? next.push({ ...each, at: each.at + by }) - 1 : already);
    }
    if (next.length > limits.notes) throw new Error("There's no room for any more notes here.");
    return next;
  };
  return {
    song: put(
      song,
      thing.kind === "phrase"
        ? { ...thing, steps, notes: further(thing.notes) }
        : { ...thing, steps, hits: further(thing.hits) },
    ),
    notes: where,
  };
}

/** A new thing with only these notes or hits. It keeps their places, so the two still line up. */
export function apartFrom(song: Song, id: Id, notes: readonly number[]): Made {
  const made = another(song, id), thing = get(made.song, made.id);
  const into = thing.kind === "follow" ? thing.phrase : made.id;
  const written = writing(made.song, into), list = written.kind === "phrase" ? written.notes : written.hits;
  const others = list.map((_, index) => index).filter((index) => !notes.includes(index));
  return { song: takeOut(made.song, into, others), id: made.id };
}

export function setHit(song: Song, id: Id, piece: number, at: number, on: boolean, force = 0.8): Song {
  const beat = get(song, id, "beat");
  const others = beat.hits.filter((hit) => hit.piece !== piece || hit.at !== at);
  if (on && others.length >= limits.notes) throw new Error("This beat can't hold any more hits.");
  return put(song, { ...beat, hits: on ? [...others, { at, piece, force }] : others });
}

export function changeChord(song: Song, id: Id, index: number, change: Partial<Chord>): Song {
  const chords = get(song, id, "chords");
  const chord = { ...chords.chords[index]!, ...change };
  return put(song, {
    ...chords,
    chords: chords.chords.with(index, { ...chord, root: Math.round(clamp(chord.root, ...limits.root)) }),
  });
}

/** Somewhere worth going from each root: home, six, four, five and home again. */
const onward: Readonly<Record<number, number>> = { 0: -2, [-2]: 3, 3: -3, [-3]: 0, 1: -3, 2: 3, [-1]: 0 };

/** Another chord after this one. Without a root it goes somewhere worth going. */
export function addChord(song: Song, id: Id, after: number, root?: number): Song {
  const chords = get(song, id, "chords");
  const from = chords.chords[after]!;
  const total = chords.chords.reduce((sum, chord) => sum + chord.steps, 0);
  if (chords.chords.length >= limits.chords || total + from.steps > limits.steps[1]) {
    throw new Error("These chords can't get any longer.");
  }
  return put(song, {
    ...chords,
    chords: chords.chords.toSpliced(after + 1, 0, { ...from, root: root ?? onward[from.root] ?? 0 }),
  });
}

export function splitChord(song: Song, id: Id, index: number): Song {
  const chords = get(song, id, "chords");
  const from = chords.chords[index]!;
  if (from.steps < 2) throw new Error("This chord is as short as it gets.");
  const half = Math.ceil(from.steps / 2);
  return put(song, {
    ...chords,
    chords: chords.chords.toSpliced(index, 1, { ...from, steps: half }, {
      ...from,
      steps: from.steps - half,
    }),
  });
}

export function removeChord(song: Song, id: Id, index: number): Song {
  const chords = get(song, id, "chords"), why = chordMustStay(chords);
  if (why !== null) throw new Error(why);
  return put(song, { ...chords, chords: chords.chords.toSpliced(index, 1) });
}

/** Move the line between two chords. The round keeps its length. */
export function moveChange(song: Song, id: Id, index: number, by: number): Song {
  const chords = get(song, id, "chords");
  const before = chords.chords[index]!, after = chords.chords[index + 1]!;
  const shift = Math.round(clamp(by, 1 - before.steps, after.steps - 1));
  return put(song, {
    ...chords,
    chords: chords.chords.with(index, { ...before, steps: before.steps + shift })
      .with(index + 1, { ...after, steps: after.steps - shift }),
  });
}

export function setHow(song: Song, id: Id, how: Follow["how"]): Song {
  return put(song, { ...get(song, id, "follow"), how });
}

/** Give a material its own copy of a sound it shares, or a kit its own copy of a drum. */
export function ownSound(song: Song, sound: Id, user: Id): Made {
  const made = copySound(song, sound);
  const link = (id: Id) => id === sound ? made.id : id;
  return { song: put(made.song, relinked(get(song, user), link)), id: made.id };
}

export function playThrough(song: Song, material: Id, sound: Id): Song {
  const thing = get(song, material);
  if (thing.kind === "follow") return playThrough(song, thing.phrase, sound);
  if (thing.kind !== "phrase" && thing.kind !== "chords" && thing.kind !== "beat") return song;
  return prune(put(song, { ...thing, sound }));
}
