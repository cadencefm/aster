// Putting parts and strips through effects, sharing them and taking them off again.
// An effect on a part is that part's own. An effect on a strip has everything that
// comes out there going through it together.
import { type At, changePart } from "./edit.ts";
import {
  clamp,
  type Effect,
  find,
  get,
  type Id,
  isPlayed,
  joined,
  limits,
  once,
  type Part,
  partOn,
  playedBy,
  relinked,
  sections,
  shapesParts,
  type Song,
  soundOf,
} from "./model.ts";
import { add, addStrip, copyIn, type Made, prune, put } from "./things.ts";

type Kind = Effect["kind"];
type Like<K extends Kind> = Omit<Extract<Effect, { kind: K }>, "id">;
/** An effect that isn't in a song yet. */
export type Fresh = { [K in Kind]: Like<K> }[Kind];

/** Places to start from. */
export const characters: { readonly [K in Kind]: readonly Like<K>[] } = {
  // Each is about as loud as what goes in, unless that's very quiet: drive brings quiet things up.
  drive: [
    { kind: "drive", name: "Warm", push: 14, edge: 0, level: 0.25 },
    { kind: "drive", name: "Crunch", push: 22, edge: 0.35, level: 0.15 },
    { kind: "drive", name: "Fuzz", push: 34, edge: 0.7, level: 0.11 },
    { kind: "drive", name: "Flat", push: 46, edge: 1, level: 0.1 },
  ],
  // These go by what goes through them, and are about as loud as that too.
  compressor: [
    { kind: "compressor", name: "Glue", over: -18, ratio: 2, attack: 0.02, release: 0.2, gain: 3 },
    { kind: "compressor", name: "Punch", over: -24, ratio: 4, attack: 0.03, release: 0.08, gain: 7 },
    { kind: "compressor", name: "Firm", over: -24, ratio: 4, attack: 0.004, release: 0.12, gain: 10 },
    { kind: "compressor", name: "Squash", over: -34, ratio: 12, attack: 0.001, release: 0.09, gain: 20 },
  ],
  room: [
    { kind: "room", name: "Small room", seconds: 0.5 },
    { kind: "room", name: "Studio", seconds: 1.1 },
    { kind: "room", name: "Hall", seconds: 2.8 },
    { kind: "room", name: "Cathedral", seconds: 6.5 },
  ],
  echo: [
    { kind: "echo", name: "Slap", steps: 1, again: 0.1 },
    { kind: "echo", name: "Eighths", steps: 2, again: 0.4 },
    { kind: "echo", name: "Across the beat", steps: 3, again: 0.42 },
    { kind: "echo", name: "Quarters", steps: 4, again: 0.5 },
  ],
};

/** Ways to make room for a sound whenever it plays. Nothing is made louder to make up for it. */
const ducks: readonly Like<"compressor">[] = [
  { kind: "compressor", name: "Lean", over: -26, ratio: 1.6, attack: 0.004, release: 0.12, gain: 0 },
  { kind: "compressor", name: "Duck", over: -26, ratio: 4, attack: 0.002, release: 0.16, gain: 0 },
  { kind: "compressor", name: "Dive", over: -40, ratio: 10, attack: 0.001, release: 0.12, gain: 0 },
  { kind: "compressor", name: "Pump", over: -36, ratio: 6, attack: 0.002, release: 0.4, gain: 0 },
];
export function duck(by: Id): Fresh {
  return { ...ducks[1]!, by };
}

/** What these could make room for: every drum, then every other sound, that plays and isn't already one of them. */
export function pushers(song: Song, all: readonly Route[]): Id[] {
  const drums = (id: Id) => {
    const thing = find(song, id);
    return thing?.kind === "kit" ? thing.sounds : [id];
  };
  const mine = new Set(
    all.flatMap((route) =>
      "strip" in route
        ? get(song, route.strip, "strip").hears
        : playedBy(partAt(song, route)).flatMap((id) => {
          const played = find(song, id)!;
          return isPlayed(played) ? [soundOf(song, played)] : [];
        })
    ).flatMap(drums),
  );
  const played = song.things.filter(isPlayed).map((each) => soundOf(song, each));
  const [kits, others] = [true, false].map((kit) =>
    played.filter((id) => (find(song, id)!.kind === "kit") === kit)
  );
  return [...new Set([...kits!, ...others!].flatMap(drums))].filter((id) => !mine.has(id));
}

/** Have a compressor go by a sound or a kit, or by what goes through it. */
export function pushedBy(song: Song, id: Id, by: Id | null): Song {
  const { by: _, ...now } = get(song, id, "compressor");
  return put(song, by === null ? now : { ...now, by });
}

/** The same effect as every other one of its kind you could start from. */
export function otherKinds(song: Song, id: Id): { readonly name: string; readonly song: Song }[] {
  const now = find(song, id) as Effect;
  const kinds = now.kind === "compressor" && now.by !== undefined ? ducks : characters[now.kind];
  return kinds.flatMap(({ name, ...like }) => {
    const next = { ...now, ...like } as Effect;
    return JSON.stringify(next) === JSON.stringify(now) ? [] : [{ name, song: put(song, next) }];
  });
}

/** Somewhere that goes through effects: a part, as it's written or on one visit, or a strip. */
export type Route = At | { readonly strip: Id };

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

/** Everything a part plays that goes through an effect somewhere. */
export function goingThrough(song: Song, id: Id): Id[] {
  const all = placesWhere(song, ({ through }) => through.includes(id));
  return [...new Set(all.flatMap((at) => playedBy(partAt(song, at))))];
}

