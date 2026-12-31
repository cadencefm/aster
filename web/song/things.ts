// Putting things in a song and taking them out. The edits are built from these.
import { find, type Id, isMaterial, limits, needs, relinked, type Song, type Thing } from "./model.ts";

export interface Made {
  readonly song: Song;
  readonly id: Id;
}

/** The first unused id with this prefix. Ids are never shown. */
export function fresh(taken: Iterable<Id>, prefix: string): Id {
  const used = new Set(taken);
  for (let n = 1;; n++) if (!used.has(`${prefix}${n}`)) return `${prefix}${n}`;
}

export function named(song: Song, base: string): string {
  const stem = base.replace(/ \d+$/, "");
  const taken = new Set(song.things.map((thing) => thing.name));
  if (!taken.has(stem)) return stem;
  for (let n = 2;; n++) if (!taken.has(`${stem} ${n}`)) return `${stem} ${n}`;
}

export function put(song: Song, thing: Thing): Song {
  const at = song.things.findIndex((each) => each.id === thing.id);
  if (at < 0) {
    if (song.things.length >= limits.things) throw new Error("This song can't hold any more.");
    return { ...song, things: [...song.things, thing] };
  }
  return { ...song, things: song.things.with(at, thing) };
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

/**
 * Copy things into a song, each with an id and a name of its own. What they point at
 * among themselves is copied with them, and everything else they point at is shared.
 * A shape that moves something moves its copy too. You get the id of the first.
 */
export function copyIn(song: Song, things: readonly Thing[]): Made {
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
  const moved = next.things.map((thing) => {
    if (thing.kind !== "shape" || !song.things.includes(thing)) return thing;
    const also = thing.moves.flatMap(({ of, by }) => ids.has(of) ? [{ of: ids.get(of)!, by }] : []);
    if (thing.moves.length + also.length > limits.moves) {
      throw new Error(`${thing.name} can't move any more.`);
    }
    return also.length ? { ...thing, moves: [...thing.moves, ...also] } : thing;
  });
  const same = moved.every((thing, i) => thing === next.things[i]);
  return { song: same ? next : { ...next, things: moved }, id: ids.get(things[0]!.id)! };
}

/** Sounds and what they're made from leave with the last thing that used them. */
export function prune(song: Song): Song {
  const used = new Set(
    song.things.filter((thing) => isMaterial(thing) || thing.kind === "section").map((thing) => thing.id),
  );
  // A set visits what's added to it on the way, so this reaches everything.
  for (const id of used) for (const each of needs(song, id)) used.add(each);
  return used.size === song.things.length ? song : {
    ...song,
    things: song.things.filter((thing) => used.has(thing.id)).map((thing) => letGo(thing, used)),
  };
}

/** A shape stops moving what has gone. */
function letGo(thing: Thing, left: ReadonlySet<Id>): Thing {
  if (thing.kind !== "shape" || thing.moves.every(({ of }) => left.has(of))) return thing;
  return { ...thing, moves: thing.moves.filter(({ of }) => left.has(of)) };
}

export function rename(song: Song, id: Id, name: string): Song {
  const clean = name.trim().slice(0, limits.name);
  return clean ? put(song, { ...find(song, id)!, name: clean }) : song;
}
