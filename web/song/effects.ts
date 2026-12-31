// Putting parts through effects, sharing them and taking them off again.
import { type At, changePart } from "./edit.ts";
import {
  clamp,
  type Drive,
  type Effect,
  find,
  get,
  type Id,
  limits,
  once,
  type Part,
  partOn,
  playedBy,
  relinked,
  sections,
  type Song,
} from "./model.ts";
import { add, copyIn, type Made, prune, put } from "./things.ts";

/** An effect that isn't in a song yet. */
export type Fresh = Omit<Drive, "id">;

/** Places to start from. Each is about as loud as what goes in, unless that's very quiet: drive brings quiet things up. */
export const characters: readonly Omit<Drive, "id">[] = [
  { kind: "drive", name: "Warm", push: 14, edge: 0, level: 0.25 },
  { kind: "drive", name: "Crunch", push: 22, edge: 0.35, level: 0.15 },
  { kind: "drive", name: "Fuzz", push: 34, edge: 0.7, level: 0.11 },
  { kind: "drive", name: "Flat", push: 46, edge: 1, level: 0.1 },
];

function partAt(song: Song, { section, part, visit }: At): Part {
  const written = get(song, section, "section").parts.find((each) => each.id === part)!;
  return partOn(written, visit === undefined ? undefined : song.visits[visit]);
}

/** Every part, and every visit with a way of its own, that this is true of. */
function placesWhere(song: Song, is: (part: Part) => boolean): At[] {
  return sections(song).flatMap(({ id: section, parts }) =>
    parts.flatMap((written): At[] => {
      const part = written.id;
      const visits = song.visits.flatMap((visit, index) => {
        const { through, stretches } = visit.changes[part] ?? {};
        const own = visit.section === section && (through || stretches);
        return own && is(partOn(written, visit)) ? [{ section, part, visit: index }] : [];
      });
      return [...(is(written) ? [{ section, part }] : []), ...visits];
    })
  );
}

/** Everywhere a melody, some chords or a beat is played, by itself or following chords. */
export function wherePlayed(song: Song, id: Id): At[] {
  const heard = new Set([id]);
  for (const each of song.things) if (each.kind === "follow" && each.phrase === id) heard.add(each.id);
  return placesWhere(song, (part) => playedBy(part).some((each) => heard.has(each)));
}

/** Everywhere something goes through an effect. */
export function whereThrough(song: Song, id: Id): At[] {
  return placesWhere(song, ({ through }) => through.includes(id));
}

/** Everything that goes through an effect somewhere. */
export function goingThrough(song: Song, id: Id): Id[] {
  return [...new Set(whereThrough(song, id).flatMap((at) => playedBy(partAt(song, at))))];
}

function setThrough(song: Song, at: At, through: readonly Id[]): Song {
  return changePart(song, at.section, at.part, { through }, at.visit);
}

/** Put parts through an effect, after whatever they go through already. */
export function putThrough(song: Song, effect: Id, all: readonly At[]): Song {
  return all.reduce((next, at) => {
    const { through } = partAt(next, at);
    if (through.includes(effect)) return next;
    if (through.length >= limits.through) throw new Error("That part can't go through any more.");
    return setThrough(next, at, [...through, effect]);
  }, song);
}

/** A new effect, with these parts going through it. */
export function addEffect(song: Song, all: readonly At[], like: Fresh = characters[0]!): Made {
  const made = add<Effect>(song, like.kind, like.name, (id, name) => ({ ...like, id, name }));
  return { song: putThrough(made.song, made.id, all), id: made.id };
}

/** Take an effect off parts. It's gone once nothing goes through it. */
export function takeOff(song: Song, effect: Id, all: readonly At[]): Song {
  return prune(all.reduce((next, at) => {
    const { through } = partAt(next, at);
    return setThrough(next, at, through.filter((each) => each !== effect));
  }, song));
}

