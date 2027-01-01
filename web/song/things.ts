// Putting things in a song and taking them out. The edits are built from these.
import {
  comesOut,
  type Effect,
  find,
  get,
  type Id,
  isMaterial,
  limits,
  needs,
  type PartId,
  type Played,
  relinked,
  type Send,
  type Song,
  type Strip,
  type Thing,
  type VisitId,
} from "./model.ts";

export interface Made {
  readonly song: Song;
  readonly id: Id;
}

/** The first unused id with this prefix. Ids are never shown. */
export function fresh<T extends Id | PartId | VisitId>(taken: Iterable<T>, prefix: string): T {
  const used = new Set(taken);
  for (let n = 1;; n++) {
    const id = `${prefix}${n}` as T;
    if (!used.has(id)) return id;
  }
}

/** As much of a name as fits, with what has to come at the end of it. */
const fitted = (name: string, end = "") => name.slice(0, limits.name - end.length).trimEnd() + end;

/** A name without the number `unused` gave it. */
export const unnumbered = (name: string) => name.replace(/ \d+$/, "");

/** A name that isn't taken. Another "Beat 2" is "Beat 3". */
export function unused(taken: ReadonlySet<string>, base: string): string {
  if (!taken.has(fitted(base))) return fitted(base);
  const stem = unnumbered(base);
  for (let n = 2;; n++) if (!taken.has(fitted(stem, ` ${n}`))) return fitted(stem, ` ${n}`);
}

/** A name nothing else in a song has. */
export function named(song: Song, base: string): string {
  return unused(new Set(song.things.map((thing) => thing.name)), base);
}

/** Everything goes into a song here. Whatever plays through a sound needs that sound to come out somewhere. */
export function put(song: Song, thing: Thing): Song {
  const at = song.things.findIndex((each) => each.id === thing.id);
  if (at < 0 && song.things.length >= limits.things) throw new Error("This song can't hold any more.");
  const things = at < 0 ? [...song.things, thing] : song.things.with(at, thing);
  const next = { ...song, things };
  return "sound" in thing ? comeOut(next, thing) : next;
}

/** How a sound comes out to begin with, from what plays through it first. */
function start(song: Song, played: Exclude<Played, { kind: "follow" }>): Made & { mix: Partial<Strip> } {
  const [level, room, echo] = played.kind === "beat"
    ? [0.8, 0.06, 0]
    : played.kind === "chords"
    ? [0.6, 0.4, 0]
    : played.octave < 0
    ? [0.75, 0.03, 0]
    : [0.65, 0.3, 0.24];
  const walls = back(song, "room"), repeats = echo ? back(walls.song, "echo") : null;
  const sends = [{ to: walls.id, level: room }, ...(repeats ? [{ to: repeats.id, level: echo }] : [])];
  return { song: repeats?.song ?? walls.song, id: played.sound, mix: { level, sends } };
}

/** Give a sound a strip of its own, unless it's heard somewhere already. */
function comeOut(song: Song, played: Exclude<Played, { kind: "follow" }>): Song {
  if (comesOut(song, played.sound)) return song;
  const made = start(song, played);
  return addStrip(made.song, { ...made.mix, hears: [played.sound] }, get(song, played.sound).name).song;
}

/** A strip has the same name as what comes out on it. */
export function addStrip(song: Song, mix: Partial<Strip>, name: string): Made {
  return add<Strip>(song, "strip", name, (id) => ({
    hears: [],
    level: 1,
    side: 0,
    through: [],
    sends: [],
    ...mix,
    kind: "strip",
    id,
    name,
  }));
}

/** The room or the echo that strips send to. The echo sends a little to the room as well, so it sits in it. */
function back(song: Song, kind: "room" | "echo"): Made {
  const already = song.things.find((each) =>
    each.kind === "strip" && !each.hears.length && each.through.some((id) => get(song, id).kind === kind)
  );
  if (already) return { song, id: already.id };
  const walls = kind === "echo" ? back(song, "room") : null;
  const sends: Send[] = walls ? [{ to: walls.id, level: 0.25 }] : [];
  const made = add<Effect>(
    walls?.song ?? song,
    kind,
    kind === "room" ? "Walls" : "Repeats",
    (id, name) =>
      kind === "room" ? { kind, id, name, seconds: 2.4 } : { kind, id, name, steps: 3, again: 0.42 },
  );
  return addStrip(made.song, { through: [made.id], sends }, kind === "room" ? "Room" : "Echo");
}

