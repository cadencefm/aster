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
  isMaterial,
  limits,
  type Material,
  type Note,
  type Part,
  type Phrase,
  type Section,
  type Song,
  type Sound,
  soundOf,
  type Stage,
  STEPS_PER_BEAT,
  type Thing,
  type Visit,
} from "./model.ts";
import { type Preset, preset } from "./sounds.ts";

export interface Made {
  readonly song: Song;
  readonly id: Id;
}

export function emptySong(name = "New song"): Song {
  return {
    name,
    tempo: 104,
    tonic: 2,
    scale: "major",
    level: 0.7,
    room: 2.4,
    echo: 3,
    things: [],
    visits: [],
  };
}

/** The first unused id with this prefix. Ids are never shown. */
function fresh(taken: Iterable<Id>, prefix: string): Id {
  const used = new Set(taken);
  for (let n = 1;; n++) if (!used.has(`${prefix}${n}`)) return `${prefix}${n}`;
}

function named(song: Song, base: string): string {
  const stem = base.replace(/ \d+$/, "");
  const taken = new Set(song.things.map((thing) => thing.name));
  if (!taken.has(stem)) return stem;
  for (let n = 2;; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

function put(song: Song, thing: Thing): Song {
  const at = song.things.findIndex((each) => each.id === thing.id);
  if (at < 0) {
    if (song.things.length >= limits.things) throw new Error("This song can't hold any more.");
    return { ...song, things: [...song.things, thing] };
  }
  return { ...song, things: song.things.with(at, thing) };
}

function add<T extends Thing>(
  song: Song,
  kind: T["kind"],
  name: string,
  make: (id: Id, name: string) => T,
): Made {
  const id = fresh(song.things.map((thing) => thing.id), kind);
  return { song: put(song, make(id, named(song, name))), id };
}

export function rename(song: Song, id: Id, name: string): Song {
  const clean = name.trim().slice(0, limits.name);
  return clean ? put(song, { ...find(song, id)!, name: clean }) : song;
}

export function setOctave(song: Song, id: Id, octave: number): Song {
  const thing = find(song, id);
  if (thing?.kind !== "phrase" && thing?.kind !== "chords") return song;
  return put(song, { ...thing, octave: Math.round(clamp(octave, ...limits.octave)) });
}

function addSound(song: Song, from: Preset): Made {
  return add<Sound>(
    song,
    "sound",
    from.name,
    (id, name) => ({ kind: "sound", id, name, pieces: from.pieces }),
  );
}

/** A new material arrives with a sound, so nothing you make is silent by accident. */
export function addPhrase(song: Song, role: "tune" | "bass" = "tune"): Made {
  const made = addSound(song, preset(role === "bass" ? "Round" : "Glass"));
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
  const made = addSound(song, preset("Halo"));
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
  const made = addSound(song, preset("Kit"));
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

/** Swap what sections play, leaving each part's mix and its visits alone. */
function replay(song: Song, from: Id, to: Id): Song {
  return {
    ...song,
    things: song.things.map((thing) =>
      thing.kind === "section" && thing.parts.some((part) => part.plays === from)
        ? { ...thing, parts: thing.parts.map((part) => part.plays === from ? { ...part, plays: to } : part) }
        : thing
    ),
  };
}

export function another(song: Song, id: Id): Made {
  const thing = find(song, id)!;
  if (thing.kind === "follow") {
    const copy = another(song, thing.phrase);
    return follow(copy.song, copy.id, thing.chords);
  }
  return add<Thing>(
    song,
    thing.kind,
    thing.name,
    (fresh, name) => ({ ...thing, id: fresh, name }) as Thing,
  );
}

function mixFor(song: Song, material: Material): Omit<Part, "id" | "plays"> {
  const quiet = { side: 0, octave: 0, silent: false };
  if (material.kind === "beat") return { level: 0.8, room: 0.06, echo: 0, ...quiet };
  if (material.kind === "chords") return { level: 0.6, room: 0.4, echo: 0, ...quiet };
  const phrase = material.kind === "follow" ? get(song, material.phrase, "phrase") : material;
  return phrase.octave < 0
    ? { level: 0.75, room: 0.03, echo: 0, ...quiet }
    : { level: 0.65, room: 0.3, echo: 0.24, ...quiet };
}

export function addSection(song: Song): Made {
  const made = add<Section>(song, "section", "Section", (id, name) => ({
    kind: "section",
    id,
    name,
    bars: 4,
    parts: [],
  }));
  return { song: visit(made.song, made.id, song.visits.length), id: made.id };
}

/** Put a material in a section. A phrase that follows chords goes in as it's heard. */
export function bringIn(song: Song, section: Id, plays: Id): Song {
  const into = get(song, section, "section");
  const followed = song.things.find((each) => each.kind === "follow" && each.phrase === plays);
  const material = followed ?? find(song, plays);
  if (!material || !isMaterial(material)) {
    throw new Error("Only a melody, chords or a beat can go in a section.");
  }
  if (into.parts.some((part) => part.plays === material.id)) return song;
  if (into.parts.length >= limits.parts) throw new Error(`A section holds up to ${limits.parts} parts.`);
  const id = fresh(into.parts.map((part) => part.id), "part");
  return put(song, {
    ...into,
    parts: [...into.parts, { id, plays: material.id, ...mixFor(song, material) }],
  });
}

export function visit(song: Song, section: Id, index: number): Song {
  if (song.visits.length >= limits.visits) throw new Error("This song can't get any longer.");
  const id = fresh(song.visits.map((each) => each.id), "visit");
  return { ...song, visits: song.visits.toSpliced(index, 0, { id, section, changes: {} }) };
}

/** A new section that begins with the same parts, for the song to move on to. */
export function andThen(song: Song, section: Id): Made {
  const made = another(song, section);
  const last = song.visits.findLastIndex((each) => each.section === section);
  return { song: visit(made.song, made.id, last + 1), id: made.id };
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
export function changePart(song: Song, section: Id, part: Id, change: Change, index?: number): Song {
  const into = get(song, section, "section");
  const written = into.parts.find((each) => each.id === part)!;
  if (index === undefined) {
    const parts = into.parts.map((each) => each.id === part ? { ...each, ...change } : each);
    return put(song, { ...into, parts });
  }
  const at = song.visits[index]!;
  const wanted = { ...at.changes[part], ...change };
  const differs = Object.fromEntries(
    Object.entries(wanted).filter(([key, value]) => written[key as keyof Change] !== value),
  ) as Change;
  const { [part]: _, ...others } = at.changes;
  const changes = Object.keys(differs).length ? { ...others, [part]: differs } : others;
  return { ...song, visits: song.visits.with(index, { ...at, changes }) };
}

export function mixPart(
  song: Song,
  section: Id,
  part: Id,
  mix: Partial<Pick<Part, "level" | "side" | "room" | "echo">>,
): Song {
  const into = get(song, section, "section");
  return put(song, {
    ...into,
    parts: into.parts.map((each) => each.id === part ? { ...each, ...mix } : each),
  });
}

function forget(visit: Visit, part: Id): Visit {
  const { [part]: _, ...changes } = visit.changes;
  return { ...visit, changes };
}

export function removePart(song: Song, section: Id, part: Id): Song {
  const into = get(song, section, "section");
  const next = put(song, { ...into, parts: into.parts.filter((each) => each.id !== part) });
  return { ...next, visits: next.visits.map((each) => each.section === section ? forget(each, part) : each) };
}

/** Sounds arrive with what they play, and leave with the last thing that used them. */
function prune(song: Song): Song {
  const used = new Set(song.things.filter(isMaterial).map((each) => soundOf(song, each)));
  return { ...song, things: song.things.filter((thing) => thing.kind !== "sound" || used.has(thing.id)) };
}

export function remove(song: Song, id: Id): Song {
  const thing = find(song, id);
  if (!thing) return song;
  if (thing.kind === "sound") throw new Error("Something still plays through this sound.");
  let next = song;
  for (const each of song.things) {
    if (each.kind !== "follow") continue;
    if (each.id === id || each.chords === id) {
      next = replay(next, each.id, each.phrase);
      next = { ...next, things: next.things.filter((other) => other.id !== each.id) };
    } else if (each.phrase === id) next = remove(next, each.id);
  }
  for (const each of next.things) {
    if (each.kind !== "section") continue;
    for (const part of each.parts) if (part.plays === id) next = removePart(next, each.id, part.id);
  }
  return prune({
    ...next,
    things: next.things.filter((other) => other.id !== id),
    visits: next.visits.filter((each) => each.section !== id),
  });
}

export function resize(song: Song, id: Id, length: number): Song {
  const thing = find(song, id)!;
  const steps = Math.round(clamp(length, ...limits.steps));
  switch (thing.kind) {
    case "phrase":
      return put(song, { ...thing, steps, notes: thing.notes.filter((note) => note.at < steps) });
    case "beat":
      return put(song, { ...thing, steps, hits: thing.hits.filter((hit) => hit.at < steps) });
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

/** A change to several notes or hits at once, and where they are in the list afterwards. */
export interface Moved {
  readonly song: Song;
  readonly notes: readonly number[];
}

export interface Shift {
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
  const drums = get(song, thing.sound, "sound").pieces.length;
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
  const row = (each: Note | Hit) => "degree" in each ? each.degree : each.piece;
  const next = [...list], where: number[] = [];
  for (const each of picked) {
    const already = next.findIndex((other) => other.at === each.at + by && row(other) === row(each));
    where.push(already < 0 ? next.push({ ...each, at: each.at + by }) - 1 : already);
  }
  if (next.length > limits.notes) throw new Error("There's no room for any more notes here.");
  return {
    song: put(
      song,
      thing.kind === "phrase"
        ? { ...thing, steps, notes: next as Note[] }
        : { ...thing, steps, hits: next as Hit[] },
    ),
    notes: where,
  };
}

/** A new thing with only these notes or hits. It keeps their places, so the two still line up. */
export function apartFrom(song: Song, id: Id, notes: readonly number[]): Made {
  const made = another(song, id), thing = find(made.song, made.id)!;
  const into = thing.kind === "follow" ? thing.phrase : made.id;
  const written = writing(made.song, into), list = written.kind === "phrase" ? written.notes : written.hits;
  const others = list.map((_, index) => index).filter((index) => !notes.includes(index));
  return { song: takeOut(made.song, into, others), id: made.id };
}

export function setHit(song: Song, id: Id, piece: number, at: number, on: boolean, force = 0.8): Song {
  const beat = get(song, id, "beat");
  const others = beat.hits.filter((hit) => hit.piece !== piece || hit.at !== at);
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
  const chords = get(song, id, "chords");
  return chords.chords.length > 1
    ? put(song, { ...chords, chords: chords.chords.toSpliced(index, 1) })
    : song;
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

export function changeStage<K extends Stage["kind"]>(
  song: Song,
  id: Id,
  piece: number,
  index: number,
  kind: K,
  change: Partial<Extract<Stage, { kind: K }>>,
): Song {
  const sound = get(song, id, "sound");
  const from = sound.pieces[piece]!;
  const stage = from.patch.stages[index];
  if (stage?.kind !== kind) return song;
  const stages = from.patch.stages.with(index, { ...stage, ...change } as Stage);
  const pieces = sound.pieces.with(piece, { ...from, patch: { ...from.patch, stages } });
  return put(song, { ...sound, pieces });
}

export function setSound(song: Song, id: Id, to: Preset): Song {
  const sound = get(song, id, "sound");
  const others = { ...song, things: song.things.filter((each) => each.id !== id) };
  return put(song, { ...sound, name: named(others, to.name), pieces: to.pieces });
}

/** Give one material its own copy of a sound it shares. */
export function ownSound(song: Song, material: Id): Made {
  const thing = find(song, material)!;
  if (!isMaterial(thing)) throw new Error("Only something that plays can have its own sound.");
  const player = thing.kind === "follow" ? get(song, thing.phrase, "phrase") : thing;
  const sound = get(song, player.sound, "sound");
  const made = another(song, sound.id);
  return { song: put(made.song, { ...player, sound: made.id }), id: made.id };
}

export function playThrough(song: Song, material: Id, sound: Id): Song {
  const thing = find(song, material)!;
  if (thing.kind === "follow") return playThrough(song, thing.phrase, sound);
  if (thing.kind !== "phrase" && thing.kind !== "chords" && thing.kind !== "beat") return song;
  return prune(put(song, { ...thing, sound }));
}
