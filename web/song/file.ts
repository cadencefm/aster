// Songs on disk. Reading checks everything, so the rest of the program never
// has to ask whether a song makes sense.
import { dialOf, dials, movable } from "./shape.ts";
import {
  type Change,
  type Chord,
  comesOut,
  CORE,
  type Dial,
  effectKinds,
  find,
  get,
  type Hit,
  type Id,
  isVoicing,
  joinable,
  type Kind,
  type Layer,
  limits,
  type Making,
  type Move,
  needs,
  type Note,
  type Part,
  playedBy,
  type Send,
  shapingKinds,
  type Song,
  type Stretch,
  type Thing,
  type Visit,
} from "./model.ts";
import { STAGES, stagesOf } from "./patch.ts";
import { playable } from "./plan.ts";
import { scales } from "./pitch.ts";

const format = "aster";
/** Goes up when songs saved before a change can't be read after it. One without a number is the first. */
const version = 1;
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
  get isText(): boolean {
    return typeof this.#value === "string";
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
  orNothing<T>(read: (entry: Entry) => T): T | null {
    return this.#value === null ? null : read(this);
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

function note(entry: Entry, steps: number): Note {
  const alter = entry.at("alter"), half = alter.missing ? 0 : alter.whole([-1, 1]);
  return {
    at: entry.at("at").whole([0, steps - 1]),
    degree: entry.at("degree").whole(limits.degree),
    ...(half ? { alter: half > 0 ? 1 : -1 } : {}),
    length: entry.at("length").number([0.25, limits.steps[1]]),
    force: entry.at("force").number([0.05, 1]),
  };
}

function dialFrom(entry: Entry): Dial {
  return entry.isText
    ? entry.choice<"level" | "side">(["level", "side"])
    : { sends: entry.at("sends").text(limits.name) };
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

const name = (entry: Entry) => entry.text(limits.name);
/** What Aster calls the core and the whole song, where something else would have its id. */
const ours: readonly string[] = [CORE, "song"];

function id(entry: Entry): Id {
  const value = entry.text(limits.name);
  if (ours.includes(value)) entry.fail("something else, because Aster uses that word");
  return joinable(value) ? value : entry.fail("something without a slash in it");
}

function making(entry: Entry, kind: Making["kind"], named: { id: Id; name: string }): Making {
  switch (kind) {
    case "wave": {
      const bend = entry.at("bend"),
        shake = entry.at("shake"),
        fades = shake.missing ? shake : shake.at("fades");
      return {
        kind,
        ...named,
        shape: entry.at("shape").choice(["sine", "triangle", "saw", "square"]),
        ratio: entry.at("ratio").number(limits.ratio),
        cents: entry.at("cents").number(limits.cents),
        ...(bend.missing ? {} : {
          bend: { by: name(bend.at("by")), semitones: bend.at("semitones").number(limits.bend) },
        }),
        ...(shake.missing ? {} : {
          shake: {
            by: name(shake.at("by")),
            depth: shake.at("depth").number(limits.shake),
            ...(fades.missing ? {} : { fades: name(fades) }),
          },
        }),
      };
    }
    case "noise":
      return { kind, ...named };
    case "envelope":
      return {
        kind,
        ...named,
        rise: entry.at("rise").number(limits.seconds),
        fall: entry.at("fall").number(limits.seconds),
        hold: entry.at("hold").number(unit),
        tail: entry.at("tail").number(limits.seconds),
      };
    case "filter": {
      const sweep = entry.at("sweep");
      return {
        kind,
        ...named,
        pass: entry.at("pass").choice(["low", "high", "band"]),
        cutoff: entry.at("cutoff").number(limits.cutoff),
        peak: entry.at("peak").number(unit),
        track: entry.at("track").number(unit),
        touch: entry.at("touch").number(limits.touch),
        ...(sweep.missing ? {} : {
          sweep: { by: name(sweep.at("by")), octaves: sweep.at("octaves").number(limits.sweep) },
        }),
      };
    }
  }
}

function row(entry: Entry): Stretch[] {
  const stretches = entry.list(limits.bars[1], (each): Stretch => ({
    from: each.at("from").whole([0, limits.bars[1] - 1]),
    plays: each.at("plays").orNothing((plays) => plays.text(limits.name)),
  }));
  if (stretches[0]?.from !== 0 || stretches.some(({ from }, i) => i && from <= stretches[i - 1]!.from)) {
    entry.fail("in order, starting from 0");
  }
  if (stretches.every(({ plays }) => plays === null)) entry.fail("playing something");
  return stretches;
}

/** What a part or a strip goes through. */
function way(entry: Entry): Id[] {
  return entry.missing ? [] : entry.list(limits.through, name);
}

function part(entry: Entry): Part {
  return {
    id: id(entry.at("id")),
    stretches: row(entry.at("stretches")),
    level: entry.at("level").number(limits.level),
    through: way(entry.at("through")),
    octave: entry.at("octave").whole(limits.octave),
    silent: entry.at("silent").flag(),
  };
}

/** Everything a song can hold. A new kind is a type error here until it can be read back from a file. */
const kinds: Readonly<Record<Kind, true>> = {
  phrase: true,
  chords: true,
  follow: true,
  beat: true,
  shape: true,
  section: true,
  sound: true,
  kit: true,
  wave: true,
  noise: true,
  envelope: true,
  filter: true,
  drive: true,
  compressor: true,
  room: true,
  echo: true,
  strip: true,
};

function thing(entry: Entry): Thing {
  const named = {
    id: id(entry.at("id")),
    name: entry.at("name").text(limits.name),
  };
  const kind = entry.at("kind").choice(Object.keys(kinds) as Kind[]);
  switch (kind) {
    case "phrase": {
      const steps = entry.at("steps").whole(limits.steps);
      return {
        kind,
        ...named,
        steps,
        octave: entry.at("octave").whole(limits.octave),
        ...swing(entry),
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
        ...swing(entry),
        hits: entry.at("hits").list(limits.notes, (each) => hit(each, steps)),
        sound: entry.at("sound").text(limits.name),
      };
    }
    case "shape": {
      const steps = entry.at("steps").whole(limits.shape);
      const corners = entry.at("corners").list(limits.corners, (each) => ({
        at: each.at("at").number([0, steps]),
        height: each.at("height").number(unit),
      }));
      if (!corners.length) entry.at("corners").fail("at least one");
      if (corners.some(({ at }, i) => at === steps || at < (corners[i - 1]?.at ?? 0))) {
        entry.at("corners").fail("in order, before the end");
      }
      return {
        kind,
        ...named,
        steps,
        corners,
        moves: entry.at("moves").list(limits.moves, (each): Move => {
          const dial = each.at("dial");
          return {
            of: name(each.at("of")),
            ...(dial.missing ? {} : { dial: dialFrom(dial) }),
            by: each.at("by").number(limits.bend),
          };
        }),
      };
    }
    case "sound": {
      const hears = entry.at("hears").list(limits.layers, (each): Layer => ({
        of: name(each.at("of")),
        level: each.at("level").number(unit),
      }));
      if (!hears.length) entry.at("hears").fail("at least one wave, noise or sound");
      return {
        kind,
        ...named,
        hears,
        through: entry.at("through").list(STAGES, name),
        loudness: name(entry.at("loudness")),
        rings: entry.at("rings").flag(),
      };
    }
    case "kit": {
      const sounds = entry.at("sounds").list(16, name);
      if (!sounds.length) entry.at("sounds").fail("at least one sound");
      return { kind, ...named, sounds };
    }
    case "drive":
      return {
        kind,
        ...named,
        push: entry.at("push").number(limits.push),
        edge: entry.at("edge").number(unit),
        level: entry.at("level").number(unit),
      };
    case "compressor": {
      const by = entry.at("by");
      return {
        kind,
        ...named,
        over: entry.at("over").number(limits.over),
        ratio: entry.at("ratio").number(limits.squeeze),
        attack: entry.at("attack").number(limits.attack),
        release: entry.at("release").number(limits.release),
        gain: entry.at("gain").number(limits.gain),
        ...(by.missing ? {} : { by: name(by) }),
      };
    }
    case "room":
      return { kind, ...named, seconds: entry.at("seconds").number(limits.room) };
    case "echo":
      return {
        kind,
        ...named,
        steps: entry.at("steps").number(limits.echo),
        again: entry.at("again").number(limits.again),
      };
    case "strip":
      return {
        kind,
        ...named,
        hears: entry.at("hears").list(limits.hears, name),
        level: entry.at("level").number(limits.level),
        side: entry.at("side").number([-1, 1]),
        through: way(entry.at("through")),
        sends: entry.at("sends").list(limits.sends, (each): Send => ({
          to: name(each.at("to")),
          level: each.at("level").number(limits.level),
        })),
      };
    case "section":
      return {
        kind,
        ...named,
        bars: entry.at("bars").whole(limits.bars),
        parts: entry.at("parts").list(limits.parts, part),
      };
    default:
      return making(entry, kind, named);
  }
}

/** A song with no swing written plays straight, and anything in it goes along with the song. */
function swing(entry: Entry): { swing?: number } {
  const swing = entry.at("swing");
  return swing.missing ? {} : { swing: swing.number(limits.swing) };
}

function change(entry: Entry): Change {
  const silent = entry.at("silent"), octave = entry.at("octave"), stretches = entry.at("stretches");
  const through = entry.at("through");
  const level = entry.at("level");
  return {
    ...(level.missing ? {} : { level: level.number(limits.level) }),
    ...(silent.missing ? {} : { silent: silent.flag() }),
    ...(octave.missing ? {} : { octave: octave.whole(limits.octave) }),
    ...(stretches.missing ? {} : { stretches: row(stretches) }),
    ...(through.missing ? {} : { through: way(through) }),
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
  const made = entry.at("version").missing ? 1 : entry.at("version").whole([1, 9999]);
  if (made > version) {
    throw new Error(
      "This song was made in a newer Aster. Reload this page to get it, then open the song again.",
    );
  }
  if (made < version) {
    throw new Error("This song was made in an earlier Aster, and this one can't read it.");
  }
  const song: Song = {
    name: entry.at("name").text(limits.name),
    tempo: entry.at("tempo").number(limits.tempo),
    tonic: entry.at("tonic").whole([0, 11]),
    scale: entry.at("scale").choice(scales),
    swing: 0,
    ...swing(entry),
    level: entry.at("level").number(limits.level),
    things: entry.at("things").list(limits.things, thing),
    visits: entry.at("visits").list(limits.visits, (each): Visit => ({
      id: id(each.at("id")),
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
  const want = (id: Id, options: readonly string[], from: string) => {
    if (!options.includes(kinds.get(id) ?? "")) {
      throw new Error(`This file can't be opened: ${from} is missing its ${options[0]}.`);
    }
  };
  const complete = (all: readonly Change[], from: string) => {
    for (const id of all.flatMap(playedBy)) want(id, ["phrase", "chords", "follow", "beat", "shape"], from);
    for (const { through = [] } of all) {
      unique([...through], "effects on a part");
      for (const id of through) want(id, shapingKinds, from);
    }
  };
  unique(song.things.map((each) => each.id), "things");
  unique(song.visits.map((each) => each.id), "visits");
  for (const each of song.things) {
    const envelope = (id: Id | undefined) => {
      if (id !== undefined) want(id, ["envelope"], each.name);
    };
    switch (each.kind) {
      case "phrase":
      case "chords":
        want(each.sound, ["sound"], each.name);
        break;
      case "beat":
        want(each.sound, ["kit"], each.name);
        break;
      case "follow":
        want(each.phrase, ["phrase"], each.name);
        want(each.chords, ["chords"], each.name);
        break;
      case "section":
        unique(each.parts.map((part) => part.id), "parts");
        complete(each.parts, each.name);
        break;
      case "shape":
        unique(each.moves.map(dialOf), "things a shape moves");
        for (const move of each.moves) {
          want(move.of, ["filter", "wave", "drive", "compressor", "strip"], each.name);
          const thing = find(song, move.of);
          if (!movable(thing) || !dials(thing).some((dial) => dialOf(dial) === dialOf(move))) {
            throw new Error(`This file can't be opened: ${each.name} moves something that isn't there.`);
          }
        }
        break;
      case "kit":
        unique([...each.sounds], "drums");
        for (const sound of each.sounds) want(sound, ["sound"], each.name);
        break;
      case "sound":
        unique(each.hears.map((layer) => layer.of), "layers");
        unique([...each.through], "filters");
        for (const layer of each.hears) want(layer.of, ["wave", "noise", "sound"], each.name);
        for (const filter of each.through) want(filter, ["filter"], each.name);
        envelope(each.loudness);
        break;
      case "wave":
        if (each.shake) want(each.shake.by, ["wave"], each.name);
        envelope(each.shake?.fades);
        envelope(each.bend?.by);
        break;
      case "filter":
        envelope(each.sweep?.by);
        break;
      case "compressor":
        if (each.by !== undefined) want(each.by, ["sound", "kit"], each.name);
        break;
      case "strip":
        unique([...each.through], "effects on a strip");
        unique(each.sends.map(({ to }) => to), "sends from a strip");
        for (const id of each.hears) want(id, ["sound", "kit"], each.name);
        for (const id of each.through) want(id, effectKinds, each.name);
        for (const { to } of each.sends) want(to, ["strip"], each.name);
        break;
      case "noise":
      case "envelope":
      case "drive":
      case "room":
      case "echo":
        // These point at nothing.
        break;
      default:
        each satisfies never;
    }
  }
  for (const each of song.visits) {
    want(each.section, ["section"], "the song");
    const { parts } = get(song, each.section, "section");
    if (Object.keys(each.changes).some((id) => !parts.some((part) => part.id === id))) {
      throw new Error("This file can't be opened: a visit changes a part its section doesn't have.");
    }
    complete(Object.values(each.changes), "a visit");
  }
  runs(song);
  mixed(song);
  if (!playable(song)) {
    throw new Error("This file can't be opened: there's more in it than Aster can play.");
  }
}

/** Whatever plays has to come out somewhere, once, and nothing can be sent round in a circle. */
function mixed(song: Song): void {
  const all = song.things.filter((each) => each.kind === "strip");
  unique(all.flatMap(({ hears }) => hears), "sounds on strips");
  for (const each of song.things) {
    if ("sound" in each && !comesOut(song, each.sound)) {
      throw new Error(
        `This file can't be opened: ${find(song, each.sound)!.name} doesn't come out anywhere.`,
      );
    }
  }
  refuseCircles(all.map(({ id }) => id), (id) => get(song, id, "strip").sends.map(({ to }) => to), (id) => {
    throw new Error(`This file can't be opened: ${find(song, id)!.name} sends to itself.`);
  });
}

/** Follow everything to where it leads, each once, and say if something leads back to itself. */
function refuseCircles(all: readonly Id[], leads: (id: Id) => readonly Id[], round: (id: Id) => never): void {
  const clear = new Set<Id>(), on = new Set<Id>();
  const follow = (id: Id): void => {
    if (on.has(id)) round(id);
    if (clear.has(id)) return;
    on.add(id);
    for (const each of leads(id)) follow(each);
    on.delete(id);
    clear.add(id);
  };
  for (const id of all) follow(id);
}

/** Every sound has to have an order to run in, and room to run. */
function runs(song: Song): void {
  refuseCircles(song.things.filter(isVoicing).map(({ id }) => id), (id) => needs(song, id), (id) => {
    throw new Error(`This file can't be opened: ${find(song, id)!.name} is made from itself.`);
  });
  for (const each of song.things) {
    // A wave nothing plays yet still has a picture, which runs what shakes it.
    if ((each.kind === "sound" || each.kind === "wave") && !stagesOf(song, each.id)) {
      throw new Error(`This file can't be opened: ${each.name} has more than ${STAGES} stages.`);
    }
  }
}

/**
 * What a song is in a file. It's read back first, so a song that wouldn't open is never
 * written, and the same song is written the same way however you came to it.
 */
export function write(song: Song): string {
  const opened = read(JSON.stringify({ format, version, ...song }));
  return `${JSON.stringify({ format, version, ...opened }, null, 1)}\n`;
}
