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
  type Id,
  isMaterial,
  limits,
  type Material,
  type Note,
  type Part,
  type Phrase,
  type Place,
  type Section,
  type Song,
  type Sound,
  soundOf,
  type Stage,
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

export type Way = "up" | "left" | "down" | "right";
const ways: Record<Way, Place> = {
  up: { x: 0, y: -1 },
  left: { x: -1, y: 0 },
  down: { x: 0, y: 1 },
  right: { x: 1, y: 0 },
};

/** A clear spot on one side of a place, so a new thing appears where you pointed. */
export function beside(song: Song, from: Place, way: Way, distance = 210): Place {
  const { x, y } = ways[way];
  const clear = (at: Place) =>
    song.things.every((each) => Math.hypot(each.at.x - at.x, each.at.y - at.y) > 118);
  for (let out = 0; out < 6; out++) {
    for (const aside of [0, 1, -1, 2, -2]) {
      const far = distance + out * 130;
      const at = { x: from.x + x * far + y * aside * 150, y: from.y + y * far + x * aside * 150 };
      if (clear(at)) return at;
    }
  }
  return { x: from.x + x * distance, y: from.y + y * distance };
}

/** This place, or the nearest one with room, so nothing new hides what's there. */
function clearing(song: Song, at: Place, also: readonly Place[] = []): Place {
  const taken = [...song.things.map((each) => each.at), ...also];
  for (let out = 0; out <= 400; out += 25) {
    for (let i = 0; i < 12; i++) {
      const angle = i / 12 * 2 * Math.PI;
      const spot = { x: at.x + Math.cos(angle) * out, y: at.y + Math.sin(angle) * out };
      if (taken.every((each) => Math.hypot(each.x - spot.x, each.y - spot.y) > 88)) return spot;
      if (out === 0) break;
    }
  }
  return at;
}

export function move(song: Song, id: Id, at: Place): Song {
  return put(song, { ...find(song, id)!, at });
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

function addSound(song: Song, from: Preset, at: Place): Made {
  return add<Sound>(
    song,
    "sound",
    from.name,
    (id, name) => ({ kind: "sound", id, name, at, pieces: from.pieces }),
  );
}

/** A new material arrives with a sound, so nothing you make is silent by accident. */
function voiced(song: Song, from: Preset, at: Place): Made {
  return addSound(song, from, clearing(song, { x: at.x + 128, y: at.y + 34 }, [at]));
}

export function addPhrase(song: Song, at: Place, role: "tune" | "bass" = "tune"): Made {
  const made = voiced(song, preset(role === "bass" ? "Round" : "Glass"), at);
  return add<Phrase>(made.song, "phrase", role === "bass" ? "Bass" : "Melody", (id, name) => ({
    kind: "phrase",
    id,
    name,
    at,
    steps: 16,
    octave: role === "bass" ? -2 : 0,
    notes: [],
    sound: made.id,
  }));
}

export function addChords(song: Song, at: Place): Made {
  const made = voiced(song, preset("Halo"), at);
  return add<Chords>(made.song, "chords", "Chords", (id, name) => ({
    kind: "chords",
    id,
    name,
    at,
    octave: -1,
    chords: [{ steps: 16, root: 0, seventh: false }],
    sound: made.id,
  }));
}

export function addBeat(song: Song, at: Place): Made {
  const made = voiced(song, preset("Kit"), at);
  return add<Beat>(made.song, "beat", "Beat", (id, name) => ({
    kind: "beat",
    id,
    name,
    at,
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
  const at = clearing(song, { x: (a.at.x + b.at.x) / 2, y: (a.at.y + b.at.y) / 2 });
  const made = add<Follow>(song, "follow", `${a.name} over ${b.name}`, (id, name) => ({
    kind: "follow",
    id,
    name,
    at,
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

export function another(song: Song, id: Id, at: Place): Made {
  const thing = find(song, id)!;
  if (thing.kind === "follow") {
    const copy = another(song, thing.phrase, at);
    return follow(copy.song, copy.id, thing.chords);
  }
  return add<Thing>(
    song,
    thing.kind,
    thing.name,
    (fresh, name) => ({ ...thing, id: fresh, name, at }) as Thing,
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

export function addSection(song: Song, at: Place): Made {
  const made = add<Section>(song, "section", "Section", (id, name) => ({
    kind: "section",
    id,
    name,
    at,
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
export function andThen(song: Song, section: Id, at: Place): Made {
  const made = another(song, section, at);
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

export function removeNote(song: Song, id: Id, index: number): Song {
  const phrase = get(song, id, "phrase");
  return put(song, { ...phrase, notes: phrase.notes.toSpliced(index, 1) });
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

export function addChord(song: Song, id: Id, after: number): Song {
  const chords = get(song, id, "chords");
  const from = chords.chords[after]!;
  const total = chords.chords.reduce((sum, chord) => sum + chord.steps, 0);
  if (chords.chords.length >= limits.chords || total + from.steps > limits.steps[1]) {
    throw new Error("These chords can't get any longer.");
  }
  return put(song, {
    ...chords,
    chords: chords.chords.toSpliced(after + 1, 0, { ...from, root: onward[from.root] ?? 0 }),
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
  const made = another(song, sound.id, { x: player.at.x + 128, y: player.at.y + 34 });
  return { song: put(made.song, { ...player, sound: made.id }), id: made.id };
}

export function playThrough(song: Song, material: Id, sound: Id): Song {
  const thing = find(song, material)!;
  if (thing.kind === "follow") return playThrough(song, thing.phrase, sound);
  if (thing.kind !== "phrase" && thing.kind !== "chords" && thing.kind !== "beat") return song;
  return prune(put(song, { ...thing, sound }));
}
