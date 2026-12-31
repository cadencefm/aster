// Songs on disk. Reading checks everything, so the rest of the program never
// has to ask whether a song makes sense.
import {
  type Change,
  type Chord,
  type Hit,
  type Id,
  limits,
  type Note,
  type Part,
  type Piece,
  type Place,
  type Song,
  type Stage,
  type Thing,
  type Visit,
} from "./model.ts";
import { scales } from "./pitch.ts";

const format = "aster";
type Range = readonly [number, number];

/** One value in a file, and the words to use if it's wrong. */
class Entry {
  readonly #value: unknown;
  readonly #where: string;
  constructor(value: unknown, where: string) {
    this.#value = value;
    this.#where = where;
  }
  fail(wanted: string): never {
    throw new Error(`This file can't be opened: ${this.#where} should be ${wanted}.`);
  }
  get missing(): boolean {
    return this.#value === undefined;
  }
  at(key: string): Entry {
    if (typeof this.#value !== "object" || this.#value === null) this.fail("a group of settings");
    const inside = Object.hasOwn(this.#value, key)
      ? (this.#value as Record<string, unknown>)[key]
      : undefined;
    return new Entry(inside, this.#where ? `${this.#where} › ${key}` : key);
  }
  number([low, high]: Range): number {
    const value = this.#value;
    if (typeof value !== "number" || !(value >= low && value <= high)) this.fail(`from ${low} to ${high}`);
    return value;
  }
  whole(range: Range): number {
    const value = this.number(range);
    return Number.isInteger(value) ? value : this.fail("a whole number");
  }
  flag(): boolean {
    return typeof this.#value === "boolean" ? this.#value : this.fail("true or false");
  }
  text(most: number): string {
    const value = this.#value;
    if (typeof value !== "string" || !value.trim() || value.length > most) {
      this.fail(`1 to ${most} characters of text`);
    }
    return value;
  }
  choice<T extends string>(options: readonly T[]): T {
    return options.find((option) => option === this.#value) ?? this.fail(`one of ${options.join(", ")}`);
  }
  list<T>(most: number, read: (entry: Entry, index: number) => T): T[] {
    if (!Array.isArray(this.#value) || this.#value.length > most) this.fail(`a list of up to ${most}`);
    return this.#value.map((value, index) => read(new Entry(value, `${this.#where} ${index + 1}`), index));
  }
  record<T>(read: (entry: Entry, key: string) => T): Record<string, T> {
    if (typeof this.#value !== "object" || this.#value === null) this.fail("a group of settings");
    return Object.fromEntries(Object.keys(this.#value).map((key) => [key, read(this.at(key), key)]));
  }
}

const unit: Range = [0, 1];
const seconds: Range = [0.0001, 20];

function place(entry: Entry): Place {
  const range: Range = [-1e5, 1e5];
  return { x: entry.at("x").number(range), y: entry.at("y").number(range) };
}

function note(entry: Entry, steps: number): Note {
  return {
    at: entry.at("at").whole([0, steps - 1]),
    degree: entry.at("degree").whole(limits.degree),
    length: entry.at("length").number([0.25, limits.steps[1]]),
    force: entry.at("force").number([0.05, 1]),
  };
}

function hit(entry: Entry, steps: number): Hit {
  return {
    at: entry.at("at").whole([0, steps - 1]),
    piece: entry.at("piece").whole([0, 15]),
    force: entry.at("force").number([0.05, 1]),
  };
}

function chord(entry: Entry): Chord {
  return {
    steps: entry.at("steps").whole(limits.steps),
    root: entry.at("root").whole(limits.root),
    seventh: entry.at("seventh").flag(),
  };
}

function stage(entry: Entry, index: number): Stage {
  const earlier = (from: Entry) => from.whole([0, index - 1]);
  const kind = entry.at("kind").choice(["wave", "noise", "envelope", "filter", "level"]);
  switch (kind) {
    case "wave": {
      const bend = entry.at("bend"), shake = entry.at("shake");
      return {
        kind,
        wave: entry.at("wave").choice(["sine", "triangle", "saw", "square"]),
        ratio: entry.at("ratio").number([0.01, 32]),
        cents: entry.at("cents").number([-1200, 1200]),
        level: entry.at("level").number(unit),
        ...(bend.missing ? {} : {
          bend: { by: earlier(bend.at("by")), semitones: bend.at("semitones").number([-60, 60]) },
        }),
        ...(shake.missing ? {} : {
          shake: { by: earlier(shake.at("by")), depth: shake.at("depth").number([0, 20]) },
        }),
      };
    }
    case "noise":
      return { kind, level: entry.at("level").number(unit) };
    case "envelope":
      return {
        kind,
        rise: entry.at("rise").number(seconds),
        fall: entry.at("fall").number(seconds),
        hold: entry.at("hold").number(unit),
        tail: entry.at("tail").number(seconds),
      };
    case "filter": {
      const sweep = entry.at("sweep");
      return {
        kind,
        pass: entry.at("pass").choice(["low", "high", "band"]),
        cutoff: entry.at("cutoff").number([20, 20000]),
        peak: entry.at("peak").number(unit),
        track: entry.at("track").number(unit),
        touch: entry.at("touch").number([0, 6]),
        hears: entry.at("hears").list(index, earlier),
        ...(sweep.missing ? {} : {
          sweep: { by: earlier(sweep.at("by")), octaves: sweep.at("octaves").number([-8, 8]) },
        }),
      };
    }
    case "level":
      return { kind, hears: entry.at("hears").list(index, earlier), by: earlier(entry.at("by")) };
  }
}

function piece(entry: Entry): Piece {
  const patch = entry.at("patch");
  const stages = patch.at("stages").list(16, stage);
  if (stages.at(-1)?.kind !== "level") patch.at("stages").fail("a list that ends with a level");
  return { name: entry.at("name").text(limits.name), patch: { stages, rings: patch.at("rings").flag() } };
}

function part(entry: Entry): Part {
  return {
    id: entry.at("id").text(limits.name),
    plays: entry.at("plays").text(limits.name),
    level: entry.at("level").number(unit),
    side: entry.at("side").number([-1, 1]),
    room: entry.at("room").number(unit),
    echo: entry.at("echo").number(unit),
    octave: entry.at("octave").whole(limits.octave),
    silent: entry.at("silent").flag(),
  };
}

function thing(entry: Entry): Thing {
  const named = {
    id: entry.at("id").text(limits.name),
    name: entry.at("name").text(limits.name),
    at: place(entry.at("at")),
  };
  const kind = entry.at("kind").choice(["phrase", "chords", "follow", "beat", "sound", "section"]);
  switch (kind) {
    case "phrase": {
      const steps = entry.at("steps").whole(limits.steps);
      return {
        kind,
        ...named,
        steps,
        octave: entry.at("octave").whole(limits.octave),
        notes: entry.at("notes").list(limits.notes, (each) => note(each, steps)),
        sound: entry.at("sound").text(limits.name),
      };
    }
    case "chords": {
      const chords = entry.at("chords").list(limits.chords, chord);
      const total = chords.reduce((sum, each) => sum + each.steps, 0);
      if (total < 1 || total > limits.steps[1]) entry.at("chords").fail(`1 to ${limits.steps[1]} steps long`);
      return {
        kind,
        ...named,
        octave: entry.at("octave").whole(limits.octave),
        chords,
        sound: entry.at("sound").text(limits.name),
      };
    }
    case "follow":
      return {
        kind,
        ...named,
        phrase: entry.at("phrase").text(limits.name),
        chords: entry.at("chords").text(limits.name),
        how: entry.at("how").choice(["move", "bend"]),
      };
    case "beat": {
      const steps = entry.at("steps").whole(limits.steps);
      return {
        kind,
        ...named,
        steps,
        hits: entry.at("hits").list(limits.notes, (each) => hit(each, steps)),
        sound: entry.at("sound").text(limits.name),
      };
    }
    case "sound": {
      const pieces = entry.at("pieces").list(16, piece);
      if (!pieces.length) entry.at("pieces").fail("at least one sound");
      return { kind, ...named, pieces };
    }
    case "section":
      return {
        kind,
        ...named,
        bars: entry.at("bars").whole(limits.bars),
        parts: entry.at("parts").list(limits.parts, part),
      };
  }
}

function change(entry: Entry): Change {
  const silent = entry.at("silent"), octave = entry.at("octave");
  return {
    ...(silent.missing ? {} : { silent: silent.flag() }),
    ...(octave.missing ? {} : { octave: octave.whole(limits.octave) }),
  };
}

function unique(ids: Id[], what: string): void {
  if (new Set(ids).size !== ids.length) {
    throw new Error(`This file can't be opened: two ${what} share an id.`);
  }
}

export function read(text: string): Song {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file can't be opened: it isn't a song.");
  }
  const entry = new Entry(data, "");
  if (typeof data !== "object" || data === null || entry.at("format").missing) {
    throw new Error("This file can't be opened: it isn't an Aster song.");
  }
  entry.at("format").choice([format]);
  const song: Song = {
    name: entry.at("name").text(limits.name),
    tempo: entry.at("tempo").number(limits.tempo),
    tonic: entry.at("tonic").whole([0, 11]),
    scale: entry.at("scale").choice(scales),
    level: entry.at("level").number(unit),
    room: entry.at("room").number([0.1, 20]),
    echo: entry.at("echo").number([0.25, 32]),
    things: entry.at("things").list(limits.things, thing),
    visits: entry.at("visits").list(limits.visits, (each): Visit => ({
      id: each.at("id").text(limits.name),
      section: each.at("section").text(limits.name),
      changes: each.at("changes").record(change),
    })),
  };
  connect(song);
  return song;
}

/** Every reference has to lead to the right kind of thing. */
function connect(song: Song): void {
  const kinds = new Map(song.things.map((each) => [each.id, each.kind]));
  const want = (id: Id, options: string[], from: string) => {
    if (!options.includes(kinds.get(id) ?? "")) {
      throw new Error(`This file can't be opened: ${from} is missing its ${options[0]}.`);
    }
  };
  unique(song.things.map((each) => each.id), "things");
  unique(song.visits.map((each) => each.id), "visits");
  for (const each of song.things) {
    if (each.kind === "phrase" || each.kind === "chords" || each.kind === "beat") {
      want(each.sound, ["sound"], each.name);
    }
    if (each.kind === "follow") {
      want(each.phrase, ["phrase"], each.name);
      want(each.chords, ["chords"], each.name);
    }
    if (each.kind === "section") {
      unique(each.parts.map((part) => part.id), "parts");
      for (const part of each.parts) want(part.plays, ["phrase", "chords", "follow", "beat"], each.name);
    }
  }
  for (const each of song.visits) want(each.section, ["section"], "the song");
}

export function write(song: Song): string {
  return `${JSON.stringify({ format, ...song }, null, 1)}\n`;
}