function throughOf(song: Song, route: Route): readonly Id[] {
  return ("strip" in route ? get(song, route.strip, "strip") : partAt(song, route)).through;
}
function setThrough(song: Song, route: Route, through: readonly Id[]): Song {
  return "strip" in route
    ? put(song, { ...get(song, route.strip, "strip"), through })
    : changePart(song, route.section, route.part, { through }, route.visit);
}

/** Put parts or strips through an effect, after whatever they go through already. A part only goes through what shapes it. */
export function putThrough(song: Song, effect: Id, all: readonly Route[]): Song {
  const thing = find(song, effect)!;
  return all.reduce((next, route) => {
    if (!("strip" in route || shapesParts(thing))) {
      throw new Error(`Send a part's sound to ${thing.name}, instead of putting the part through it.`);
    }
    const through = throughOf(next, route);
    if (through.includes(effect)) return next;
    if (through.length >= limits.through) throw new Error("That can't go through any more.");
    return setThrough(next, route, [...through, effect]);
  }, song);
}

/** A new effect, with these going through it. */
export function addEffect(song: Song, all: readonly Route[], like: Fresh = characters.drive[0]!): Made {
  const made = add<Effect>(song, like.kind, like.name, (id, name) => ({ ...like, id, name }));
  return { song: putThrough(made.song, made.id, all), id: made.id };
}

/** Somewhere new to send to, with an effect on it. */
export function addReturn(song: Song, like: Fresh): Made {
  const { song: next, id } = addStrip(song, {}, like.name);
  return { song: addEffect(next, [{ strip: id }], like).song, id };
}

/** Take an effect off. It's gone once nothing goes through it. */
export function takeOff(song: Song, effect: Id, all: readonly Route[]): Song {
  return prune(all.reduce(
    (next, route) => setThrough(next, route, throughOf(next, route).filter((each) => each !== effect)),
    song,
  ));
}

/** Slide an effect along its line, to come before or after another. */
export function slide(song: Song, effect: Id, all: readonly Route[], to: number): Song {
  return all.reduce((next, route) => {
    const others = throughOf(next, route).filter((each) => each !== effect);
    return setThrough(next, route, others.toSpliced(clamp(to, 0, others.length), 0, effect));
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
    case "compressor":
      return {
        ...effect,
        over: clamp(effect.over, ...limits.over),
        ratio: clamp(effect.ratio, ...limits.squeeze),
        attack: clamp(effect.attack, ...limits.attack),
        release: clamp(effect.release, ...limits.release),
        gain: clamp(effect.gain, ...limits.gain),
      };
  }
}

/** Give one section or strip its own copy of an effect it shares. */
export function ownEffect(song: Song, id: Id, user: Id): Made {
  const made = copyIn(song, [find(song, id)!]);
  const link = (each: Id) => each === id ? made.id : each;
  const next = put(made.song, relinked(find(made.song, user)!, link));
  const visits = next.visits.map((visit) => {
    if (visit.section !== user) return visit;
    const changes = Object.entries(visit.changes).map(([part, change]) =>
      [part, change.through ? { ...change, through: change.through.map(link) } : change] as const
    );
    return { ...visit, changes: Object.fromEntries(changes) };
  });
  return { song: { ...next, visits }, id: made.id };
}

/** An effect on the line from something to a section that plays it, or from a sound to its strip. */
export interface Bead {
  readonly effect: Id;
  readonly from: Id;
  readonly to: Id;
  /** The strip it's on, or the parts it's on along this line and the visits where they go their own way. */
  readonly all: readonly Route[];
  /** Its place among the effects on this line, in the order the sound goes through them. */
  readonly place: number;
  readonly of: number;
}

/** Every effect on every line, whichever visit it's on. */
export const beads = once((song: Song): readonly Bead[] => {
  const lines = new Map<string, { from: Id; to: Id; on: Map<Id, Route[]> }>();
  for (const at of placesWhere(song, ({ through }) => through.length > 0)) {
    const part = partAt(song, at), to = at.section;
    for (const from of playedBy(part)) {
      const key = joined(from, to);
      const line = lines.get(key) ?? { from, to, on: new Map<Id, Route[]>() };
      lines.set(key, line);
      for (const effect of part.through) line.on.set(effect, [...line.on.get(effect) ?? [], at]);
    }
  }
  const onParts = [...lines.values()].flatMap(({ from, to, on }) =>
    [...on].map(([effect, all], place) => ({ effect, from, to, all, place, of: on.size }))
  );
  const onStrips = song.things.filter((each) => each.kind === "strip").flatMap(({ id: to, hears, through }) =>
    hears.flatMap((from) =>
      through.map((effect, place) => ({ effect, from, to, all: [{ strip: to }], place, of: through.length }))
    )
  );
  return [...onParts, ...onStrips];
});

/** Everywhere that goes through an effect. */
export function throughWhere(song: Song, id: Id): Route[] {
  return beads(song).filter(({ effect }) => effect === id).flatMap(({ all }) => all);
}

/** Whether a bead has sound going through it, on its way out. The others are asked for by a section. */
export function onSound({ all }: Bead): boolean {
  return "strip" in all[0]!;
}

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
    const parts = new Set(bead.all.flatMap((route) => "strip" in route ? [] : [route.part]));
    const all = [...parts].map((part) => ({ section, part, visit }))
      .filter((at) => partAt(song, at).through.includes(bead.effect));
    return all.length ? [{ ...bead, all }] : [];
  });
}