export function add<T extends Thing>(
  song: Song,
  kind: T["kind"],
  name: string,
  make: (id: Id, name: string) => T,
): Made {
  const id = fresh(song.things.map((thing) => thing.id), kind);
  return { song: put(song, make(id, named(song, name))), id };
}

/** Something that isn't in a song yet. It calls the others by any name, because they get their ids when they go in. */
export type ByName<T> = T extends Id ? string : T extends object ? { [K in keyof T]: ByName<T[K]> } : T;

/**
 * Copy things into a song, each with an id and a name of its own. What they point at
 * among themselves is copied with them, and everything else they point at is shared.
 * A shape that moves something moves its copy too. You get the id of the first.
 */
export function copyIn(song: Song, from: readonly ByName<Thing>[]): Made {
  // From here on a name is only something to look up in `ids`.
  const things = from as readonly Thing[];
  const ids = new Map<Id, Id>();
  const taken = song.things.map((thing) => thing.id);
  for (const { id, kind } of things) ids.set(id, fresh([...taken, ...ids.values()], kind));
  const next = things.reduce(
    (song, thing) =>
      put(song, {
        ...relinked(thing, (id) => ids.get(id) ?? id),
        id: ids.get(thing.id)!,
        name: named(song, thing.name),
      }),
    song,
  );
  return { song: moveCopies(next, ids), id: ids.get(things[0]!.id)! };
}

/** Let a shape that moves something move its copy the same way, given the id of each copy. */
export function moveCopies(song: Song, ids: ReadonlyMap<Id, Id>): Song {
  const copies = new Set(ids.values());
  const things = song.things.map((thing) => {
    if (thing.kind !== "shape" || copies.has(thing.id)) return thing;
    const also = thing.moves.flatMap((move) => ids.has(move.of) ? [{ ...move, of: ids.get(move.of)! }] : []);
    if (!also.length) return thing;
    if (thing.moves.length + also.length > limits.moves) {
      throw new Error(`${thing.name} can't move any more.`);
    }
    return { ...thing, moves: [...thing.moves, ...also] };
  });
  return things.every((thing, i) => thing === song.things[i]) ? song : { ...song, things };
}

/** Sounds and what they're made from leave with the last thing that used them, and so do their strips. */
export function prune(song: Song): Song {
  const used = new Set(
    song.things.filter((thing) => isMaterial(thing) || thing.kind === "section").map((thing) => thing.id),
  );
  const strips = song.things.filter((thing) => thing.kind === "strip");
  // A set visits what's added to it on the way, so this reaches everything.
  for (const id of used) {
    for (const each of needs(song, id)) used.add(each);
    for (const { id: strip, hears } of strips) if (hears.includes(id)) used.add(strip);
  }
  const things = song.things.filter((thing) => used.has(thing.id)).map((thing) => letGo(thing, used));
  const same = things.length === song.things.length && things.every((thing, i) => thing === song.things[i]);
  return same ? song : { ...song, things };
}

/** A shape stops moving what has gone, and a strip stops hearing it. */
function letGo(thing: Thing, left: ReadonlySet<Id>): Thing {
  if (thing.kind === "strip" && !thing.hears.every((id) => left.has(id))) {
    return { ...thing, hears: thing.hears.filter((id) => left.has(id)) };
  }
  if (thing.kind === "compressor" && thing.by !== undefined && !left.has(thing.by)) {
    const { by: _, ...alone } = thing;
    return alone;
  }
  if (thing.kind !== "shape" || thing.moves.every(({ of }) => left.has(of))) return thing;
  return { ...thing, moves: thing.moves.filter(({ of }) => left.has(of)) };
}

/** Name the song itself. Every name needs something in it, so a blank one changes nothing. */
export function title(song: Song, name: string): Song {
  const clean = fitted(name.trim());
  return !clean || clean === song.name ? song : { ...song, name: clean };
}

export function rename(song: Song, id: Id, name: string): Song {
  const clean = fitted(name.trim()), thing = find(song, id);
  if (!thing || !clean || clean === thing.name) return song;
  const next = put(song, { ...thing, name: clean });
  const strip = song.things.find((each) =>
    each.kind === "strip" && each.hears.includes(id) && each.name === thing.name
  );
  return strip ? put(next, { ...strip, name: clean }) : next;
}