/** Slide an effect along its line, to come before or after another. */
export function slide(song: Song, effect: Id, all: readonly At[], to: number): Song {
  return all.reduce((next, at) => {
    const others = partAt(next, at).through.filter((each) => each !== effect);
    return setThrough(next, at, others.toSpliced(clamp(to, 0, others.length), 0, effect));
  }, song);
}

export function changeEffect<K extends Effect["kind"]>(
  song: Song,
  id: Id,
  kind: K,
  change: Partial<Omit<Extract<Effect, { kind: K }>, "id" | "kind">>,
): Song {
  return put(song, within({ ...get(song, id, kind), ...change } as Effect));
}
function within(effect: Effect): Effect {
  switch (effect.kind) {
    case "drive":
      return {
        ...effect,
        push: clamp(effect.push, ...limits.push),
        edge: clamp(effect.edge, 0, 1),
        level: clamp(effect.level, 0, 1),
      };
    case "room":
      return { ...effect, seconds: clamp(effect.seconds, ...limits.room) };
    case "echo":
      return {
        ...effect,
        steps: clamp(effect.steps, ...limits.echo),
        again: clamp(effect.again, ...limits.again),
      };
  }
}

/** Give one section its own copy of an effect it shares. */
export function ownEffect(song: Song, id: Id, section: Id): Made {
  const made = copyIn(song, [find(song, id)!]);
  const link = (each: Id) => each === id ? made.id : each;
  const next = put(made.song, relinked(get(made.song, section, "section"), link));
  const visits = next.visits.map((visit) => {
    if (visit.section !== section) return visit;
    const changes = Object.entries(visit.changes).map(([part, change]) =>
      [part, change.through ? { ...change, through: change.through.map(link) } : change] as const
    );
    return { ...visit, changes: Object.fromEntries(changes) };
  });
  return { song: { ...next, visits }, id: made.id };
}

/** An effect on the line from something to a section that plays it. */
export interface Bead {
  readonly effect: Id;
  readonly from: Id;
  readonly to: Id;
  /** The parts it's on along this line, and the visits where they go their own way. */
  readonly all: readonly At[];
  /** Its place among the effects on this line, in the order the sound goes through them. */
  readonly place: number;
  readonly of: number;
}

/** Every effect on every line, whichever visit it's on. */
export const beads = once((song: Song): readonly Bead[] => {
  const lines = new Map<string, { from: Id; to: Id; on: Map<Id, At[]> }>();
  for (const at of placesWhere(song, ({ through }) => through.length > 0)) {
    const part = partAt(song, at), to = at.section;
    for (const from of playedBy(part)) {
      const key = `${from} ${to}`;
      const line = lines.get(key) ?? { from, to, on: new Map<Id, At[]>() };
      lines.set(key, line);
      for (const effect of part.through) line.on.set(effect, [...line.on.get(effect) ?? [], at]);
    }
  }
  return [...lines.values()].flatMap(({ from, to, on }) =>
    [...on].map(([effect, all], place) => ({ effect, from, to, all, place, of: on.size }))
  );
});

/** The effects that are only on one line. They're there on the line itself, and need no other place. */
export const alongOne = once((song: Song): ReadonlyMap<Id, Bead> => {
  const found = new Map<Id, Bead | null>();
  for (const bead of beads(song)) found.set(bead.effect, found.has(bead.effect) ? null : bead);
  return new Map([...found].flatMap(([id, bead]) => bead ? [[id, bead] as const] : []));
});

/** The same beads as one visit hears them. Those on other sections stay as they are. */
export function beadsOn(song: Song, visit: number | null): readonly Bead[] {
  const section = visit === null ? undefined : song.visits[visit]?.section;
  if (section === undefined || visit === null) return beads(song);
  return beads(song).flatMap((bead) => {
    if (bead.to !== section) return [bead];
    const all = [...new Set(bead.all.map(({ part }) => part))].map((part) => ({ section, part, visit }))
      .filter((at) => partAt(song, at).through.includes(bead.effect));
    return all.length ? [{ ...bead, all }] : [];
  });
}
